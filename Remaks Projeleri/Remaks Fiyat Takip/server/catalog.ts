import type { DatabaseSync } from 'node:sqlite';
import {
  baseSku,
  canWritePrice,
  canWriteStock,
  HAS_LIST_PRICE,
  maxStockOf,
  isStore,
  marketplaceOf,
  productGroup,
  skuKey,
  STORES,
  type BuyboxCompetitor,
  type Kurus,
  type ProductGroup,
  type Store,
} from './domain.ts';
import { computeTarget, loadRules, ruleId, type CompetitionRule, type TargetResult } from './rule-target.ts';

/** Aynı ürünün satıştaki fiyatları arasındaki fark bu oranı aşarsa "fiyat farkı" sayılır. */
export const SPREAD_ALERT = 0.1;
/** Rakibe göre önerilen fiyat: buybox fiyatının bu kadar altı. */
export const UNDERCUT: Kurus = 100;

export interface BuyboxView {
  rank: number | null;
  buyboxPrice: Kurus | null;
  sellerCount: number | null;
  hasMultiple: boolean | null;
  checkedAt: number;
  competitors: BuyboxCompetitor[];
}

export interface ListingView {
  store: Store;
  key: string;
  stockCode: string;
  barcode: string;
  title: string;
  productUrl: string;
  imageUrl: string;
  salePrice: Kurus | null;
  listPrice: Kurus | null;
  quantity: number | null;
  onSale: boolean;
  status: string;
  commissionRate: number | null;
  vatRate: number | null;
  locked: boolean;
  lockReason: string;
  canWrite: boolean;
  /** Fiyat gönderilemezse sebebi (kilitli, iskontolu...). */
  writeBlock: string | null;
  /** Stok gönderilemezse sebebi; null ise gönderilebilir. */
  stockBlock: string | null;
  /** Pazaryerinin kabul ettiği en yüksek stok adedi. */
  maxStock: number;
  hasListPrice: boolean;
  buybox: BuyboxView | null;
  lastSeenAt: number;
  /** Rekabet kuralı ve şu anki buybox bilgisiyle hesaplanan hedef. */
  rule: RuleView | null;
}

export type RuleView = CompetitionRule & { result: TargetResult };

export type Flag = 'fiyat-farki' | 'stok-farki' | 'taban-alti' | 'tavan-ustu' | 'buybox-kayip' | 'zarar' | 'stok-yok' | 'tek-pazaryeri' | 'kilitli';

export interface CatalogRow {
  sku: string;
  group: ProductGroup;
  title: string;
  imageUrl: string;
  cost: Kurus | null;
  minPrice: Kurus | null;
  maxPrice: Kurus | null;
  note: string;
  listings: ListingView[];
  minSale: Kurus | null;
  maxSale: Kurus | null;
  spread: number | null;
  /** İlanlardaki en az / en çok stok adedi (adedi bilinen ilanlar). */
  minQty: number | null;
  maxQty: number | null;
  buyboxWon: number;
  buyboxLost: number;
  flags: Flag[];
}

interface ListingDbRow {
  store: string;
  listing_key: string;
  stock_code: string;
  barcode: string;
  title: string;
  image_url: string;
  product_url: string;
  sale_price: number | null;
  list_price: number | null;
  quantity: number | null;
  on_sale: number;
  status: string;
  vat_rate: number | null;
  commission_rate: number | null;
  locked: number;
  lock_reason: string;
  ref: string;
  last_seen_at: number;
  checked_at: number | null;
  our_rank: number | null;
  buybox_price: number | null;
  seller_count: number | null;
  has_multiple: number | null;
  competitors: string | null;
}

/** Fiyat gönderimini engelleyen ilan durumu (pazaryeri kuralı). */
export function writeBlockOf(store: Store, row: { locked: boolean; lockReason: string; ref: Record<string, unknown> }): string | null {
  if (!canWritePrice(store)) return 'Bu pazaryerinde fiyat yalnızca izleniyor';
  if (row.locked) return `İlan kilitli${row.lockReason ? `: ${row.lockReason}` : ''}`;
  const mp = marketplaceOf(store);
  if (mp === 'pttavm' && Number(row.ref.iskonto ?? 0) > 0) return `PttAVM'de %${row.ref.iskonto} iskonto tanımlı; fiyat göndermek iskontoyu sıfırlar`;
  if (mp === 'koctas' && row.ref.hasDiscount === true) return "Koçtaş'ta indirim tanımlı; fiyat dosyası indirimi siler";
  return null;
}

/** Stok gönderimini engelleyen durum. Stok düşürme kapalı (Hepsiburada) kontrolü gönderimde yapılır. */
export function stockBlockOf(store: Store, row: { locked: boolean; lockReason: string; ref: Record<string, unknown> }): string | null {
  if (!canWriteStock(store)) return 'Bu pazaryerinde stok yalnızca izleniyor';
  if (row.locked) return `İlan kilitli${row.lockReason ? `: ${row.lockReason}` : ''}`;
  const mp = marketplaceOf(store);
  // Doküman: iskonto gönderilmezse 0 sayılır; yalnız stok göndermek iskontoyu silip fiyatı değiştirir.
  if (mp === 'pttavm' && Number(row.ref.iskonto ?? 0) > 0) return `PttAVM'de %${row.ref.iskonto} iskonto tanımlı; stok göndermek iskontoyu sıfırlar`;
  // Doküman: varyantların toplam stoğu ana ürünün stoğu olur; ana ürüne tek adet yazmak varyantları bozar.
  if (mp === 'pttavm' && row.ref.hasVariants === true) return 'PttAVM varyantlı ürün: stok varyant bazında, satıcı panelinden girilir';
  return null;
}

export function loadSkuMap(db: DatabaseSync): Map<string, string> {
  const map = new Map<string, string>();
  for (const r of db.prepare('SELECT store, stock_code, master_sku FROM sku_map').all() as Array<{ store: string; stock_code: string; master_sku: string }>) {
    map.set(`${r.store}\u0000${skuKey(r.stock_code)}`, skuKey(r.master_sku));
  }
  return map;
}

/** İlanın ait olduğu ürün: önce elle eşleme, yoksa ekleri ("_1", "_2") atılmış ana kod. */
export const resolveSku = (map: Map<string, string>, store: string, stockCode: string) => map.get(`${store}\u0000${skuKey(stockCode)}`) ?? baseSku(stockCode);

function toListingView(r: ListingDbRow): ListingView {
  const store = r.store as Store;
  const ref = JSON.parse(r.ref) as Record<string, unknown>;
  const locked = r.locked === 1;
  return {
    store,
    key: r.listing_key,
    stockCode: r.stock_code,
    barcode: r.barcode,
    title: r.title,
    productUrl: r.product_url,
    imageUrl: r.image_url,
    salePrice: r.sale_price,
    listPrice: r.list_price,
    quantity: r.quantity,
    onSale: r.on_sale === 1,
    status: r.status,
    commissionRate: r.commission_rate,
    vatRate: r.vat_rate,
    locked,
    lockReason: r.lock_reason,
    canWrite: canWritePrice(store),
    writeBlock: writeBlockOf(store, { locked, lockReason: r.lock_reason, ref }),
    stockBlock: stockBlockOf(store, { locked, lockReason: r.lock_reason, ref }),
    maxStock: maxStockOf(store),
    hasListPrice: HAS_LIST_PRICE[marketplaceOf(store)],
    buybox:
      r.checked_at === null
        ? null
        : {
            rank: r.our_rank,
            buyboxPrice: r.buybox_price,
            sellerCount: r.seller_count,
            hasMultiple: r.has_multiple === null ? null : r.has_multiple === 1,
            checkedAt: r.checked_at,
            competitors: JSON.parse(r.competitors ?? '[]') as BuyboxCompetitor[],
          },
    lastSeenAt: r.last_seen_at,
    rule: null,
  };
}

const STORE_ORDER = new Map(STORES.map((s, i) => [s, i]));

export function buildCatalog(db: DatabaseSync): CatalogRow[] {
  const skuMap = loadSkuMap(db);
  const products = new Map(
    (db.prepare('SELECT sku, cost, min_price, max_price, note FROM products').all() as Array<{ sku: string; cost: number | null; min_price: number | null; max_price: number | null; note: string }>).map((p) => [p.sku, p]),
  );
  const rows = db
    .prepare(`
      SELECT l.*, b.checked_at, b.our_rank, b.buybox_price, b.seller_count, b.has_multiple, b.competitors
      FROM listings l LEFT JOIN buybox b ON b.store = l.store AND b.listing_key = l.listing_key
    `)
    .all() as unknown as ListingDbRow[];

  const rules = loadRules(db);
  const groups = new Map<string, ListingView[]>();
  for (const r of rows) {
    if (!isStore(r.store)) continue;
    const sku = resolveSku(skuMap, r.store, r.stock_code);
    if (!sku) continue;
    const list = groups.get(sku) ?? [];
    const view = toListingView(r);
    const rule = rules.get(ruleId(r.store, r.listing_key));
    if (rule) view.rule = { ...rule, result: computeTarget(rule, view.onSale ? view.salePrice : null, view.buybox) };
    list.push(view);
    groups.set(sku, list);
  }

  const out: CatalogRow[] = [];
  for (const [sku, listings] of groups) {
    listings.sort((a, b) => (STORE_ORDER.get(a.store) ?? 0) - (STORE_ORDER.get(b.store) ?? 0));
    const p = products.get(sku);
    // Ad: Trendyol'unki öncelikli (en açıklayıcı), yoksa ilk dolu ad. Hepsiburada ad vermiyor.
    const titled = listings.find((l) => marketplaceOf(l.store) === 'trendyol' && l.title) ?? listings.find((l) => l.title);
    const selling = listings.filter((l) => l.onSale && l.salePrice !== null).map((l) => l.salePrice!);
    const minSale = selling.length ? Math.min(...selling) : null;
    const maxSale = selling.length ? Math.max(...selling) : null;
    const spread = minSale && maxSale ? (maxSale - minSale) / minSale : null;
    const qtys = listings.map((l) => l.quantity).filter((q): q is number => q !== null);
    const minQty = qtys.length ? Math.min(...qtys) : null;
    const maxQty = qtys.length ? Math.max(...qtys) : null;
    const withBuybox = listings.filter((l) => l.onSale && l.buybox && l.buybox.rank !== null);
    const buyboxWon = withBuybox.filter((l) => l.buybox!.rank === 1).length;
    const buyboxLost = withBuybox.length - buyboxWon;
    const flags: Flag[] = [];
    if (spread !== null && spread > SPREAD_ALERT) flags.push('fiyat-farki');
    if (minQty !== null && minQty !== maxQty) flags.push('stok-farki');
    if (p?.min_price && listings.some((l) => l.salePrice !== null && l.salePrice < p.min_price!)) flags.push('taban-alti');
    if (p?.max_price && listings.some((l) => l.salePrice !== null && l.salePrice > p.max_price!)) flags.push('tavan-ustu');
    if (buyboxLost > 0) flags.push('buybox-kayip');
    if (p?.cost && listings.some((l) => l.salePrice !== null && netAfterCommission(l.salePrice, l.commissionRate) < p.cost!)) flags.push('zarar');
    if (listings.every((l) => (l.quantity ?? 0) <= 0)) flags.push('stok-yok');
    if (new Set(listings.map((l) => marketplaceOf(l.store))).size === 1) flags.push('tek-pazaryeri');
    if (listings.some((l) => l.locked)) flags.push('kilitli');
    out.push({
      sku,
      group: productGroup(sku),
      title: titled?.title ?? '',
      imageUrl: listings.find((l) => l.imageUrl)?.imageUrl ?? '',
      cost: p?.cost ?? null,
      minPrice: p?.min_price ?? null,
      maxPrice: p?.max_price ?? null,
      note: p?.note ?? '',
      listings,
      minSale,
      maxSale,
      spread,
      minQty,
      maxQty,
      buyboxWon,
      buyboxLost,
      flags,
    });
  }
  out.sort((a, b) => a.sku.localeCompare(b.sku, 'tr'));
  return out;
}

/** Komisyon düşüldükten sonra kalan tutar (komisyon bilinmiyorsa satış fiyatı). */
export const netAfterCommission = (sale: Kurus, commissionRate: number | null): Kurus => Math.round(sale * (1 - (commissionRate ?? 0) / 100));

// ---------------- Rekabet ----------------

export type Opportunity = 'kayip' | 'artis-firsati' | 'tek-satici' | 'kazanildi';

export interface CompetitionRow {
  sku: string;
  title: string;
  store: Store;
  key: string;
  productUrl: string;
  ourPrice: Kurus | null;
  buyboxPrice: Kurus | null;
  rank: number | null;
  sellerCount: number | null;
  gap: Kurus | null;
  gapPct: number | null;
  nextPrice: Kurus | null;
  minPrice: Kurus | null;
  cost: Kurus | null;
  commissionRate: number | null;
  suggestion: Kurus | null;
  suggestionNote: string;
  kind: Opportunity;
  checkedAt: number;
  competitors: BuyboxCompetitor[];
  canWrite: boolean;
  writeBlock: string | null;
  imageUrl: string;
  /** İlanın rekabet kuralı; varsa öneri kuralın hedef fiyatıdır. */
  rule: RuleView | null;
  listing: ListingView;
  productMin: Kurus | null;
  productMax: Kurus | null;
}

/**
 * Buybox bilgisinden fırsat listesi:
 * - kayıp: buybox başkasında; öneri buybox fiyatının 1 TL altı (taban fiyatın altına inmez).
 * - artış fırsatı: buybox bizde ve ikinci satıcı belirgin pahalı; öneri ikincinin 1 TL altı (yalnızca rakip listesi veren pazaryeri).
 */
export function buildCompetition(catalog: CatalogRow[]): CompetitionRow[] {
  const out: CompetitionRow[] = [];
  for (const row of catalog) {
    for (const l of row.listings) {
      const b = l.buybox;
      if (!b || !l.onSale || l.salePrice === null) continue;
      const others = b.competitors.filter((c) => !c.isUs && c.price !== null).sort((x, y) => x.price! - y.price!);
      const nextPrice = others[0]?.price ?? null;
      let kind: Opportunity;
      let suggestion: Kurus | null = null;
      let note = '';
      if (b.rank !== null && b.rank > 1 && b.buyboxPrice !== null) {
        kind = 'kayip';
        suggestion = b.buyboxPrice - UNDERCUT;
        if (row.minPrice !== null && suggestion < row.minPrice) {
          note = `Buybox için ${(suggestion / 100).toFixed(2)} TL gerekir; taban fiyatın (${(row.minPrice / 100).toFixed(2)} TL) altında.`;
          suggestion = null;
        } else if (row.cost !== null && netAfterCommission(suggestion, l.commissionRate) < row.cost) {
          note = 'Önerilen fiyat komisyon sonrası maliyetin altında kalıyor.';
        }
        if (b.buyboxPrice >= l.salePrice) {
          // Fiyat zaten eşit ya da düşük; buybox kargo süresi, puan gibi başka sebeple kaybedilmiş.
          note = 'Fiyatınız buybox fiyatından yüksek değil; sıra kargo süresi ya da mağaza puanı nedeniyle düşük olabilir.';
          suggestion = null;
        }
      } else if (b.rank === 1 && nextPrice !== null && nextPrice - l.salePrice > Math.max(UNDERCUT * 2, l.salePrice * 0.03)) {
        kind = 'artis-firsati';
        suggestion = nextPrice - UNDERCUT;
        if (row.maxPrice !== null && suggestion > row.maxPrice) suggestion = row.maxPrice;
        note = `En yakın rakip ${(nextPrice / 100).toFixed(2)} TL; buybox'ı koruyarak fiyat artırılabilir.`;
      } else if (b.hasMultiple === false || (b.sellerCount !== null && b.sellerCount <= 1)) {
        kind = 'tek-satici';
      } else {
        kind = 'kazanildi';
      }
      // Kural varsa öneri kuralın hesapladığı hedeftir (taban/tavan, basamak, buybox altı/eşit/üstü).
      if (l.rule) {
        suggestion = l.rule.enabled ? l.rule.result.price : null;
        note = l.rule.result.reason;
      }
      const gap = b.buyboxPrice !== null ? l.salePrice - b.buyboxPrice : null;
      out.push({
        sku: row.sku,
        title: row.title,
        store: l.store,
        key: l.key,
        productUrl: l.productUrl,
        ourPrice: l.salePrice,
        buyboxPrice: b.buyboxPrice,
        rank: b.rank,
        sellerCount: b.sellerCount,
        gap,
        gapPct: gap !== null && b.buyboxPrice ? gap / b.buyboxPrice : null,
        nextPrice,
        minPrice: row.minPrice,
        cost: row.cost,
        commissionRate: l.commissionRate,
        suggestion,
        suggestionNote: note,
        kind,
        checkedAt: b.checkedAt,
        competitors: b.competitors,
        canWrite: l.canWrite,
        writeBlock: l.writeBlock,
        imageUrl: l.imageUrl || row.imageUrl,
        rule: l.rule,
        listing: l,
        productMin: row.minPrice,
        productMax: row.maxPrice,
      });
    }
  }
  return out;
}

// ---------------- Özet ----------------

export function buildDashboard(db: DatabaseSync, catalog: CatalogRow[]) {
  const listings = catalog.flatMap((r) => r.listings);
  const perStore = STORES.map((store) => {
    const ls = listings.filter((l) => l.store === store);
    const bb = ls.filter((l) => l.onSale && l.buybox?.rank != null);
    return {
      store,
      listings: ls.length,
      onSale: ls.filter((l) => l.onSale).length,
      buyboxChecked: bb.length,
      buyboxWon: bb.filter((l) => l.buybox!.rank === 1).length,
    };
  }).filter((s) => s.listings > 0);
  const count = (flag: Flag) => catalog.filter((r) => r.flags.includes(flag)).length;
  const since = Date.now() - 7 * 86_400_000;
  const priceMoves = (db.prepare("SELECT COUNT(*) AS n FROM price_history h WHERE at >= ? AND EXISTS (SELECT 1 FROM price_history p WHERE p.store = h.store AND p.listing_key = h.listing_key AND p.at < h.at)").get(since) as { n: number }).n;
  const jobs = db
    .prepare(`
      SELECT j.id, j.created_at, j.created_by, j.status, j.note, COUNT(i.id) AS items,
        SUM(i.status IN ('basarili', 'dogrulandi')) AS ok, SUM(i.status IN ('hata', 'yansimadi', 'belirsiz')) AS failed,
        GROUP_CONCAT(DISTINCT i.store) AS stores
      FROM price_jobs j LEFT JOIN price_job_items i ON i.job_id = j.id
      GROUP BY j.id ORDER BY j.id DESC LIMIT 6
    `)
    .all();
  const day = Date.now() - 86_400_000;
  const sent24h = db
    .prepare(`
      SELECT COUNT(*) AS total, SUM(i.status IN ('basarili', 'dogrulandi')) AS ok, SUM(i.status IN ('hata', 'yansimadi', 'belirsiz')) AS failed,
        SUM(j.created_by = 'Otomatik rekabet') AS auto
      FROM price_job_items i JOIN price_jobs j ON j.id = i.job_id WHERE j.created_at >= ?
    `)
    .get(day) as { total: number; ok: number | null; failed: number | null; auto: number | null };
  const competition = buildCompetition(catalog);
  const topLosses = competition
    .filter((r) => r.kind === 'kayip' && r.gap !== null && r.gap > 0)
    .sort((a, b) => (b.gapPct ?? 0) - (a.gapPct ?? 0))
    .slice(0, 6)
    .map((r) => ({ sku: r.sku, title: r.title, store: r.store, imageUrl: r.imageUrl, ourPrice: r.ourPrice, buyboxPrice: r.buyboxPrice, rank: r.rank, gap: r.gap, gapPct: r.gapPct, ruled: r.rule !== null }));
  const bbAll = listings.filter((l) => l.onSale && l.buybox?.rank != null);
  return {
    opportunities: { kayip: competition.filter((r) => r.kind === 'kayip').length, artis: competition.filter((r) => r.kind === 'artis-firsati').length },
    topLosses,
    sent24h: { total: sent24h.total, ok: sent24h.ok ?? 0, failed: sent24h.failed ?? 0, auto: sent24h.auto ?? 0 },
    products: catalog.length,
    listings: listings.length,
    onSale: listings.filter((l) => l.onSale).length,
    buybox: { checked: bbAll.length, won: bbAll.filter((l) => l.buybox!.rank === 1).length },
    alerts: {
      fiyatFarki: count('fiyat-farki'),
      tabanAlti: count('taban-alti'),
      buyboxKayip: count('buybox-kayip'),
      zarar: count('zarar'),
      tekPazaryeri: count('tek-pazaryeri'),
      kilitli: count('kilitli'),
      maliyetsiz: catalog.filter((r) => r.cost === null).length,
    },
    priceMoves7d: priceMoves,
    perStore,
    recentJobs: jobs,
  };
}

export function listingHistory(db: DatabaseSync, store: Store, key: string) {
  return {
    prices: db.prepare('SELECT at, sale_price AS salePrice, list_price AS listPrice, source FROM price_history WHERE store = ? AND listing_key = ? ORDER BY at DESC LIMIT 200').all(store, key),
    buybox: db.prepare('SELECT at, our_rank AS rank, buybox_price AS buyboxPrice, our_price AS ourPrice FROM buybox_history WHERE store = ? AND listing_key = ? ORDER BY at DESC LIMIT 200').all(store, key),
  };
}

// ---------------- Ürün bilgisi ve eşleme ----------------

const MAX_TL = 10_000_000;

function kurusInput(value: unknown, label: string): Kurus | null | string {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > MAX_TL) return `${label} geçersiz`;
  return Math.round(n * 100);
}

export function saveProduct(db: DatabaseSync, body: unknown, user: string, nowMs: number): string | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const sku = typeof b.sku === 'string' ? skuKey(b.sku) : '';
  if (!sku || sku.length > 120) return 'Geçersiz stok kodu';
  const cost = kurusInput(b.cost, 'Maliyet');
  const min = kurusInput(b.minPrice, 'Taban fiyat');
  const max = kurusInput(b.maxPrice, 'Tavan fiyat');
  for (const v of [cost, min, max]) if (typeof v === 'string') return v;
  if (typeof min === 'number' && typeof max === 'number' && min > max) return 'Taban fiyat tavan fiyattan büyük olamaz';
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 300) : '';
  db.prepare(`
    INSERT INTO products (sku, cost, min_price, max_price, note, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (sku) DO UPDATE SET cost = excluded.cost, min_price = excluded.min_price, max_price = excluded.max_price,
      note = excluded.note, updated_at = excluded.updated_at, updated_by = excluded.updated_by
  `).run(sku, cost as number | null, min as number | null, max as number | null, note, nowMs, user);
  return null;
}

export function saveSkuMap(db: DatabaseSync, body: unknown, nowMs: number): string | null {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!isStore(b.store)) return 'Geçersiz mağaza';
  const stockCode = typeof b.stockCode === 'string' ? b.stockCode.trim() : '';
  const master = typeof b.masterSku === 'string' ? b.masterSku.trim() : '';
  if (!stockCode || stockCode.length > 120) return 'Geçersiz stok kodu';
  if (master.length > 120) return 'Ana kod çok uzun';
  // Boş ana kod: elle eşleme silinir, ilan varsayılan ürününe döner (ekli kodlarda ana kod).
  // Kendi kodu: ekli bir kodu ("_1") ana koddan ayrı tutmak için kendisine eşleme saklanır; eksiz kodda eşlemeye gerek yok.
  if (!master || (skuKey(master) === skuKey(stockCode) && baseSku(stockCode) === skuKey(stockCode))) {
    db.prepare('DELETE FROM sku_map WHERE store = ? AND stock_code = ?').run(b.store, stockCode);
    return null;
  }
  db.prepare(`
    INSERT INTO sku_map (store, stock_code, master_sku, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (store, stock_code) DO UPDATE SET master_sku = excluded.master_sku, updated_at = excluded.updated_at
  `).run(b.store, stockCode, master, nowMs);
  return null;
}

/** Bir ürünün bütün ilanlarını tek seferde başka ürüne bağlar; biri geçersizse hiçbiri kaydedilmez. */
export function saveSkuMapMany(db: DatabaseSync, body: unknown, nowMs: number): string | null {
  const items = (body as { items?: unknown })?.items;
  if (!Array.isArray(items) || items.length === 0) return 'Bağlanacak ilan yok';
  if (items.length > 500) return 'Tek seferde en fazla 500 ilan bağlanabilir';
  db.exec('BEGIN');
  try {
    for (const item of items) {
      const problem = saveSkuMap(db, item, nowMs);
      if (problem) {
        db.exec('ROLLBACK');
        return problem;
      }
    }
    db.exec('COMMIT');
    return null;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function storeRules(db: DatabaseSync): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of db.prepare('SELECT store, markup_pct FROM store_rules').all() as Array<{ store: string; markup_pct: number }>) out[r.store] = r.markup_pct;
  return out;
}

export function saveStoreRules(db: DatabaseSync, body: unknown, nowMs: number): string | null {
  const rules = (body as { rules?: unknown })?.rules;
  if (typeof rules !== 'object' || rules === null) return 'Geçersiz istek';
  const upsert = db.prepare('INSERT INTO store_rules (store, markup_pct, updated_at) VALUES (?, ?, ?) ON CONFLICT (store) DO UPDATE SET markup_pct = excluded.markup_pct, updated_at = excluded.updated_at');
  for (const [store, value] of Object.entries(rules as Record<string, unknown>)) {
    const n = Number(value);
    if (!isStore(store) || !Number.isFinite(n) || n < -50 || n > 200) return `${store} için fark geçersiz (-50 ile 200 arası yüzde)`;
  }
  for (const [store, value] of Object.entries(rules as Record<string, unknown>)) upsert.run(store, Number(value), nowMs);
  return null;
}
