import type { Adapter, BatchStatus, BuyboxInfo, ChangeBase, Listing, PriceChange, StockChange, Store } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { arr, bool, chunk, isObject, MAX_PAGES, num, pause, price, short, text, tlNumber } from './common.ts';

export interface TrendyolConfig {
  sellerId: string;
  apiKey: string;
  apiSecret: string;
  environment: 'live' | 'test';
}

/** Doküman: sayfa boyutu en fazla 100; page × size 10.000'i aşamaz. */
const PAGE_SIZE = 100;
/** Doküman: buybox sorgusu en fazla 10 barkod. */
const BUYBOX_BATCH = 10;
/** Doküman: fiyat ve stok güncellemesi tek istekte en fazla 1000 ürün. */
export const TRENDYOL_PRICE_BATCH = 1000;

/** Onaylı ürünler (v2) yanıtını ilan satırlarına çevirir. Adet ayrı servisten gelir. */
export function parseTrendyolApproved(body: unknown, store: Store): Listing[] {
  const out: Listing[] = [];
  for (const content of arr(isObject(body) ? body.content : null)) {
    if (!isObject(content)) continue;
    const image = arr(content.images).find(isObject);
    for (const v of arr(content.variants)) {
      if (!isObject(v)) continue;
      const barcode = text(v.barcode);
      if (!barcode) continue;
      const p = isObject(v.price) ? v.price : {};
      const sale = price(p.salePrice);
      const list = price(p.listPrice);
      const archived = bool(v.archived);
      const locked = bool(v.locked);
      const blacklisted = bool(v.blacklisted);
      const onSale = bool(v.onSale) && !archived && !locked && !blacklisted;
      out.push({
        store,
        key: barcode,
        stockCode: text(v.stockCode) || barcode,
        barcode,
        title: text(content.title),
        imageUrl: image ? text(image.url) : '',
        productUrl: text(v.productUrl),
        salePrice: sale,
        listPrice: list && sale && list > sale ? list : null,
        quantity: null,
        onSale,
        status: archived ? 'Arşivde' : blacklisted ? 'Kara listede' : locked ? 'Kilitli' : onSale ? 'Satışta' : 'Satışta değil',
        vatRate: num(v.vatRate),
        commissionRate: num(v.commission),
        locked,
        lockReason: locked ? text(v.lockReason) : '',
        ref: { barcode, contentId: num(content.contentId), productMainId: text(content.productMainId), listPriceRaw: price(p.listPrice) },
      });
    }
  }
  return out;
}

export function createTrendyolAdapter(store: Store, config: TrendyolConfig, http: HttpGet, delayMs = 150): Adapter {
  const base = config.environment === 'test' ? 'https://stageapigw.trendyol.com/integration' : 'https://apigw.trendyol.com/integration';
  const product = () => `${base}/product/sellers/${encodeURIComponent(config.sellerId)}`;
  const headers = () => ({
    Authorization: `Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64')}`,
    'User-Agent': `${config.sellerId} - SelfIntegration`,
  });

  async function pages(path: string, each: (body: unknown) => void): Promise<void> {
    for (let page = 0; page < MAX_PAGES && page * PAGE_SIZE < 10_000; page++) {
      const body = await http(`${product()}${path}?page=${page}&size=${PAGE_SIZE}`, headers());
      if (!isObject(body) || !Array.isArray(body.content)) throw new PermanentError('Trendyol ürün listesi beklenen biçimde değil');
      each(body);
      const totalPages = num(body.totalPages) ?? 0;
      if (page + 1 >= totalPages || body.content.length === 0) return;
      await pause(delayMs);
    }
  }

  return {
    store,
    isConfigured: () => Boolean(config.sellerId && config.apiKey && config.apiSecret),

    async testConnection() {
      const body = await http(`${product()}/products/approved?page=0&size=1`, headers());
      if (!isObject(body) || !Array.isArray(body.content)) throw new PermanentError('Trendyol beklenmeyen bir yanıt döndürdü');
    },

    async fetchListings() {
      const listings: Listing[] = [];
      await pages('/products/approved', (body) => listings.push(...parseTrendyolApproved(body, store)));
      // Adet ve en güncel fiyat stok-fiyat servisinden.
      const byBarcode = new Map(listings.map((l) => [l.key, l]));
      await pages('/products/approved/inventory-and-price', (body) => {
        for (const content of arr(isObject(body) ? body.content : null)) {
          if (!isObject(content)) continue;
          for (const v of arr(content.variants)) {
            if (!isObject(v)) continue;
            const l = byBarcode.get(text(v.barcode));
            if (!l) continue;
            l.quantity = num(v.quantity);
            const sale = price(v.salePrice);
            const list = price(v.listPrice);
            if (sale !== null) l.salePrice = sale;
            l.ref.listPriceRaw = list;
            l.listPrice = list && l.salePrice && list > l.salePrice ? list : null;
            if (l.onSale && l.quantity === 0) l.status = 'Stok yok';
          }
        }
      });
      return listings;
    },

    async fetchBuybox(listings) {
      const out: BuyboxInfo[] = [];
      for (const group of chunk(listings.filter((l) => l.onSale), BUYBOX_BATCH)) {
        const body = await http(
          `${product()}/products/buybox-information`,
          { ...headers(), 'Content-Type': 'application/json' },
          { body: JSON.stringify({ barcodes: group.map((l) => l.key) }) },
        );
        for (const info of arr(isObject(body) ? body.buyboxInfo : null)) {
          if (!isObject(info)) continue;
          out.push({
            key: text(info.barcode),
            rank: num(info.buyboxOrder),
            buyboxPrice: price(info.buyboxPrice),
            sellerCount: null,
            hasMultipleSellers: typeof info.hasMultipleSeller === 'boolean' ? info.hasMultipleSeller : null,
            competitors: [],
          });
        }
        await pause(delayMs);
      }
      return out;
    },

    async submitPrices(changes: PriceChange[]) {
      if (changes.length > TRENDYOL_PRICE_BATCH) throw new Error('Trendyol tek istekte en fazla 1000 ürün kabul eder');
      // Adet gönderilmez: doküman yalnızca fiyat değişiyorsa stok alanının zorunlu olmadığını söylüyor.
      const items = changes.map((c) => ({
        barcode: c.barcode,
        salePrice: tlNumber(c.newSale),
        listPrice: tlNumber(Math.max(c.newList ?? c.newSale, c.newSale)),
      }));
      const body = await http(
        `${base}/inventory/sellers/${encodeURIComponent(config.sellerId)}/products/price-and-inventory`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify({ items }), once: true },
      );
      const batchId = isObject(body) ? text(body.batchRequestId) : '';
      if (!batchId) throw new PermanentError('Trendyol işlem numarası (batchRequestId) döndürmedi');
      return { batchId };
    },

    async checkBatch(batchId, changes) {
      const body = await http(`${product()}/products/batch-requests/${encodeURIComponent(batchId)}`, headers());
      return parseTrendyolBatch(body, changes);
    },

    async submitStock(changes: StockChange[]) {
      if (changes.length > TRENDYOL_PRICE_BATCH) throw new Error('Trendyol tek istekte en fazla 1000 ürün kabul eder');
      // Doküman: yalnızca stok güncellenirken fiyat alanlarının gönderilmesi zorunlu değil; ürün başına en fazla 20.000 adet.
      const items = changes.map((c) => ({ barcode: c.barcode, quantity: c.newQty }));
      const body = await http(
        `${base}/inventory/sellers/${encodeURIComponent(config.sellerId)}/products/price-and-inventory`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify({ items }), once: true },
      );
      const batchId = isObject(body) ? text(body.batchRequestId) : '';
      if (!batchId) throw new PermanentError('Trendyol işlem numarası (batchRequestId) döndürmedi');
      return { batchId };
    },

    async checkStockBatch(batchId, changes) {
      const body = await http(`${product()}/products/batch-requests/${encodeURIComponent(batchId)}`, headers());
      return parseTrendyolBatch(body, changes);
    },
  };
}

export function parseTrendyolBatch(body: unknown, changes: ChangeBase[]): BatchStatus {
  if (!isObject(body)) throw new PermanentError('Trendyol işlem sonucu beklenen biçimde değil');
  // Canlı yanıtta (2026-11-24) üst düzeyde "status" alanı yok; yalnızca kalemlerde SUCCESS/FAILED var.
  // Bütün kalemler sonuçlandıysa iş bitmiş sayılır.
  const items = arr(body.items).filter(isObject);
  const finished = (s: unknown) => ['SUCCESS', 'FAILED'].includes(text(s).toUpperCase());
  const expected = num(body.itemCount) ?? changes.length;
  const done =
    text(body.status).toUpperCase() === 'COMPLETED' || (text(body.status) === '' && items.length >= Math.min(expected, changes.length) && items.length > 0 && items.every((i) => finished(i.status)));
  const byBarcode = new Map<string, { ok: boolean; message: string }>();
  for (const item of arr(body.items)) {
    if (!isObject(item)) continue;
    const req = isObject(item.requestItem) ? item.requestItem : {};
    const barcode = text(req.barcode) || text(item.barcode);
    const ok = text(item.status).toUpperCase() === 'SUCCESS';
    const reasons = arr(item.failureReasons).map((r) => (isObject(r) ? text(r.message) || text(r.key) : text(r))).filter(Boolean);
    byBarcode.set(barcode, { ok, message: ok ? '' : short(reasons.join('; ') || 'Trendyol reddetti') });
  }
  return {
    done,
    results: changes
      .filter((c) => byBarcode.has(c.barcode) || done)
      .map((c) => {
        const r = byBarcode.get(c.barcode);
        return { key: c.key, ok: r?.ok ?? false, message: r ? r.message : 'Trendyol sonuçta bu ürünü listelemedi' };
      }),
  };
}
