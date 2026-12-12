import type { DatabaseSync } from 'node:sqlite';
import { baseMarketplace, MARKETPLACES, type Marketplace } from './domain.ts';
import { nameResolver } from './nameTemplate.ts';
import { currentRows } from './reports.ts';

/**
 * Gönderilenler: son günlerde kargoya verilen siparişler, gönderi (paket) başına bir satır. Geçmişe dönük soruları
 * yanıtlamak için: hangi kargoyla, ne zaman verildi, ne zaman teslim edildi, müşteri ve ürün.
 *
 * Kargolama anı pazaryerinden gelir (Trendyol, n11, İdefix, Koçtaş). Vermeyen pazaryerinde (Hepsiburada, PttAVM,
 * Pazarama) panelin siparişi açık listeden çıkmış ya da kapanmış gördüğü an kullanılır ve "yaklaşık" işaretlenir.
 */

export const SENT_DAYS = [1, 7, 30] as const;
export type SentDays = (typeof SENT_DAYS)[number];
export const SENT_PAGE_SIZE = 50;

/** KARGODA: yolda; TESLIM: teslim edildi; SORUN: teslim edilemedi ya da geri döndü; BILGI_YOK: pazaryeri teslim bilgisi vermiyor. */
export const SENT_STATES = ['KARGODA', 'TESLIM', 'SORUN', 'BILGI_YOK'] as const;
export type SentState = (typeof SENT_STATES)[number];
export type SentStateFilter = SentState | 'hepsi';

export interface SentLine {
  stockCode: string;
  productName: string;
  /** "Ürün isimleri"ndeki gerçek ad; tanımlı değilse null. */
  displayName: string | null;
  quantity: number;
}

export interface SentPackage {
  key: string;
  marketplace: Marketplace;
  orderNumber: string;
  customerName: string;
  cargoCompany: string;
  cargoCode: string;
  rawStatus: string;
  state: SentState;
  orderDate: number | null;
  shippedAt: number | null;
  /** true: pazaryeri kargolama saatini vermiyor, panelin siparişi kapanmış gördüğü an gösteriliyor. */
  shippedApprox: boolean;
  deliveredAt: number | null;
  quantity: number;
  lines: SentLine[];
}

export interface SentList {
  generatedAt: number;
  days: SentDays;
  page: number;
  pageSize: number;
  /** Arama ve seçili filtreden sonra kalan gönderi sayısı. */
  total: number;
  /** Arama ve pazaryeri seçimine göre durum sayıları (durum sekmeleri). */
  counts: Record<SentStateFilter, number>;
  /** Arama ve durum seçimine göre pazaryeri sayıları (pazaryeri düğmeleri). */
  byMarketplace: Partial<Record<Marketplace, number>>;
  packages: SentPackage[];
}

export interface SentQuery {
  days: SentDays;
  state: SentStateFilter;
  marketplace: Marketplace | null;
  query: string;
  page: number;
}

export function parseSentQuery(params: URLSearchParams): SentQuery {
  const days = Number(params.get('gun'));
  const state = params.get('durum') ?? 'hepsi';
  const marketplace = params.get('pazaryeri');
  const page = Number(params.get('sayfa'));
  return {
    days: (SENT_DAYS as readonly number[]).includes(days) ? (days as SentDays) : 30,
    state: state === 'hepsi' || (SENT_STATES as readonly string[]).includes(state) ? (state as SentStateFilter) : 'hepsi',
    marketplace: marketplace && (MARKETPLACES as readonly string[]).includes(marketplace) ? (marketplace as Marketplace) : null,
    query: (params.get('ara') ?? '').trim().slice(0, 100),
    page: Number.isInteger(page) && page >= 0 && page < 1000 ? page : 0,
  };
}

/** Pazaryeri statüsü (küçük harf) → gönderi durumu. Listede olmayan kapanmış statü BILGI_YOK sayılır. */
const STATE_OF: Partial<Record<ReturnType<typeof baseMarketplace>, Record<string, SentState>>> = {
  trendyol: {
    shipped: 'KARGODA',
    atcollectionpoint: 'KARGODA',
    delivered: 'TESLIM',
    undelivered: 'SORUN',
    undeliveredandreturned: 'SORUN',
    returned: 'SORUN',
  },
  n11: { shipped: 'KARGODA', delivered: 'TESLIM' },
  idefix: {
    shipment_in_cargo: 'KARGODA',
    shipment_delivered: 'TESLIM',
    shipment_approved: 'TESLIM',
    shipment_undeliver: 'SORUN',
  },
  koctas: { shipped: 'KARGODA', to_collect: 'KARGODA', received: 'TESLIM', closed: 'TESLIM' },
  pttavm: {
    gonderilmis: 'KARGODA',
    gonderilmiş: 'KARGODA',
    tamamlandi: 'TESLIM',
    gondericisine_teslim_edildi: 'SORUN',
    iade: 'SORUN',
  },
};

export function sentStateOf(marketplace: Marketplace, rawStatus: string, panelStatus: string, deliveredAt: number | null): SentState {
  const mapped = panelStatus === 'KAPANDI' ? STATE_OF[baseMarketplace(marketplace)]?.[rawStatus.trim().toLowerCase()] : undefined;
  if (mapped === 'SORUN') return 'SORUN';
  if (deliveredAt !== null) return 'TESLIM';
  return mapped ?? 'BILGI_YOK';
}

interface Row {
  rowid: number;
  marketplace: Marketplace;
  package_id: string;
  line_id: string;
  order_number: string;
  raw_stock_code: string;
  product_name: string;
  customer_name: string;
  cargo_company: string;
  cargo_code: string;
  quantity: number;
  raw_status: string;
  panel_status: string;
  order_date: number | null;
  first_seen_at: number;
  last_seen_at: number;
  shipped_at: number | null;
  delivered_at: number | null;
  closed_seen_at: number | null;
  cancelled_qty: number;
}

const DAY_MS = 86_400_000;
const lower = (value: string) => value.toLocaleLowerCase('tr');
const compact = (value: string) => lower(value).replace(/[\s-]+/g, '');

function matches(pkg: SentPackage, query: string): boolean {
  if (!query) return true;
  const q = lower(query);
  const qc = compact(query);
  if (qc && [pkg.orderNumber, pkg.cargoCode].some((code) => compact(code).includes(qc))) return true;
  if (lower(pkg.customerName).includes(q) || lower(pkg.cargoCompany).includes(q)) return true;
  return pkg.lines.some(
    (l) => (qc && compact(l.stockCode).includes(qc)) || lower(l.productName).includes(q) || (l.displayName !== null && lower(l.displayName).includes(q)),
  );
}

/** Kargolama anı; bilinmiyorsa sipariş tarihi sıralama ve dönem için kullanılır. */
const sentTime = (p: SentPackage) => p.shippedAt ?? p.orderDate ?? 0;

export function listSent(db: DatabaseSync, query: SentQuery, nowMs: number): SentList {
  const since = nowMs - query.days * DAY_MS;
  // Aynı kalemin eski kayıtları (bölünen paket, Hepsiburada'da paketlenmeden önceki kayıt) da okunur; raporla aynı
  // kuralla kalemin güncel kaydı seçilir. Yoksa paketlenip hâlâ açık olan kalemin eski kaydı "gönderildi" görünürdü.
  const rows = db
    .prepare(`
      WITH sent AS (
        SELECT marketplace, line_id FROM order_lines
        WHERE panel_status IN ('KAPANDI', 'LISTE_DISI') AND COALESCE(shipped_at, closed_seen_at, order_date) >= ?
      )
      SELECT l.rowid, l.marketplace, l.package_id, l.line_id, l.order_number, l.raw_stock_code, l.product_name, l.customer_name,
        l.cargo_company, l.cargo_code, l.quantity, l.raw_status, l.panel_status, l.order_date, l.first_seen_at, l.last_seen_at,
        l.shipped_at, l.delivered_at, l.closed_seen_at,
        COALESCE((SELECT SUM(c.quantity) FROM line_cancellations c WHERE c.marketplace = l.marketplace AND c.line_id = l.line_id), 0) AS cancelled_qty
      FROM order_lines l
      JOIN (SELECT DISTINCT marketplace, line_id FROM sent) s ON s.marketplace = l.marketplace AND s.line_id = l.line_id
    `)
    .all(since) as unknown as Row[];

  const displayName = nameResolver(db);
  const packages = new Map<string, SentPackage>();
  for (const row of currentRows(rows)) {
    if (row.panel_status !== 'KAPANDI' && row.panel_status !== 'LISTE_DISI') continue;
    // Ödemesi beklenirken listeden çıkan kalem hiç gönderilmemiştir; iptal edilen adet düşülür.
    if (row.raw_status.trim().toLowerCase() === 'paymentawaiting') continue;
    const quantity = row.quantity - row.cancelled_qty;
    if (quantity <= 0) continue;
    const shippedAt = row.shipped_at ?? row.closed_seen_at;
    if ((shippedAt ?? row.order_date ?? 0) < since) continue;

    const key = `${row.marketplace}|${row.package_id || `siparis:${row.order_number}`}`;
    let pkg = packages.get(key);
    if (!pkg) {
      pkg = {
        key,
        marketplace: row.marketplace,
        orderNumber: row.order_number,
        customerName: row.customer_name,
        cargoCompany: row.cargo_company,
        cargoCode: row.cargo_code,
        rawStatus: row.raw_status,
        state: sentStateOf(row.marketplace, row.raw_status, row.panel_status, row.delivered_at),
        orderDate: row.order_date,
        shippedAt,
        shippedApprox: row.shipped_at === null && shippedAt !== null,
        deliveredAt: row.delivered_at,
        quantity: 0,
        lines: [],
      };
      packages.set(key, pkg);
    }
    pkg.quantity += quantity;
    pkg.lines.push({ stockCode: row.raw_stock_code, productName: row.product_name, displayName: displayName(row.raw_stock_code), quantity });
  }

  const searched = [...packages.values()].filter((p) => matches(p, query.query));
  const counts: Record<SentStateFilter, number> = { hepsi: 0, KARGODA: 0, TESLIM: 0, SORUN: 0, BILGI_YOK: 0 };
  const byMarketplace: Partial<Record<Marketplace, number>> = {};
  for (const p of searched) {
    if (query.marketplace === null || p.marketplace === query.marketplace) {
      counts.hepsi++;
      counts[p.state]++;
    }
    if (query.state === 'hepsi' || p.state === query.state) byMarketplace[p.marketplace] = (byMarketplace[p.marketplace] ?? 0) + 1;
  }
  const shown = searched
    .filter((p) => (query.marketplace === null || p.marketplace === query.marketplace) && (query.state === 'hepsi' || p.state === query.state))
    .sort((a, b) => sentTime(b) - sentTime(a) || b.orderNumber.localeCompare(a.orderNumber, 'tr'));

  return {
    generatedAt: nowMs,
    days: query.days,
    page: query.page,
    pageSize: SENT_PAGE_SIZE,
    total: shown.length,
    counts,
    byMarketplace,
    packages: shown.slice(query.page * SENT_PAGE_SIZE, (query.page + 1) * SENT_PAGE_SIZE),
  };
}
