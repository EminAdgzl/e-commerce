import type { DatabaseSync } from 'node:sqlite';
import {
  MARKETPLACES,
  URGENCY_RANK,
  urgencyOf,
  type Marketplace,
  type PanelStatus,
  type Urgency,
} from './domain.ts';
import { nameResolver } from './nameTemplate.ts';

export const NO_CODE_GROUP = 'KODSUZ';
const MAX_LINES = 20_000;
const STALE_LINE_MS = 2 * 86_400_000;

export interface BoardLine {
  marketplace: Marketplace;
  packageId: string;
  lineId: string;
  orderNumber: string;
  rawStockCode: string;
  productName: string;
  /** "Ürün isimleri"ndeki gerçek ad; tanımlı değilse null (Excel'de "Yok"). */
  displayName: string | null;
  customerName: string;
  cargoCompany: string;
  cargoCode: string;
  quantity: number;
  rawStatus: string;
  panelStatus: PanelStatus;
  deadlineAt: number | null;
  extensionDeadlineAt: number | null;
  orderDate: number | null;
  urgency: Urgency;
  /** Kalem bir süredir pazaryeri yanıtında görülmedi; bilgi eski olabilir. */
  stale: boolean;
}

export interface BoardGroup {
  sku: string;
  productName: string;
  /** Grubun "Ürün isimleri"ndeki gerçek adı; tanımlı değilse null (ekranda gösterilmez). */
  displayName: string | null;
  /** Eşleme gerekiyor: stok kodu yok ya da yalnızca Hepsiburada kodu var. */
  needsMapping: boolean;
  approvalQty: number;
  processingQty: number;
  otherQty: number;
  qtyByMarketplace: Partial<Record<Marketplace, number>>;
  worstUrgency: Urgency;
  nearestDeadline: number | null;
  lines: BoardLine[];
}

export interface MarketplaceHealth {
  marketplace: Marketplace;
  configured: boolean;
  state: 'ok' | 'error' | 'running' | 'never' | 'off';
  lastSuccessAt: number | null;
  lastError: string | null;
  skipped: number;
  stale: boolean;
  /** Son başarılı çekimden beri art arda kaç çekim hata verdi (0: son çekim başarılı). */
  failCount: number;
  /** Bu hata dizisinin ilk çekiminin başladığı an; tek seferlik hatayı kalıcı arızadan ayırmak için. */
  failingSince: number | null;
}

export interface Board {
  generatedAt: number;
  demo: boolean;
  cutoffHour: number;
  truncated: boolean;
  counts: Record<Urgency, { lines: number; qty: number }> & {
    approval: { lines: number; qty: number };
    processing: { lines: number; qty: number };
    payment: { lines: number; qty: number };
    unknown: { lines: number; qty: number };
    offList: { lines: number; qty: number };
  };
  groups: BoardGroup[];
  health: MarketplaceHealth[];
}

interface LineRow {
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
  panel_status: PanelStatus;
  deadline_at: number | null;
  extension_deadline_at: number | null;
  order_date: number | null;
  last_seen_at: number;
  master_sku: string | null;
}

const isUrgent = (status: PanelStatus) => status === 'ONAY_BEKLIYOR' || status === 'ISLEMDE';

export function buildBoard(
  db: DatabaseSync,
  options: {
    nowMs: number;
    cutoffHour: number;
    demo: boolean;
    syncIntervalMs: number;
    configured: Partial<Record<Marketplace, boolean>>;
  },
): Board {
  const { nowMs, cutoffHour } = options;
  const rows = db
    .prepare(`
      SELECT l.*, m.master_sku
      FROM order_lines l
      LEFT JOIN sku_map m ON m.marketplace = l.marketplace AND m.raw_stock_code = l.raw_stock_code
      WHERE l.panel_status IN ('ONAY_BEKLIYOR', 'ISLEMDE', 'ODEME_BEKLIYOR', 'BILINMIYOR')
      ORDER BY l.deadline_at IS NULL, l.deadline_at
      LIMIT ?
    `)
    .all(MAX_LINES + 1) as unknown as LineRow[];
  const truncated = rows.length > MAX_LINES;

  const tally = () => ({ lines: 0, qty: 0 });
  const counts: Board['counts'] = {
    GECIKMIS: tally(),
    BUGUN: tally(),
    YARIN: tally(),
    SONRA: tally(),
    TERMIN_YOK: tally(),
    approval: tally(),
    processing: tally(),
    payment: tally(),
    unknown: tally(),
    offList: tally(),
  };
  const bump = (target: { lines: number; qty: number }, qty: number) => {
    target.lines++;
    target.qty += qty;
  };

  const groups = new Map<string, BoardGroup>();
  const displayName = nameResolver(db);
  for (const row of rows.slice(0, MAX_LINES)) {
    const urgency = urgencyOf(row.deadline_at, nowMs, cutoffHour);
    const raw = row.raw_stock_code;
    const sku = row.master_sku ?? (raw || NO_CODE_GROUP);
    let group = groups.get(sku);
    if (!group) {
      group = {
        sku,
        productName: row.product_name,
        displayName: displayName(sku) ?? displayName(raw),
        needsMapping: false,
        approvalQty: 0,
        processingQty: 0,
        otherQty: 0,
        qtyByMarketplace: {},
        worstUrgency: 'TERMIN_YOK',
        nearestDeadline: null,
        lines: [],
      };
      groups.set(sku, group);
    }
    if (!row.master_sku && (raw === '' || raw.startsWith('HB:'))) group.needsMapping = true;

    group.lines.push({
      marketplace: row.marketplace,
      packageId: row.package_id,
      lineId: row.line_id,
      orderNumber: row.order_number,
      rawStockCode: raw,
      productName: row.product_name,
      displayName: displayName(raw),
      customerName: row.customer_name,
      cargoCompany: row.cargo_company,
      cargoCode: row.cargo_code,
      quantity: row.quantity,
      rawStatus: row.raw_status,
      panelStatus: row.panel_status,
      deadlineAt: row.deadline_at,
      extensionDeadlineAt: row.extension_deadline_at,
      orderDate: row.order_date,
      urgency,
      stale: nowMs - row.last_seen_at > STALE_LINE_MS,
    });

    if (row.panel_status === 'ONAY_BEKLIYOR') {
      group.approvalQty += row.quantity;
      bump(counts.approval, row.quantity);
    } else if (row.panel_status === 'ISLEMDE') {
      group.processingQty += row.quantity;
      bump(counts.processing, row.quantity);
    } else {
      group.otherQty += row.quantity;
      bump(row.panel_status === 'ODEME_BEKLIYOR' ? counts.payment : counts.unknown, row.quantity);
    }

    if (isUrgent(row.panel_status)) {
      bump(counts[urgency], row.quantity);
      group.qtyByMarketplace[row.marketplace] = (group.qtyByMarketplace[row.marketplace] ?? 0) + row.quantity;
      if (URGENCY_RANK[urgency] < URGENCY_RANK[group.worstUrgency]) group.worstUrgency = urgency;
      if (row.deadline_at !== null && (group.nearestDeadline === null || row.deadline_at < group.nearestDeadline)) {
        group.nearestDeadline = row.deadline_at;
      }
    }
  }

  const offList = db
    .prepare(`SELECT COUNT(*) AS lines, COALESCE(SUM(quantity), 0) AS qty FROM order_lines
              WHERE panel_status = 'LISTE_DISI' AND last_seen_at > ?`)
    .get(nowMs - 86_400_000) as { lines: number; qty: number };
  counts.offList = { lines: Number(offList.lines), qty: Number(offList.qty) };

  const sorted = [...groups.values()].sort(
    (a, b) =>
      URGENCY_RANK[a.worstUrgency] - URGENCY_RANK[b.worstUrgency] ||
      (a.nearestDeadline ?? Infinity) - (b.nearestDeadline ?? Infinity) ||
      a.sku.localeCompare(b.sku, 'tr'),
  );

  return {
    generatedAt: nowMs,
    demo: options.demo,
    cutoffHour,
    truncated,
    counts,
    groups: sorted,
    health: MARKETPLACES.map((m) => healthOf(db, m, options.configured[m] ?? false, nowMs, options.syncIntervalMs)),
  };
}

function healthOf(
  db: DatabaseSync,
  marketplace: Marketplace,
  configured: boolean,
  nowMs: number,
  syncIntervalMs: number,
): MarketplaceHealth {
  const latest = db
    .prepare(`SELECT status, error, skipped_count FROM sync_runs WHERE marketplace = ? ORDER BY id DESC LIMIT 1`)
    .get(marketplace) as { status: string; error: string | null; skipped_count: number | null } | undefined;
  const lastOk = db
    .prepare(`SELECT id, finished_at, skipped_count FROM sync_runs WHERE marketplace = ? AND status = 'ok' ORDER BY id DESC LIMIT 1`)
    .get(marketplace) as { id: number; finished_at: number; skipped_count: number } | undefined;
  const streak = db
    .prepare(`SELECT COUNT(*) AS n, MIN(started_at) AS since FROM sync_runs WHERE marketplace = ? AND status = 'error' AND id > ?`)
    .get(marketplace, lastOk?.id ?? 0) as { n: number; since: number | null };

  const lastSuccessAt = lastOk ? lastOk.finished_at : null;
  const state: MarketplaceHealth['state'] = !configured
    ? 'off'
    : !latest
      ? 'never'
      : (latest.status as MarketplaceHealth['state']);
  return {
    marketplace,
    configured,
    state,
    lastSuccessAt,
    lastError: latest?.status === 'error' ? latest.error : null,
    skipped: lastOk?.skipped_count ?? 0,
    stale: configured && (lastSuccessAt === null || nowMs - lastSuccessAt > syncIntervalMs * 3),
    failCount: latest?.status === 'error' ? streak.n : 0,
    failingSince: latest?.status === 'error' ? streak.since : null,
  };
}
