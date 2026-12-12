import type { Adapter, BatchStatus, BuyboxCompetitor, BuyboxInfo, ChangeBase, Listing, PriceChange, StockChange, Store } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { arr, bool, chunk, isObject, MAX_PAGES, num, pause, price, short, text, tlNumber } from './common.ts';

export interface HepsiburadaConfig {
  merchantId: string;
  username: string;
  password: string;
  userAgent: string;
  environment: 'live' | 'test';
}

const PAGE_SIZE = 500;
/** Doküman: buybox sorgusunda en fazla 10 SKU, virgülle ayrılır. */
const BUYBOX_BATCH = 10;
/** Doküman: komisyon sorgusunda en fazla 50 SKU; dakikada ~240 istek. */
const COMMISSION_BATCH = 50;
/** Doküman: tek istekte en fazla 4000 SKU; aynı anda bekleyen işlem 5'i geçemez. */
export const HEPSIBURADA_PRICE_BATCH = 4000;

const REASON_LABEL: Record<string, string> = {
  PriceIsLessThanOrEqualToZero: 'Fiyat yok',
  StockIsLessThanOrEqualToZero: 'Stok yok',
  AvailableStockIsLessThanOrEqualToZero: 'Stok yok',
  ByMerchant: 'Satıcı kapattı',
};

export function parseHepsiburadaListings(body: unknown, store: Store): Listing[] {
  const out: Listing[] = [];
  for (const l of arr(isObject(body) ? body.listings : null)) {
    if (!isObject(l)) continue;
    const hbSku = text(l.hepsiburadaSku);
    if (!hbSku) continue;
    const merchantSku = text(l.merchantSku);
    const salable = bool(l.isSalable);
    const locked = bool(l.isLocked) || bool(l.isFrozen);
    const suspended = bool(l.isSuspended);
    const reasons = arr(l.deactivationReasons).map(text).filter(Boolean);
    const lockReasons = [...arr(l.lockReasons), ...arr(l.freezeReasons)].map((r) => (isObject(r) ? text(r.description) || text(r.reason) : text(r))).filter(Boolean);
    const finalPrice = arr(l.pricings).map((p) => (isObject(p) ? price(p.finalPrice ?? p.FinalPrice) : null)).find((p) => p !== null) ?? null;
    out.push({
      store,
      key: hbSku,
      stockCode: merchantSku || hbSku,
      barcode: '',
      title: '',
      imageUrl: '',
      productUrl: `https://www.hepsiburada.com/-p-${encodeURIComponent(hbSku)}`,
      salePrice: price(l.price),
      listPrice: null,
      quantity: num(l.availableStock),
      onSale: salable && !locked && !suspended,
      status: suspended ? 'Askıda' : locked ? 'Kilitli' : salable ? 'Satışta' : reasons.map((r) => REASON_LABEL[r] ?? r).join(', ') || 'Satışta değil',
      vatRate: null,
      commissionRate: null,
      locked,
      lockReason: lockReasons.join(', '),
      ref: {
        hepsiburadaSku: hbSku,
        merchantSku,
        dispatchTime: num(l.dispatchTime),
        campaignPrice: finalPrice,
        priceIncreaseDisabled: bool(l.priceIncreaseDisabled),
        priceDecreaseDisabled: bool(l.priceDecreaseDisabled),
        stockDecreaseDisabled: bool(l.stockDecreaseDisabled),
      },
    });
  }
  return out;
}

/**
 * Buybox yanıtı satıcı adlarını verir, kimliğimizi vermez. Bizim satırımız fiyatı ve kargoya veriliş süresi bizimkiyle
 * aynı olan satırdır; birden çok ürün bakılarak en sık eşleşen mağaza adı "biz" kabul edilir.
 */
export function parseHepsiburadaBuybox(body: unknown, listings: Listing[], knownName: string | null): { infos: BuyboxInfo[]; ourName: string | null } {
  const byKey = new Map(listings.map((l) => [l.key, l]));
  const variants = arr(isObject(body) ? body.variants : null).filter(isObject);
  // Buybox fiyatı kampanyalı (son) fiyat olabilir; ikisinden biri tutarsa bizim satır sayılır.
  const ownPrice = (own: Listing, p: number | null) => p !== null && (p === own.salePrice || p === own.ref.campaignPrice);
  let ourName = knownName;
  if (!ourName) {
    const votes = new Map<string, number>();
    for (const v of variants) {
      const own = byKey.get(text(v.sku));
      if (!own || own.salePrice === null) continue;
      for (const o of arr(v.buyboxOrders).filter(isObject)) {
        if (ownPrice(own, price(o.price)) && num(o.dispatchTime) === num(own.ref.dispatchTime)) {
          const name = text(o.merchantName);
          votes.set(name, (votes.get(name) ?? 0) + 1);
        }
      }
    }
    const best = [...votes.entries()].sort((a, b) => b[1] - a[1])[0];
    if (best && best[0]) ourName = best[0];
  }
  const infos = variants.map((v): BuyboxInfo => {
    const own = byKey.get(text(v.sku));
    const competitors: BuyboxCompetitor[] = arr(v.buyboxOrders)
      .filter(isObject)
      .map((o) => ({
        rank: num(o.rank) ?? 0,
        merchant: text(o.merchantName),
        price: price(o.price),
        dispatchDays: num(o.dispatchTime),
        rating: num(o.merchantRating),
        isUs: false,
      }))
      .sort((a, b) => a.rank - b.rank);
    let us = ourName ? competitors.find((c) => c.merchant === ourName) : undefined;
    if (!us && own) us = competitors.find((c) => ownPrice(own, c.price) && c.dispatchDays === num(own.ref.dispatchTime));
    if (!us && own) us = competitors.find((c) => ownPrice(own, c.price));
    // Satıştaki ilanımızda tek satıcı varsa o satıcı biziz (canlıda adı boş gelebiliyor).
    if (!us && own?.onSale && competitors.length === 1) us = competitors[0];
    if (us) us.isUs = true;
    return {
      key: text(v.sku),
      rank: us ? us.rank : null,
      buyboxPrice: competitors[0]?.price ?? null,
      sellerCount: competitors.length,
      hasMultipleSellers: competitors.length > 1,
      competitors,
    };
  });
  return { infos, ourName };
}

export function createHepsiburadaAdapter(store: Store, config: HepsiburadaConfig, http: HttpGet, delayMs = 260): Adapter {
  const base = config.environment === 'test' ? 'https://listing-external-sit.hepsiburada.com' : 'https://listing-external.hepsiburada.com';
  const id = () => encodeURIComponent(config.merchantId);
  const headers = () => ({
    Authorization: `Basic ${Buffer.from(`${config.username}:${config.password}`).toString('base64')}`,
    'User-Agent': config.userAgent,
  });
  let ourName: string | null = null;

  return {
    store,
    isConfigured: () => Boolean(config.merchantId && config.username && config.password && config.userAgent),

    async testConnection() {
      const body = await http(`${base}/listings/merchantid/${id()}?offset=0&limit=1`, headers());
      if (!isObject(body) || !Array.isArray(body.listings)) throw new PermanentError('Hepsiburada beklenmeyen bir yanıt döndürdü');
    },

    async fetchListings() {
      const listings: Listing[] = [];
      for (let page = 0; page < MAX_PAGES; page++) {
        const body = await http(`${base}/listings/merchantid/${id()}?offset=${page * PAGE_SIZE}&limit=${PAGE_SIZE}`, headers());
        if (!isObject(body) || !Array.isArray(body.listings)) throw new PermanentError('Hepsiburada listing yanıtı beklenen biçimde değil');
        listings.push(...parseHepsiburadaListings(body, store));
        const total = num(body.totalCount) ?? 0;
        if (body.listings.length < PAGE_SIZE || (page + 1) * PAGE_SIZE >= total) break;
        await pause(delayMs);
      }
      // Komisyon oranı ayrı serviste; hata verirse ilanlar yine gelir.
      const byKey = new Map(listings.map((l) => [l.key, l]));
      try {
        for (const group of chunk(listings, COMMISSION_BATCH)) {
          const body = await http(`${base}/commissions/merchantid/${id()}?skuList=${group.map((l) => encodeURIComponent(l.key)).join(',')}`, headers());
          for (const c of arr(isObject(body) ? body.commissions : null)) {
            if (!isObject(c)) continue;
            const l = byKey.get(text(c.hepsiburadaSku));
            if (l) l.commissionRate = num(c.rate);
          }
          await pause(delayMs);
        }
      } catch {
        // Komisyon bilgisi olmadan devam edilir.
      }
      return listings;
    },

    async fetchBuybox(listings) {
      const salable = listings.filter((l) => l.onSale);
      const out: BuyboxInfo[] = [];
      for (const group of chunk(salable, BUYBOX_BATCH)) {
        let body: unknown;
        try {
          body = await http(`${base}/buybox-orders/merchantid/${id()}?skuList=${group.map((l) => encodeURIComponent(l.key)).join(',')}`, headers());
        } catch (error) {
          // Satışta görünüp buybox kaydı olmayan SKU 404 dönebiliyor; o grup atlanır.
          if (error instanceof PermanentError && /\(404\)/.test(error.message)) continue;
          throw error;
        }
        const parsed = parseHepsiburadaBuybox(body, group, ourName);
        ourName = parsed.ourName;
        out.push(...parsed.infos);
        await pause(delayMs);
      }
      return out;
    },

    async submitPrices(changes: PriceChange[]) {
      const items = changes.map((c) => ({
        hepsiburadaSku: String(c.ref.hepsiburadaSku ?? c.key),
        merchantSku: String(c.ref.merchantSku ?? c.stockCode),
        price: tlNumber(c.newSale),
      }));
      const body = await http(
        `${base}/listings/merchantid/${id()}/price-uploads`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify(items), once: true },
      );
      const batchId = isObject(body) ? text(body.id) || text(body.Id) : '';
      if (!batchId) throw new PermanentError('Hepsiburada işlem numarası döndürmedi');
      return { batchId };
    },

    async checkBatch(batchId, changes) {
      const body = await http(`${base}/listings/merchantid/${id()}/price-uploads/id/${encodeURIComponent(batchId)}`, headers());
      return parseHepsiburadaUpload(body, changes);
    },

    async submitStock(changes: StockChange[]) {
      // Doküman (Listing Stok Güncelleme): availableStock zorunlu; HB SKU ya da satıcı SKU'su yeterli. 0 ilanı satışa kapatır.
      const items = changes.map((c) => ({
        hepsiburadaSku: String(c.ref.hepsiburadaSku ?? c.key),
        merchantSku: String(c.ref.merchantSku ?? c.stockCode),
        availableStock: c.newQty,
      }));
      const body = await http(
        `${base}/listings/merchantid/${id()}/stock-uploads`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify(items), once: true },
      );
      const batchId = isObject(body) ? text(body.id) || text(body.Id) : '';
      if (!batchId) throw new PermanentError('Hepsiburada işlem numarası döndürmedi');
      return { batchId };
    },

    async checkStockBatch(batchId, changes) {
      const body = await http(`${base}/listings/merchantid/${id()}/stock-uploads/id/${encodeURIComponent(batchId)}`, headers());
      return parseHepsiburadaUpload(body, changes);
    },
  };
}

export function parseHepsiburadaUpload(body: unknown, changes: ChangeBase[]): BatchStatus {
  if (!isObject(body)) throw new PermanentError('Hepsiburada işlem sonucu beklenen biçimde değil');
  const status = text(body.status).toLowerCase();
  const done = status === 'done' || status === 'failed' || status === 'completed';
  if (!done) return { done: false, results: [] };
  const failed = new Map<string, string>();
  const keyOf = (o: Record<string, unknown>) => text(o.hepsiburadaSku) || text(o.HepsiburadaSku);
  for (const e of arr(body.errors)) {
    if (!isObject(e)) continue;
    const reasons = arr(e.errors ?? e.Errors).map((x) => (isObject(x) ? text(x.message) || text(x.string) : text(x))).filter(Boolean);
    failed.set(keyOf(e) || text(e.merchantSku), short(reasons.join(', ') || 'Hepsiburada reddetti'));
  }
  for (const v of arr(body.priceValidations)) {
    if (!isObject(v)) continue;
    const range = `${num(v.minPrice) ?? '?'} - ${num(v.maxPrice) ?? '?'} TL`;
    failed.set(keyOf(v) || text(v.merchantSku), short(`${text(v.type) === 'MinLock' ? 'Düşük fiyat' : 'Yüksek fiyat'} nedeniyle kilitlendi (izin verilen aralık ${range}). ${text(v.description)}`));
  }
  const allFailed = status === 'failed' && failed.size === 0;
  return {
    done: true,
    results: changes.map((c) => {
      const message = failed.get(c.key) ?? failed.get(c.stockCode);
      if (allFailed) return { key: c.key, ok: false, message: 'Hepsiburada işlemi başarısız bildirdi' };
      return { key: c.key, ok: message === undefined, message: message ?? '' };
    }),
  };
}
