import type { BoardGroup } from '../../server/board.ts';
import type { CargoItemStatus } from '../../server/cargo.ts';
import {
  baseMarketplace,
  CARGO_CHANGE_MARKETPLACES,
  cargoProviderOf,
  cargoRepeatMs,
  LINE_PACKAGE_PREFIX,
  sameCarrier,
  TRENDYOL_PICKABLE,
  type BaseMarketplace,
  type CargoProviderCode,
  type Marketplace,
} from '../../server/domain.ts';

/** Trendyol aynı pakete 5 dakikada bir değişiklik kabul ediyor (Hepsiburada'da kısa çift gönderim kilidi). */
export const LOCK_MS = 5 * 60_000;
/** Kabul edilen değişiklik bu süre içinde listeye yansımazsa kullanıcı uyarılır. */
export const VERIFY_MS = 10 * 60_000;

export interface CargoRow {
  key: string;
  marketplace: Marketplace;
  base: BaseMarketplace;
  packageId: string;
  orderNumber: string;
  customerName: string;
  cargoCompany: string;
  /** Pazaryerinin kargo kodu (Trendyol cargoTrackingNumber); etiket bununla istenir. */
  cargoCode: string;
  carrier: CargoProviderCode | null;
  /** Pazaryerinin paket statüsü (Trendyol ReadyToShip, Picking…); toplamaya alma bununla karar verir. */
  rawStatus: string;
  products: string;
  deadlineAt: number | null;
  late: boolean;
}

/** Paketin son kargo değiştirme denemesi: bu oturumda gönderilen ya da kayıttaki. */
export interface Attempt {
  status: CargoItemStatus;
  message: string;
  at: number;
  toProvider: string | null;
  /** Seçilen firmanın adı (Hepsiburada kısa adı "YK" ekranda okunmaz). */
  toName: string | null;
  actor: string | null;
}

export type RowKind = 'verified' | 'waiting' | 'mismatch' | 'hata' | 'belirsiz' | 'atlandi';

export interface RowState {
  kind: RowKind | null;
  attempt: Attempt | null;
  /** Kilit bitene kadar kalan dakika; kilit yoksa 0. */
  lockMinutes: number;
}

export const PROBLEM_KINDS: ReadonlySet<RowKind | null> = new Set(['hata', 'belirsiz', 'mismatch']);

export const keyOf = (marketplace: string, packageId: string) => `${marketplace}|${packageId}`;
export const shortCargo = (name: string) => name.replace(/\s*marketplace\s*$/i, '').trim();

/** markets: hangi mağazaların paketleri listelenir (kargo değiştirme ya da etiket). */
export function packagesForCargo(groups: BoardGroup[], markets: readonly Marketplace[] = CARGO_CHANGE_MARKETPLACES): CargoRow[] {
  const byKey = new Map<string, CargoRow & { items: Map<string, number> }>();
  for (const group of groups) {
    for (const line of group.lines) {
      if (!markets.includes(line.marketplace)) continue;
      if (line.panelStatus !== 'ONAY_BEKLIYOR' && line.panelStatus !== 'ISLEMDE') continue;
      // Hepsiburada'da paketlenmemiş kalemin paketi yok; kalem kendi satırı olur ve kalem üzerinden değişir.
      const packageId = line.packageId || `${LINE_PACKAGE_PREFIX}${line.lineId}`;
      const key = keyOf(line.marketplace, packageId);
      let row = byKey.get(key);
      if (!row) {
        // PttAVM yanıtında kargo firması yok; barkodu PTT Kargo açıyor.
        const cargoCompany = line.cargoCompany || (baseMarketplace(line.marketplace) === 'pttavm' ? 'PTT Kargo' : '');
        row = {
          key,
          marketplace: line.marketplace,
          base: baseMarketplace(line.marketplace),
          packageId,
          orderNumber: line.orderNumber,
          customerName: line.customerName,
          cargoCompany,
          cargoCode: line.cargoCode,
          carrier: cargoProviderOf(cargoCompany),
          rawStatus: line.rawStatus,
          products: '',
          deadlineAt: line.deadlineAt,
          late: false,
          items: new Map(),
        };
        byKey.set(key, row);
      }
      row.items.set(line.productName, (row.items.get(line.productName) ?? 0) + line.quantity);
      if (line.urgency === 'GECIKMIS') row.late = true;
      if (line.deadlineAt !== null && (row.deadlineAt === null || line.deadlineAt < row.deadlineAt)) row.deadlineAt = line.deadlineAt;
    }
  }
  return [...byKey.values()]
    .map(({ items, ...row }) => ({ ...row, products: [...items].map(([name, qty]) => (qty > 1 ? `${qty} × ${name}` : name)).join(', ') }))
    .sort((a, b) => (a.deadlineAt ?? Infinity) - (b.deadlineAt ?? Infinity) || a.orderNumber.localeCompare(b.orderNumber));
}

/** Satırın durumu: pazaryeri kabul ettiyse listedeki firma yeni firmaya dönünce "doğrulandı" sayılır. */
export function rowStateOf(row: Pick<CargoRow, 'marketplace' | 'cargoCompany'>, attempt: Attempt | null, now: number): RowState {
  if (!attempt) return { kind: null, attempt, lockMinutes: 0 };
  const age = now - attempt.at;
  // Trendyol, reddettiği denemeden sonra da aynı pakete 5 dakika yeni istek kabul etmiyor (canlıda görüldü).
  const lockMs = cargoRepeatMs(row.marketplace);
  const lockMinutes = attempt.status !== 'atlandi' && age < lockMs ? Math.max(1, Math.ceil((lockMs - age) / 60_000)) : 0;
  if (attempt.status !== 'ok') return { kind: attempt.status, attempt, lockMinutes };
  if (attempt.toProvider && sameCarrier(row.cargoCompany, attempt.toProvider, attempt.toName ?? attempt.toProvider)) {
    return { kind: 'verified', attempt, lockMinutes };
  }
  return { kind: age < VERIFY_MS ? 'waiting' : 'mismatch', attempt, lockMinutes };
}

/**
 * Kargosu değişen paketlerin yeni kargo kodları. Kod, pazaryeri listesinde yeni firma göründüğünde (doğrulandı)
 * aynı eşitlemeyle gelir; kabul edilip henüz yansımayanlar ya da kodu boş gelenler "bekleyen" sayılır.
 * Sıra, verilen satırların sırasıdır (toplu girişte yapıştırılan numaraların sırası).
 */
export function changedCodes(rows: CargoRow[], kindOf: (row: CargoRow) => RowKind | null): { ready: CargoRow[]; pending: number } {
  const ready: CargoRow[] = [];
  let pending = 0;
  for (const row of rows) {
    const kind = kindOf(row);
    if (kind === 'verified' && row.cargoCode) ready.push(row);
    else if (kind === 'verified' || kind === 'waiting') pending++;
  }
  return { ready, pending };
}

/** Panoya giden metin: her satıra bir kod; numarayla birlikte istenirse "sipariş no<TAB>kod" (Excel'de iki sütun olur). */
export const codesText = (rows: Pick<CargoRow, 'orderNumber' | 'cargoCode'>[], withOrder: boolean): string =>
  rows.map((r) => (withOrder ? `${r.orderNumber}\t${r.cargoCode}` : r.cargoCode)).join('\n');

/** Ekranda firma logosu için: Trendyol kodu ya da firma adından bilinen firma. */
export const carrierOf = (codeOrName: string | null): CargoProviderCode | null => (codeOrName ? cargoProviderOf(codeOrName) : null);


/** Sunucunun yanıtı gelmeyen Picking bildirimini yeniden göndermediği süre (server/picking.ts ile aynı). */
export const PICKING_REPEAT_MS = 30 * 60_000;

/**
 * Trendyol paketinin toplamaya alınma durumu. null: Trendyol değil ya da zaten işleme alınmış (Picking ve sonrası).
 * bekliyor: gönderilebilir; gonderildi: Trendyol kabul etti, listeye yansıması bekleniyor; yanit-yok: yanıt gelmedi,
 * 30 dakika yeniden gönderilmez; hata: reddedildi, yeniden denenebilir.
 */
export type PickState = 'bekliyor' | 'gonderildi' | 'yanit-yok' | 'hata';

export function pickStateOf(
  row: Pick<CargoRow, 'base' | 'rawStatus'>,
  attempt: { status: CargoItemStatus; at: number } | null,
  now: number,
): PickState | null {
  if (row.base !== 'trendyol' || !TRENDYOL_PICKABLE.has(row.rawStatus)) return null;
  if (!attempt || attempt.status === 'atlandi') return 'bekliyor';
  if (attempt.status === 'hata') return 'hata';
  if (now - attempt.at >= PICKING_REPEAT_MS) return 'bekliyor';
  return attempt.status === 'ok' ? 'gonderildi' : 'yanit-yok';
}

export const canPick = (state: PickState | null) => state === 'bekliyor' || state === 'hata';

/** Toplu sipariş numarası kutusuna en fazla bu kadar numara girilir. */
export const ORDER_LIST_MAX = 1000;

/** Yapıştırılan metinden sipariş numaraları: satır, boşluk, virgül ya da noktalı virgülle ayrılır; tekrarlar atılır. */
export function parseOrderNumbers(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const value = raw.trim().replace(/^#/, '');
    if (!value || seen.has(value.toLocaleLowerCase('tr'))) continue;
    seen.add(value.toLocaleLowerCase('tr'));
    out.push(value);
    if (out.length >= ORDER_LIST_MAX) break;
  }
  return out;
}

/**
 * Numaraları açık paketlerle eşler. Sipariş numarası ya da paket numarası kabul edilir;
 * bir siparişin birden çok paketi varsa hepsi gelir.
 */
export function matchOrderNumbers(rows: CargoRow[], numbers: string[]): { matched: CargoRow[]; missing: string[] } {
  const byNumber = new Map<string, CargoRow[]>();
  const add = (key: string, row: CargoRow) => {
    const k = key.toLocaleLowerCase('tr');
    byNumber.set(k, [...(byNumber.get(k) ?? []), row]);
  };
  for (const row of rows) {
    add(row.orderNumber, row);
    if (row.packageId !== row.orderNumber) add(row.packageId, row);
  }
  const matched = new Map<string, CargoRow>();
  const missing: string[] = [];
  for (const n of numbers) {
    const found = byNumber.get(n.toLocaleLowerCase('tr'));
    if (!found) missing.push(n);
    else for (const row of found) matched.set(row.key, row);
  }
  return { matched: [...matched.values()], missing };
}

export const PAGE_SIZES = [25, 50, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

/** Sayfa bilgisi; sayfa numarası liste kısalınca son sayfaya çekilir. */
export function pageWindow(total: number, size: number, page: number): { page: number; pages: number; from: number; to: number } {
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(0, page), pages - 1);
  return { page: current, pages, from: current * size, to: Math.min(total, (current + 1) * size) };
}
