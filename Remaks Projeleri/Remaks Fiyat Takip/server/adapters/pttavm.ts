import { randomUUID } from 'node:crypto';
import type { Adapter, BatchStatus, ChangeBase, Listing, PriceChange, StockChange, Store } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { arr, bool, isObject, num, pause, price, short, text, tlNumber } from './common.ts';

export interface PttavmConfig {
  apiKey: string;
  accessToken: string;
}

const BASE = 'https://integration-api.pttavm.com/api/v1';
/** Doküman: tek istekte en fazla 1000 ürün; aynı istek 5 dakika içinde tekrar gönderilemez. */
export const PTTAVM_PRICE_BATCH = 1000;

/**
 * KDV dahil satış fiyatı. Canlı veride kdVli 0, kdVsiz dolu geliyor; KDV oranıyla hesaplanır.
 * İskonto yüzde olarak KDV hariç fiyattan düşülür (doküman formülü).
 */
export function pttavmSalePrice(p: Record<string, unknown>): number | null {
  const withVat = price(p.kdVli);
  const withoutVat = num(p.kdVsiz);
  const rate = num(p.kdvOran) ?? 0;
  const discount = Math.min(Math.max(num(p.iskonto) ?? 0, 0), 70);
  const gross = withVat !== null ? withVat / 100 : withoutVat !== null && withoutVat > 0 ? withoutVat * (1 + rate / 100) : null;
  if (gross === null) return null;
  return Math.round(gross * (1 - discount / 100) * 100);
}

export function parsePttavmProducts(items: unknown[], store: Store): Listing[] {
  const out: Listing[] = [];
  for (const p of items) {
    if (!isObject(p)) continue;
    const barcode = text(p.barkod);
    if (!barcode) continue;
    const quantity = num(p.miktar);
    const active = bool(p.aktif);
    const iskonto = num(p.iskonto) ?? 0;
    const sale = pttavmSalePrice(p);
    const slug = text(p.urunUrl);
    out.push({
      store,
      key: barcode,
      stockCode: text(p.urunKodu) || barcode,
      barcode,
      title: text(p.urunAdi),
      imageUrl: arr(p.resimListesi).filter(isObject).map((r) => text(r.url)).find(Boolean) ?? '',
      productUrl: slug ? `https://www.pttavm.com/${slug.split('/').map(encodeURIComponent).join('/')}` : '',
      salePrice: sale,
      listPrice: null,
      quantity,
      onSale: active && (quantity ?? 0) > 0 && sale !== null,
      status: !active ? 'Pasif' : (quantity ?? 0) > 0 ? 'Satışta' : 'Stok yok',
      vatRate: num(p.kdvOran),
      commissionRate: null,
      locked: false,
      lockReason: '',
      ref: { barcode, productId: num(p.urunId), iskonto, hasVariants: arr(p.variantListesi).length > 1 },
    });
  }
  return out;
}

export function createPttavmAdapter(store: Store, config: PttavmConfig, http: HttpGet, delayMs = 500): Adapter {
  const headers = () => ({ 'Api-Key': config.apiKey, 'access-token': config.accessToken, 'X-Correlation-Id': randomUUID() });
  const search = (active: boolean, inStock: boolean, page: number) =>
    http(`${BASE}/products/search?categoryId=0&subCategoryId=0&isActive=${active}&isInStock=${inStock}&merchantCategoryId=0&searchPage=${page}`, headers());

  async function track(batchId: string, changes: ChangeBase[]) {
    const url = `${BASE}/products/tracking-result/${encodeURIComponent(batchId)}`;
    let body: unknown;
    try {
      body = await http(url, headers());
    } catch (error) {
      // Doküman yöntemi POST yazıyor, örnek GET; GET reddedilirse POST denenir (yalnızca okuma).
      if (!(error instanceof PermanentError) || !/\(405\)/.test(error.message)) throw error;
      body = await http(url, { ...headers(), 'Content-Type': 'application/json' }, { body: '{}' });
    }
    return parsePttavmTracking(body, changes);
  }

  return {
    store,
    isConfigured: () => Boolean(config.apiKey && config.accessToken),
    async testConnection() {
      const body = await search(true, true, 0);
      if (!Array.isArray(body)) throw new PermanentError('PttAVM beklenmeyen bir yanıt döndürdü');
    },
    async fetchListings() {
      // Servis isActive ve isInStock filtrelerini zorunlu tutuyor; dört birleşim çekilip barkoda göre tekilleştirilir.
      const byBarcode = new Map<string, Listing>();
      for (const [active, inStock] of [[true, true], [true, false], [false, true], [false, false]] as const) {
        for (let page = 0; page < 50; page++) {
          const body = await search(active, inStock, page);
          if (!Array.isArray(body)) throw new PermanentError('PttAVM ürün listesi beklenen biçimde değil');
          for (const l of parsePttavmProducts(body, store)) byBarcode.set(l.key, l);
          const rowCount = num(isObject(body[0]) ? body[0].rowCount : null) ?? 0;
          // Canlıda tek sayfa bütün ürünleri döndürüyor; rowCount kadar geldiyse durulur.
          if (body.length === 0 || body.length >= rowCount) break;
          await pause(delayMs);
        }
        await pause(delayMs);
      }
      return [...byBarcode.values()];
    },
    async submitPrices(changes: PriceChange[]) {
      // İskonto açıkça 0 gönderilir (gönderilmese de 0 sayılıyor); iskontolu ürün önizlemede engellenir.
      const items = changes.map((c) => ({ barcode: c.barcode, priceWithVAT: tlNumber(c.newSale), discount: 0 }));
      const body = await http(`${BASE}/products/stock-prices`, { ...headers(), 'Content-Type': 'application/json' }, { body: JSON.stringify({ items }), once: true });
      if (isObject(body) && body.success === false) {
        const error = new PermanentError('PttAVM fiyat isteğini reddetti');
        error.detail = text(body.message) || 'açıklama yok';
        throw error;
      }
      const batchId = isObject(body) ? text(body.trackingId) : '';
      if (!batchId) throw new PermanentError('PttAVM takip numarası döndürmedi');
      return { batchId };
    },
    async submitStock(changes: StockChange[]) {
      // Doküman: yalnızca güncellenecek alan gönderilir; adet 0-9999. İskontolu ve varyantlı ürün önizlemede engellenir.
      const items = changes.map((c) => ({ barcode: c.barcode, quantity: c.newQty }));
      const body = await http(`${BASE}/products/stock-prices`, { ...headers(), 'Content-Type': 'application/json' }, { body: JSON.stringify({ items }), once: true });
      if (isObject(body) && body.success === false) {
        const error = new PermanentError('PttAVM stok isteğini reddetti');
        error.detail = text(body.message) || 'açıklama yok';
        throw error;
      }
      const batchId = isObject(body) ? text(body.trackingId) : '';
      if (!batchId) throw new PermanentError('PttAVM takip numarası döndürmedi');
      return { batchId };
    },
    async checkStockBatch(batchId, changes) {
      return track(batchId, changes);
    },
    checkBatch: track,
  };
}

export function parsePttavmTracking(body: unknown, changes: ChangeBase[]): BatchStatus {
  if (!isObject(body)) throw new PermanentError('PttAVM takip sonucu beklenen biçimde değil');
  const status = text(body.status).toLowerCase();
  const progress = num(body.progress) ?? 0;
  const sub = isObject(body.productsSubTrackingResult) ? body.productsSubTrackingResult : {};
  const done = status === 'completed' || status === 'cancelled' || progress >= 100;
  if (!done) return { done: false, results: [] };
  const byBarcode = new Map<string, { ok: boolean; message: string }>();
  for (const info of arr(sub.productBasedInfos)) {
    if (!isObject(info)) continue;
    const ok = text(info.status).toLowerCase() === 'completed';
    const reasons = arr(info.failureReasons).map(text).filter(Boolean);
    byBarcode.set(text(info.barcode), { ok, message: ok ? '' : short(reasons.join(', ') || text(info.message) || 'PttAVM işlemedi') });
  }
  return {
    done: true,
    results: changes.map((c) => {
      const r = byBarcode.get(c.barcode);
      if (r) return { key: c.key, ...r };
      return status === 'cancelled' ? { key: c.key, ok: false, message: 'PttAVM işlemi iptal etti' } : { key: c.key, ok: true, message: '' };
    }),
  };
}
