import type { DatabaseSync } from 'node:sqlite';
import { NO_CODE_GROUP } from './board.ts';
import {
  baseMarketplace,
  MARKETPLACES,
  PRODUCTION_GROUPS,
  productionGroup,
  saleKind,
  storeOf,
  type BaseMarketplace,
  type Marketplace,
  type PanelStatus,
  type ProductionGroup,
  type SaleKind,
  type Store,
} from './domain.ts';

/**
 * Satış raporu ve üretim planı. Tarihler İstanbul gününe göredir (Türkiye 2016'dan beri sabit UTC+3).
 * Tutarlar kuruş olarak toplanır. Sayım kuralı domain.saleKind içindedir: iptal ve iade satıştan ayrı
 * gösterilir, ödemesi beklenen sipariş sayılmaz.
 */

const DAY_MS = 86_400_000;
const OFFSET_MS = 3 * 3_600_000;
const LIVE_LOOKBACK_MS = 28 * DAY_MS;
const MAX_RANGE_DAYS = 400;

export type Granularity = 'day' | 'week' | 'month';

export interface ReportQuery {
  from: string;
  to: string;
  base: BaseMarketplace | null;
  store: Store | null;
  /** Stok kodu önekinden çıkan üretim grubu; null ise tümü. */
  category: ProductionGroup | null;
  group: Granularity | null;
}

export interface SalesTotals {
  qty: number;
  revenueKurus: number;
  orders: number;
  cancelQty: number;
  returnQty: number;
  /** Fiyatı pazaryerinden gelmeyen satılmış adet; ciroya eklenemez. */
  unpricedQty: number;
  products: number;
}

export interface SeriesPoint {
  key: string;
  /** Dönemin ilk ve son günü (YYYY-MM-DD), seçili aralıkla sınırlı. */
  start: string;
  end: string;
  qty: number;
  revenueKurus: number;
  orders: number;
}

export interface MarketRow {
  marketplace: Marketplace;
  qty: number;
  revenueKurus: number;
  orders: number;
  prevQty: number;
  prevRevenueKurus: number;
  cancelQty: number;
  returnQty: number;
}

export interface ProductMarket {
  qty: number;
  revenueKurus: number;
  orders: number;
}

export interface ProductRow {
  sku: string;
  productName: string;
  needsMapping: boolean;
  qty: number;
  revenueKurus: number;
  orders: number;
  prevQty: number;
  prevRevenueKurus: number;
  cancelQty: number;
  returnQty: number;
  unpricedQty: number;
  byMarketplace: Partial<Record<Marketplace, ProductMarket>>;
}

export interface WeekdayRow {
  /** 0 pazartesi, 6 pazar. */
  weekday: number;
  qty: number;
  revenueKurus: number;
  /** Aralıkta bu günden kaç tane var; ortalama için. */
  days: number;
}

export type HistoryState = 'ok' | 'running' | 'error' | 'none' | 'unsupported';

export interface Coverage {
  marketplace: Marketplace;
  /** Bu tarihten önceki siparişler panelde eksik olabilir. null: henüz hiç çekilmedi. */
  since: number | null;
  history: HistoryState;
  historyError: string | null;
}

export interface SalesReport {
  generatedAt: number;
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  days: number;
  granularity: Granularity;
  totals: SalesTotals;
  previous: SalesTotals;
  series: SeriesPoint[];
  markets: MarketRow[];
  weekdays: WeekdayRow[];
  products: ProductRow[];
  coverage: Coverage[];
}

interface Row {
  marketplace: Marketplace;
  order_number: string;
  line_id: string;
  package_id: string;
  first_seen_at: number;
  last_seen_at: number;
  raw_stock_code: string;
  product_name: string;
  quantity: number;
  raw_status: string;
  panel_status: PanelStatus;
  order_date: number;
  amount_kurus: number | null;
  master_sku: string | null;
  /** İptal/iade düşülünce kalemin parçası; yoksa statüden hesaplanır. */
  kind?: SaleKind;
}

/* Tarih yardımcıları */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const dayKeyOf = (ms: number): string => new Date(ms + OFFSET_MS).toISOString().slice(0, 10);
export const dayStartMs = (day: string): number => Date.parse(`${day}T00:00:00+03:00`);

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** 0 pazartesi ... 6 pazar. */
export const weekdayOf = (day: string): number => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

function isValidDay(value: unknown): value is string {
  return typeof value === 'string' && DATE_RE.test(value) && dayKeyOf(dayStartMs(value)) === value;
}

function bucketKey(day: string, granularity: Granularity): string {
  if (granularity === 'day') return day;
  if (granularity === 'month') return day.slice(0, 7);
  return addDays(day, -weekdayOf(day));
}

/** Uzun aralıkta günlük çubuk okunmaz; kullanıcı seçmediyse aralığa göre seçilir. */
export function autoGranularity(days: number): Granularity {
  if (days <= 45) return 'day';
  return days <= 200 ? 'week' : 'month';
}

/* Sorgu doğrulama */

const BASES = [...new Set(MARKETPLACES.map(baseMarketplace))];
const STORES: Store[] = ['remaks', 'modaks', 'violet'];

export function parseReportQuery(params: URLSearchParams, nowMs: number): ReportQuery | string {
  const today = dayKeyOf(nowMs);
  const from = params.get('from') ?? addDays(today, -29);
  const to = params.get('to') ?? today;
  if (!isValidDay(from) || !isValidDay(to)) return 'Tarih YYYY-AA-GG biçiminde olmalı';
  if (from > to) return 'Başlangıç tarihi bitişten sonra olamaz';
  if (daysBetween(from, to) + 1 > MAX_RANGE_DAYS) return `En fazla ${MAX_RANGE_DAYS} günlük rapor alınabilir`;
  const base = params.get('market') || null;
  if (base !== null && !BASES.includes(base as BaseMarketplace)) return 'Geçersiz pazaryeri';
  const store = params.get('store') || null;
  if (store !== null && !STORES.includes(store as Store)) return 'Geçersiz mağaza';
  const category = params.get('category') || null;
  if (category !== null && !PRODUCTION_GROUPS.includes(category as ProductionGroup)) return 'Geçersiz üretim grubu';
  const group = params.get('group') || null;
  if (group !== null && group !== 'day' && group !== 'week' && group !== 'month') return 'Geçersiz gruplama';
  return { from, to, base: base as BaseMarketplace | null, store: store as Store | null, category: category as ProductionGroup | null, group };
}

/* Ortak okuma */

function loadRows(db: DatabaseSync, fromMs: number, toMs: number): Row[] {
  const rows = db
    .prepare(`
      SELECT l.marketplace, l.order_number, l.line_id, l.package_id, l.first_seen_at, l.last_seen_at,
             l.raw_stock_code, l.product_name, l.quantity, l.raw_status, l.panel_status, l.order_date, l.amount_kurus, m.master_sku
      FROM order_lines l
      LEFT JOIN sku_map m ON m.marketplace = l.marketplace AND m.raw_stock_code = l.raw_stock_code
      WHERE l.order_date >= ? AND l.order_date < ?
      ORDER BY l.order_date DESC
    `)
    .all(fromMs, toMs) as unknown as Row[];
  const current = currentRows(rows);
  return applyAdjustments(current, loadCancellations(db), loadReturns(db, current));
}

/** Ayrı listeden gelen kalem iptalleri (Hepsiburada): pazaryeri+kalem başına adet. */
function loadCancellations(db: DatabaseSync): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of db.prepare('SELECT marketplace, line_id, SUM(quantity) AS q FROM line_cancellations GROUP BY 1, 2').all() as Array<{
    marketplace: string;
    line_id: string;
    q: number;
  }>) {
    out.set(`${r.marketplace}\u0000${r.line_id}`, r.q);
  }
  return out;
}

/**
 * Kabul edilen iade talepleri: pazaryeri+sipariş+stok kodu başına adet. Trendyol iade edilen paketi çoğunlukla
 * "Delivered" bırakıyor (canlıda 30 günde 581 kabul edilen talebe karşı 80 "Returned" statüsü); iade bu yüzden
 * taleplerden sayılır. Talebin stok kodu siparişte yoksa ve siparişte tek ürün varsa ona yazılır.
 */
function loadReturns(db: DatabaseSync, rows: Row[]): Map<string, number> {
  const stocksByOrder = new Map<string, Set<string>>();
  for (const r of rows) {
    const key = `${r.marketplace}\u0000${r.order_number}`;
    let set = stocksByOrder.get(key);
    if (!set) stocksByOrder.set(key, (set = new Set()));
    set.add(r.raw_stock_code);
  }
  const out = new Map<string, number>();
  const claims = db
    .prepare(`SELECT marketplace, order_number, stock_code, SUM(quantity) AS q FROM claims WHERE status = 'KABUL' GROUP BY 1, 2, 3`)
    .all() as Array<{ marketplace: string; order_number: string; stock_code: string; q: number }>;
  for (const c of claims) {
    const stocks = stocksByOrder.get(`${c.marketplace}\u0000${c.order_number}`);
    if (!stocks) continue;
    const stock = stocks.has(c.stock_code) ? c.stock_code : stocks.size === 1 ? [...stocks][0]! : null;
    if (stock === null) continue;
    const key = `${c.marketplace}\u0000${c.order_number}\u0000${stock}`;
    out.set(key, (out.get(key) ?? 0) + c.q);
  }
  return out;
}

/**
 * İptal ve iadeleri satış kalemlerinden düşer: kalemin iptal edilen adedi "iptal", iade edilen adedi "iade"
 * parçası olur, kalanı satıştır; tutar adede göre bölünür. Statüsü zaten iade olan adet talepten ikinci kez düşülmez.
 */
export function applyAdjustments<R extends Pick<Row, 'marketplace' | 'order_number' | 'line_id' | 'raw_stock_code' | 'quantity' | 'amount_kurus' | 'raw_status' | 'panel_status' | 'kind'>>(
  rows: R[],
  cancels: Map<string, number>,
  returns: Map<string, number>,
): R[] {
  const cancelPool = new Map(cancels);
  const returnPool = new Map(returns);
  const returnKey = (r: R) => `${r.marketplace}\u0000${r.order_number}\u0000${r.raw_stock_code}`;
  for (const r of rows) {
    if (saleKind(r.marketplace, r.raw_status, r.panel_status) !== 'IADE') continue;
    const k = returnKey(r);
    if (returnPool.has(k)) returnPool.set(k, Math.max(0, returnPool.get(k)! - r.quantity));
  }
  const out: R[] = [];
  for (const row of rows) {
    const base = saleKind(row.marketplace, row.raw_status, row.panel_status);
    if (base !== 'SATIS') {
      out.push({ ...row, kind: base });
      continue;
    }
    const unit = row.amount_kurus === null ? null : row.amount_kurus / row.quantity;
    const part = (quantity: number, kind: SaleKind): R => ({
      ...row,
      quantity,
      amount_kurus: unit === null ? null : Math.round(unit * quantity),
      kind,
    });
    let left = row.quantity;
    const cKey = `${row.marketplace}\u0000${row.line_id}`;
    const cancelled = Math.min(cancelPool.get(cKey) ?? 0, left);
    if (cancelled > 0) {
      cancelPool.set(cKey, cancelPool.get(cKey)! - cancelled);
      out.push(part(cancelled, 'IPTAL'));
      left -= cancelled;
    }
    const rKey = returnKey(row);
    const returned = Math.min(returnPool.get(rKey) ?? 0, left);
    if (returned > 0) {
      returnPool.set(rKey, returnPool.get(rKey)! - returned);
      out.push(part(returned, 'IADE'));
      left -= returned;
    }
    if (left > 0) out.push(left === row.quantity ? { ...row, kind: 'SATIS' as SaleKind } : part(left, 'SATIS'));
  }
  return out;
}

/**
 * Bölünen paketin eski kaydı: satış da iptal de değildir, yerini yeni paketler alır.
 * Trendyol ve n11 "UnPacked/Unpacked", İdefix "shipment_split".
 */
const SUPERSEDED_STATUSES = new Set(['unpacked', 'shipment_split']);

/**
 * Aynı kalem birden çok kayıtta tutulabilir; raporda her kalem bir kez sayılır (canlı veride görüldü, 2026-11-16):
 * - Bölünen paketin eski kaydı (UnPacked) atılır; iptal sayılmaz.
 * - Hepsiburada'da kalem paketlenince paketsiz kaydı kalır: paketli kaydı olan kalemin paketsiz kaydı atılır.
 * - Paket bozulup yeniden paketlenince eski paket listeden çıkar (LISTE_DISI): kalemin en yeni kaydı
 *   göründüğünde artık listede olmayan kayıtlar atılır. Aynı anda bölünen paketler birlikte kalır.
 */
export function currentRows<R extends Pick<Row, 'marketplace' | 'line_id' | 'package_id' | 'raw_status' | 'first_seen_at' | 'last_seen_at'>>(rows: R[]): R[] {
  const groups = new Map<string, R[]>();
  for (const row of rows) {
    if (SUPERSEDED_STATUSES.has(row.raw_status.trim().toLowerCase())) continue;
    const key = `${row.marketplace}\u0000${row.line_id}`;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  const out: R[] = [];
  for (const list of groups.values()) {
    if (list.length === 1) {
      out.push(list[0]!);
      continue;
    }
    const packaged = list.some((r) => r.package_id !== '');
    const candidates = packaged ? list.filter((r) => r.package_id !== '') : list;
    const newest = Math.max(...candidates.map((r) => r.first_seen_at));
    // Bir çekimde görülen bütün kayıtların last_seen_at değeri aynıdır: en yeni kayıt ilk göründüğünde listede olanlar kalır.
    out.push(...candidates.filter((r) => r.last_seen_at >= newest));
  }
  return out;
}


/** Siparişler ekranıyla aynı gruplama: eşlenmiş ana kod, yoksa pazaryeri stok kodu. */
const skuOf = (row: { master_sku: string | null; raw_stock_code: string }) => row.master_sku ?? (row.raw_stock_code || NO_CODE_GROUP);
const needsMapping = (row: { master_sku: string | null; raw_stock_code: string }) =>
  !row.master_sku && (row.raw_stock_code === '' || row.raw_stock_code.startsWith('HB:'));

const inScope = (marketplace: Marketplace, base: BaseMarketplace | null, store: Store | null) =>
  (base === null || baseMarketplace(marketplace) === base) && (store === null || storeOf(marketplace) === store);

const emptyTotals = (): SalesTotals => ({ qty: 0, revenueKurus: 0, orders: 0, cancelQty: 0, returnQty: 0, unpricedQty: 0, products: 0 });

export function coverageOf(db: DatabaseSync, marketplaces: Marketplace[], supportsHistory: Partial<Record<Marketplace, boolean>>): Coverage[] {
  const firstSeen = db.prepare('SELECT MIN(first_seen_at) AS first FROM order_lines WHERE marketplace = ?');
  const history = db.prepare('SELECT status, covered_from, error FROM history_runs WHERE marketplace = ?');
  return marketplaces.map((marketplace) => {
    const first = (firstSeen.get(marketplace) as { first: number | null }).first;
    const run = history.get(marketplace) as { status: 'ok' | 'running' | 'error'; covered_from: number | null; error: string | null } | undefined;
    // Geçmişi çekilebilen pazaryeri ilk çekimde 28 gün geriye bakar. Hepsiburada yalnızca açık siparişleri
    // verdiği için panel açılmadan önce kargolanmış siparişler hiç gelmez.
    const live = first === null ? null : supportsHistory[marketplace] ? first - LIVE_LOOKBACK_MS : first;
    const past = run?.covered_from ?? null;
    const since = live === null ? past : past === null ? live : Math.min(live, past);
    return {
      marketplace,
      since,
      history: !supportsHistory[marketplace] ? 'unsupported' : run ? run.status : 'none',
      historyError: run?.error ?? null,
    };
  });
}

/* Satış raporu */

export function buildSalesReport(
  db: DatabaseSync,
  query: ReportQuery,
  options: { nowMs: number; configured: Partial<Record<Marketplace, boolean>>; supportsHistory: Partial<Record<Marketplace, boolean>> },
): SalesReport {
  const days = daysBetween(query.from, query.to) + 1;
  const prevTo = addDays(query.from, -1);
  const prevFrom = addDays(prevTo, -(days - 1));
  const granularity = query.group ?? autoGranularity(days);
  const fromMs = dayStartMs(query.from);
  const toMs = dayStartMs(addDays(query.to, 1));

  const rows = loadRows(db, dayStartMs(prevFrom), toMs).filter(
    (r) => inScope(r.marketplace, query.base, query.store) && (query.category === null || productionGroup(skuOf(r)) === query.category),
  );

  const totals = emptyTotals();
  const previous = emptyTotals();
  const orderSets = { current: new Set<string>(), previous: new Set<string>() };
  const productOrders = new Map<string, Set<string>>();
  const marketOrders = new Map<Marketplace, Set<string>>();
  const productMarketOrders = new Map<string, Set<string>>();
  const bucketOrders = new Map<string, Set<string>>();

  // Boş günler/haftalar da grafikte görünsün diye dönemler önceden açılır.
  const series = new Map<string, SeriesPoint>();
  for (let day = query.from; day <= query.to; day = addDays(day, 1)) {
    const key = bucketKey(day, granularity);
    const point = series.get(key);
    if (point) point.end = day;
    else series.set(key, { key, start: day, end: day, qty: 0, revenueKurus: 0, orders: 0 });
  }

  const weekdays: WeekdayRow[] = Array.from({ length: 7 }, (_, weekday) => ({ weekday, qty: 0, revenueKurus: 0, days: 0 }));
  for (let day = query.from; day <= query.to; day = addDays(day, 1)) weekdays[weekdayOf(day)]!.days++;

  const markets = new Map<Marketplace, MarketRow>();
  const marketRow = (m: Marketplace) => {
    let row = markets.get(m);
    if (!row) {
      row = { marketplace: m, qty: 0, revenueKurus: 0, orders: 0, prevQty: 0, prevRevenueKurus: 0, cancelQty: 0, returnQty: 0 };
      markets.set(m, row);
    }
    return row;
  };

  const products = new Map<string, ProductRow>();
  const productRow = (row: Row) => {
    const sku = skuOf(row);
    let product = products.get(sku);
    if (!product) {
      product = {
        sku,
        productName: row.product_name,
        needsMapping: needsMapping(row),
        qty: 0,
        revenueKurus: 0,
        orders: 0,
        prevQty: 0,
        prevRevenueKurus: 0,
        cancelQty: 0,
        returnQty: 0,
        unpricedQty: 0,
        byMarketplace: {},
      };
      products.set(sku, product);
    }
    if (!product.productName && row.product_name) product.productName = row.product_name;
    return product;
  };

  const add = (map: Map<string, Set<string>>, key: string, order: string) => {
    let set = map.get(key);
    if (!set) map.set(key, (set = new Set()));
    set.add(order);
  };

  for (const row of rows) {
    const kind = row.kind ?? saleKind(row.marketplace, row.raw_status, row.panel_status);
    if (kind === 'BEKLEMEDE') continue;
    const current = row.order_date >= fromMs;
    const order = `${row.marketplace}|${row.order_number}`;
    const product = productRow(row);
    const market = marketRow(row.marketplace);
    const amount = row.amount_kurus ?? 0;

    if (!current) {
      if (kind !== 'SATIS') continue;
      previous.qty += row.quantity;
      previous.revenueKurus += amount;
      if (row.amount_kurus === null) previous.unpricedQty += row.quantity;
      orderSets.previous.add(order);
      product.prevQty += row.quantity;
      product.prevRevenueKurus += amount;
      market.prevQty += row.quantity;
      market.prevRevenueKurus += amount;
      continue;
    }

    if (kind === 'IPTAL' || kind === 'IADE') {
      const field = kind === 'IPTAL' ? 'cancelQty' : 'returnQty';
      totals[field] += row.quantity;
      product[field] += row.quantity;
      market[field] += row.quantity;
      continue;
    }

    totals.qty += row.quantity;
    totals.revenueKurus += amount;
    if (row.amount_kurus === null) {
      totals.unpricedQty += row.quantity;
      product.unpricedQty += row.quantity;
    }
    orderSets.current.add(order);

    product.qty += row.quantity;
    product.revenueKurus += amount;
    add(productOrders, product.sku, order);
    const pm = (product.byMarketplace[row.marketplace] ??= { qty: 0, revenueKurus: 0, orders: 0 });
    pm.qty += row.quantity;
    pm.revenueKurus += amount;
    add(productMarketOrders, `${product.sku}\u0000${row.marketplace}`, order);

    market.qty += row.quantity;
    market.revenueKurus += amount;
    let set = marketOrders.get(row.marketplace);
    if (!set) marketOrders.set(row.marketplace, (set = new Set()));
    set.add(order);

    const day = dayKeyOf(row.order_date);
    const point = series.get(bucketKey(day, granularity));
    if (point) {
      point.qty += row.quantity;
      point.revenueKurus += amount;
      add(bucketOrders, point.key, order);
    }
    const weekday = weekdays[weekdayOf(day)]!;
    weekday.qty += row.quantity;
    weekday.revenueKurus += amount;
  }

  totals.orders = orderSets.current.size;
  previous.orders = orderSets.previous.size;
  for (const point of series.values()) point.orders = bucketOrders.get(point.key)?.size ?? 0;
  for (const market of markets.values()) market.orders = marketOrders.get(market.marketplace)?.size ?? 0;

  const productList = [...products.values()].filter((p) => p.qty > 0 || p.prevQty > 0 || p.cancelQty > 0 || p.returnQty > 0);
  for (const product of productList) {
    product.orders = productOrders.get(product.sku)?.size ?? 0;
    for (const [m, pm] of Object.entries(product.byMarketplace) as Array<[Marketplace, ProductMarket]>) {
      pm.orders = productMarketOrders.get(`${product.sku}\u0000${m}`)?.size ?? 0;
    }
  }
  productList.sort((a, b) => b.qty - a.qty || b.revenueKurus - a.revenueKurus || a.sku.localeCompare(b.sku, 'tr'));
  totals.products = productList.filter((p) => p.qty > 0).length;
  previous.products = productList.filter((p) => p.prevQty > 0).length;

  const scope = MARKETPLACES.filter((m) => inScope(m, query.base, query.store));
  const marketList = scope
    .filter((m) => markets.has(m) || options.configured[m])
    .map((m) => markets.get(m) ?? marketRow(m))
    .sort((a, b) => b.qty - a.qty || MARKETPLACES.indexOf(a.marketplace) - MARKETPLACES.indexOf(b.marketplace));

  return {
    generatedAt: options.nowMs,
    from: query.from,
    to: query.to,
    prevFrom,
    prevTo,
    days,
    granularity,
    totals,
    previous,
    series: [...series.values()],
    markets: marketList,
    weekdays,
    products: productList,
    coverage: coverageOf(db, scope.filter((m) => options.configured[m] || markets.has(m)), options.supportsHistory),
  };
}

/* Üretim planı */

export const BASIS_DAYS = [7, 14, 30, 60, 90] as const;

export interface ProductionRow {
  sku: string;
  productName: string;
  needsMapping: boolean;
  /** Dayanak dönemde satılan adet. */
  basisQty: number;
  avgDaily: number;
  /** Son 7 günün günlük ortalaması; satışın hızlanıp yavaşladığını gösterir. */
  recentAvgDaily: number;
  approvalQty: number;
  processingQty: number;
  stock: number | null;
  stockUpdatedAt: number | null;
}

export interface ProductionPlan {
  generatedAt: number;
  basisDays: number;
  basisFrom: string;
  basisTo: string;
  rows: ProductionRow[];
  coverage: Coverage[];
}

/**
 * Üretilecek = açık siparişler + günlük ortalama × gün − eldeki stok (en az 0, yukarı yuvarlanır).
 * Hesap arayüzde yapılır; burada yalnızca girdiler hazırlanır. Dayanak dönem bugünü içermez: yarım gün
 * ortalamayı düşürürdü.
 */
export function buildProductionPlan(
  db: DatabaseSync,
  basisDays: number,
  options: { nowMs: number; configured: Partial<Record<Marketplace, boolean>>; supportsHistory: Partial<Record<Marketplace, boolean>> },
): ProductionPlan {
  const today = dayKeyOf(options.nowMs);
  const basisTo = addDays(today, -1);
  const basisFrom = addDays(today, -basisDays);
  const recentFrom = dayStartMs(addDays(today, -7));
  const toMs = dayStartMs(today);
  const recentDays = Math.min(7, basisDays);

  const rows = new Map<string, ProductionRow>();
  const rowOf = (source: { master_sku: string | null; raw_stock_code: string; product_name: string }) => {
    const sku = skuOf(source);
    let row = rows.get(sku);
    if (!row) {
      row = {
        sku,
        productName: source.product_name,
        needsMapping: needsMapping(source),
        basisQty: 0,
        avgDaily: 0,
        recentAvgDaily: 0,
        approvalQty: 0,
        processingQty: 0,
        stock: null,
        stockUpdatedAt: null,
      };
      rows.set(sku, row);
    }
    if (!row.productName && source.product_name) row.productName = source.product_name;
    return row;
  };

  const recentQty = new Map<string, number>();
  for (const line of loadRows(db, dayStartMs(basisFrom), toMs)) {
    if ((line.kind ?? saleKind(line.marketplace, line.raw_status, line.panel_status)) !== 'SATIS') continue;
    const row = rowOf(line);
    row.basisQty += line.quantity;
    if (line.order_date >= recentFrom) recentQty.set(row.sku, (recentQty.get(row.sku) ?? 0) + line.quantity);
  }

  const open = db
    .prepare(`
      SELECT l.raw_stock_code, l.product_name, l.quantity, l.panel_status, m.master_sku
      FROM order_lines l
      LEFT JOIN sku_map m ON m.marketplace = l.marketplace AND m.raw_stock_code = l.raw_stock_code
      WHERE l.panel_status IN ('ONAY_BEKLIYOR', 'ISLEMDE')
    `)
    .all() as unknown as Array<{ raw_stock_code: string; product_name: string; quantity: number; panel_status: PanelStatus; master_sku: string | null }>;
  for (const line of open) {
    const row = rowOf(line);
    if (line.panel_status === 'ONAY_BEKLIYOR') row.approvalQty += line.quantity;
    else row.processingQty += line.quantity;
  }

  const stock = db.prepare('SELECT sku, quantity, updated_at FROM stock_levels').all() as unknown as Array<{ sku: string; quantity: number; updated_at: number }>;
  for (const entry of stock) {
    const row = rows.get(entry.sku);
    // Satışı ve açık siparişi olmayan ürünün stoku plana bir şey eklemez.
    if (!row) continue;
    row.stock = entry.quantity;
    row.stockUpdatedAt = entry.updated_at;
  }

  for (const row of rows.values()) {
    row.avgDaily = row.basisQty / basisDays;
    row.recentAvgDaily = (recentQty.get(row.sku) ?? 0) / recentDays;
  }

  const list = [...rows.values()].sort(
    (a, b) => b.approvalQty + b.processingQty + b.avgDaily * 7 - (a.approvalQty + a.processingQty + a.avgDaily * 7) || a.sku.localeCompare(b.sku, 'tr'),
  );
  const scope = MARKETPLACES.filter((m) => options.configured[m]);
  return {
    generatedAt: options.nowMs,
    basisDays,
    basisFrom,
    basisTo,
    rows: list,
    coverage: coverageOf(db, scope, options.supportsHistory),
  };
}
