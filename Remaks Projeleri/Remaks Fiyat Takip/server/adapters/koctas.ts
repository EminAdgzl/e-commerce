import type { Adapter, BatchStatus, ChangeBase, Listing, PriceChange, StockChange, Store } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { arr, bool, isObject, MAX_PAGES, multipartFile, num, pause, price, short, text, tlNumber } from './common.ts';

export interface KoctasConfig {
  apiKey: string;
}

const BASE = 'https://koctas.mirakl.net';
/** Mirakl sayfalama: max en fazla 100. */
const PAGE_SIZE = 100;
export const KOCTAS_PRICE_BATCH = 1000;

const INACTIVITY: Record<string, string> = {
  SHOP_NOT_OPEN: 'Mağaza kapalı',
  ZERO_QUANTITY: 'Stok yok',
  NO_PRICE: 'Fiyat yok',
  PRODUCT_NOT_SYNCHRONIZED: 'Ürün eşleşmedi',
};

export function parseKoctasOffers(body: unknown, store: Store): Listing[] {
  const out: Listing[] = [];
  for (const o of arr(isObject(body) ? body.offers : null)) {
    if (!isObject(o)) continue;
    const shopSku = text(o.shop_sku);
    if (!shopSku) continue;
    const pricing = isObject(o.applicable_pricing) ? o.applicable_pricing : {};
    const origin = price(pricing.unit_origin_price) ?? price(o.price);
    const discounted = price(pricing.unit_discount_price);
    const sale = discounted ?? price(pricing.price) ?? price(o.price);
    const ean = arr(o.product_references).filter(isObject).find((r) => /EAN|BARCODE/i.test(text(r.reference_type)));
    const reasons = arr(o.inactivity_reasons).map(text).filter(Boolean);
    const active = bool(o.active);
    out.push({
      store,
      key: shopSku,
      stockCode: shopSku,
      barcode: ean ? text(ean.reference) : '',
      title: text(o.product_title),
      imageUrl: '',
      productUrl: '',
      salePrice: sale,
      listPrice: origin && sale && origin > sale ? origin : null,
      quantity: num(o.quantity),
      onSale: active,
      status: active ? 'Satışta' : reasons.map((r) => INACTIVITY[r] ?? r).join(', ') || 'Pasif',
      vatRate: null,
      commissionRate: null,
      locked: false,
      lockReason: '',
      ref: { shopSku, productSku: text(o.product_sku), hasDiscount: discounted !== null || isObject(o.discount) },
    });
  }
  return out;
}

export function createKoctasAdapter(store: Store, config: KoctasConfig, http: HttpGet, delayMs = 300): Adapter {
  const headers = () => ({ Authorization: config.apiKey });
  return {
    store,
    isConfigured: () => Boolean(config.apiKey),
    async testConnection() {
      const body = await http(`${BASE}/api/offers?max=1&offset=0`, headers());
      if (!isObject(body) || !Array.isArray(body.offers)) throw new PermanentError('Koçtaş beklenmeyen bir yanıt döndürdü');
    },
    async fetchListings() {
      const out: Listing[] = [];
      for (let page = 0; page < MAX_PAGES; page++) {
        const body = await http(`${BASE}/api/offers?max=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`, headers());
        if (!isObject(body) || !Array.isArray(body.offers)) throw new PermanentError('Koçtaş teklif listesi beklenen biçimde değil');
        out.push(...parseKoctasOffers(body, store));
        const total = num(body.total_count) ?? 0;
        if (body.offers.length < PAGE_SIZE || (page + 1) * PAGE_SIZE >= total) break;
        await pause(delayMs);
      }
      return out;
    },
    async submitPrices(changes: PriceChange[]) {
      // PRI01: dosyadaki fiyat teklifin tüm fiyatlarının yerine geçer. İndirimli teklif önizlemede engellenir.
      const lines = ['"offer-sku";"price"', ...changes.map((c) => `"${String(c.ref.shopSku ?? c.key).replace(/"/g, '""')}";"${tlNumber(c.newSale).toFixed(2)}"`)];
      const file = multipartFile('file', 'fiyat.csv', 'text/csv', lines.join('\n'));
      const body = await http(`${BASE}/api/offers/pricing/imports`, { ...headers(), 'Content-Type': file.contentType }, { body: file.body, once: true });
      const batchId = isObject(body) ? text(body.import_id) || text(body.importId) : '';
      if (!batchId) throw new PermanentError('Koçtaş fiyat dosyası için işlem numarası döndürmedi');
      return { batchId };
    },
    async checkBatch(batchId, changes) {
      const body = await http(`${BASE}/api/offers/pricing/imports?import_id=${encodeURIComponent(batchId)}`, headers());
      const status = parseKoctasImport(body);
      if (!status.done) return { done: false, results: [] };
      if (status.errorLines === 0 && status.failed === false) return { done: true, results: changes.map((c) => ({ key: c.key, ok: true, message: '' })) };
      // Hatalı satırlar için hata raporu (PRI03); okunamazsa sonuç belirsiz bırakılır.
      let report = '';
      try {
        report = String(await http(`${BASE}/api/offers/pricing/imports/${encodeURIComponent(batchId)}/error_report`, headers(), { body: '', method: 'GET', text: true }));
      } catch {
        report = '';
      }
      return koctasResults(report, changes, status.failed);
    },
    async submitStock(changes: StockChange[]) {
      // STO01: yalnızca stok dosyası; depo kodu verilmezse adet teklifin genel stoğu sayılır.
      const lines = ['"offer-sku";"quantity"', ...changes.map((c) => `"${String(c.ref.shopSku ?? c.key).replace(/"/g, '""')}";"${c.newQty}"`)];
      const file = multipartFile('file', 'stok.csv', 'text/csv', lines.join('\n'));
      const body = await http(`${BASE}/api/offers/stock/imports`, { ...headers(), 'Content-Type': file.contentType }, { body: file.body, once: true });
      const batchId = isObject(body) ? text(body.import_id) || text(body.importId) : '';
      if (!batchId) throw new PermanentError('Koçtaş stok dosyası için işlem numarası döndürmedi');
      return { batchId };
    },
    async checkStockBatch(batchId, changes) {
      // STO02 durum, STO03 hata raporu (ilk sütun hatalı satırın numarası, ikinci sütun sebep).
      const body = await http(`${BASE}/api/offers/stock/imports/${encodeURIComponent(batchId)}/status`, headers());
      const status = parseKoctasImport(body);
      if (!status.done) return { done: false, results: [] };
      if (status.errorLines === 0 && status.failed === false) return { done: true, results: changes.map((c) => ({ key: c.key, ok: true, message: '' })) };
      let report = '';
      try {
        report = String(await http(`${BASE}/api/offers/stock/imports/${encodeURIComponent(batchId)}/error_report`, headers(), { body: '', method: 'GET', text: true }));
      } catch {
        report = '';
      }
      return koctasStockResults(report, changes, status.failed);
    },
  };
}

export function parseKoctasImport(body: unknown): { done: boolean; errorLines: number; failed: boolean } {
  const item = arr(isObject(body) ? body.data : null).find(isObject) ?? (isObject(body) ? body : {});
  const status = text(item.status).toUpperCase();
  const done = ['COMPLETE', 'COMPLETED', 'FAILED', 'CANCELLED'].includes(status);
  return { done, errorLines: num(item.lines_in_error) ?? 0, failed: status === 'FAILED' || status === 'CANCELLED' };
}

export function koctasResults(report: string, changes: ChangeBase[], failed: boolean): BatchStatus {
  const errors = new Map<string, string>();
  for (const line of report.split(/\r?\n/).slice(1)) {
    const cells = line.split(';').map((c) => c.replace(/^"|"$/g, '').trim());
    if (cells[0]) errors.set(cells[0], short(cells.slice(1).filter(Boolean).join(' ') || 'Koçtaş reddetti'));
  }
  return {
    done: true,
    results: changes.map((c) => {
      const sku = String(c.ref.shopSku ?? c.key);
      const message = errors.get(sku);
      if (message) return { key: c.key, ok: false, message };
      if (failed || !report) return { key: c.key, ok: false, message: failed ? 'Koçtaş fiyat dosyasını işlemedi' : 'Koçtaş hata raporu okunamadı; satıcı panelinden kontrol edin' };
      return { key: c.key, ok: true, message: '' };
    }),
  };
}

/**
 * Stok dosyası hata raporu. Mirakl ilk sütuna hatalı satırın numarasını yazıyor (başlık 1. satır);
 * ilk sütun teklif kodu çıkarsa koda göre eşlenir.
 */
export function koctasStockResults(report: string, changes: ChangeBase[], failed: boolean): BatchStatus {
  const bySku = new Map<string, string>();
  const byLine = new Map<number, string>();
  for (const line of report.split(/\r?\n/).slice(1)) {
    const cells = line.split(';').map((c) => c.replace(/^"|"$/g, '').trim());
    if (!cells[0]) continue;
    const message = short(cells.slice(1).filter(Boolean).join(' ') || 'Koçtaş reddetti');
    if (/^\d+$/.test(cells[0])) byLine.set(Number(cells[0]), message);
    else bySku.set(cells[0], message);
  }
  return {
    done: true,
    results: changes.map((c, index) => {
      const message = bySku.get(String(c.ref.shopSku ?? c.key)) ?? byLine.get(index + 2);
      if (message) return { key: c.key, ok: false, message };
      if (failed || !report) return { key: c.key, ok: false, message: failed ? 'Koçtaş stok dosyasını işlemedi' : 'Koçtaş hata raporu okunamadı; satıcı panelinden kontrol edin' };
      return { key: c.key, ok: true, message: '' };
    }),
  };
}
