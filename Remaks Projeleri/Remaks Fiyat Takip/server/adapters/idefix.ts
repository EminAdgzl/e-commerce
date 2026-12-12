import type { Adapter, BatchStatus, ChangeBase, Listing, PriceChange, StockChange, Store } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { arr, isObject, MAX_PAGES, num, pause, price, short, text, tlNumber } from './common.ts';

export interface IdefixConfig {
  vendorId: string;
  apiKey: string;
  apiSecret: string;
}

const BASE = 'https://merchantapi.idefix.com';
const PAGE_SIZE = 100;
/** Doküman tek istekteki üst sınırı yazmıyor; temkinli bir değer. */
export const IDEFIX_PRICE_BATCH = 200;

const STATUS_LABEL: Record<string, string> = {
  ready_for_sale: 'Satışta',
  not_matched: 'Eşleşmedi',
  waiting_approval: 'Onay bekliyor',
  rejected: 'Reddedildi',
  passive: 'Pasif',
};

export function parseIdefixProducts(body: unknown, store: Store): Listing[] {
  const out: Listing[] = [];
  for (const p of arr(isObject(body) ? body.products : null)) {
    if (!isObject(p)) continue;
    const barcode = text(p.barcode);
    if (!barcode) continue;
    const matched = isObject(p.matchedProduct) ? p.matchedProduct : {};
    const status = text(p.status);
    const sale = price(p.price);
    const list = price(p.comparePrice);
    const slug = text(matched.slug);
    out.push({
      store,
      key: barcode,
      stockCode: text(p.vendorStockCode) || barcode,
      barcode,
      title: text(p.title) || text(matched.name),
      imageUrl: arr(matched.images).map(text).find(Boolean) ?? arr(p.images).map((i) => (isObject(i) ? text(i.url) : '')).find(Boolean) ?? '',
      productUrl: slug ? `https://www.idefix.com/${slug.split('/').map(encodeURIComponent).join('/')}` : '',
      salePrice: sale,
      listPrice: list && sale && list > sale ? list : null,
      quantity: num(p.inventoryQuantity),
      onSale: status === 'ready_for_sale' && (num(p.inventoryQuantity) ?? 0) > 0 && sale !== null,
      // Canlıda fiyatı ve stoğu olmayan ilan da "ready_for_sale" geliyor.
      status:
        status === 'ready_for_sale' && sale === null
          ? 'Fiyat yok'
          : status === 'ready_for_sale' && (num(p.inventoryQuantity) ?? 0) <= 0
            ? 'Stok yok'
            : (STATUS_LABEL[status] ?? (status || 'Bilinmiyor')),
      vatRate: num(p.vatRate),
      commissionRate: null,
      locked: false,
      lockReason: '',
      ref: { barcode, comparePrice: list },
    });
  }
  return out;
}

export interface IdefixInventory {
  price: number | null;
  comparePrice: number | null;
  quantity: number | null;
  active: boolean;
}

/** Güncel stok-fiyat listesi (inventory/list). Havuz listesindeki fiyat ve stok güncel değil (canlıda 999.999 TL / boş geldi). */
export function parseIdefixInventory(body: unknown): Map<string, IdefixInventory> {
  const out = new Map<string, IdefixInventory>();
  for (const i of arr(isObject(body) ? body.items : null)) {
    if (!isObject(i) || !text(i.barcode)) continue;
    out.set(text(i.barcode), { price: price(i.price), comparePrice: price(i.comparePrice), quantity: num(i.inventoryQuantity), active: i.active !== false });
  }
  return out;
}

/** Havuz listesinden gelen ilana güncel fiyat ve stoğu yazar; satış durumunu yeniden hesaplar. */
export function applyIdefixInventory(listing: Listing, inv: IdefixInventory | undefined, poolStatus: string): void {
  if (!inv) return;
  listing.salePrice = inv.price;
  listing.listPrice = inv.comparePrice && inv.price && inv.comparePrice > inv.price ? inv.comparePrice : null;
  listing.quantity = inv.quantity;
  listing.ref.comparePrice = inv.comparePrice;
  const ready = poolStatus === 'ready_for_sale';
  listing.onSale = ready && inv.active && (inv.quantity ?? 0) > 0 && inv.price !== null;
  if (ready) listing.status = !inv.active ? 'Pasif' : inv.price === null ? 'Fiyat yok' : (inv.quantity ?? 0) <= 0 ? 'Stok yok' : 'Satışta';
}

const INVENTORY_PAGE = 1000;

export function createIdefixAdapter(store: Store, config: IdefixConfig, http: HttpGet, delayMs = 300): Adapter {
  const vendor = () => encodeURIComponent(config.vendorId);
  const headers = () => ({ 'X-API-KEY': Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64') });
  return {
    store,
    isConfigured: () => Boolean(config.vendorId && config.apiKey && config.apiSecret),
    async testConnection() {
      const body = await http(`${BASE}/pim/pool/${vendor()}/list?page=1&limit=1`, headers());
      if (!isObject(body) || !Array.isArray(body.products)) throw new PermanentError('İdefix beklenmeyen bir yanıt döndürdü');
    },
    async fetchListings() {
      const out: Listing[] = [];
      const poolStatus = new Map<string, string>();
      for (let page = 1; page <= MAX_PAGES; page++) {
        const body = await http(`${BASE}/pim/pool/${vendor()}/list?page=${page}&limit=${PAGE_SIZE}`, headers());
        if (!isObject(body) || !Array.isArray(body.products)) throw new PermanentError('İdefix ürün listesi beklenen biçimde değil');
        out.push(...parseIdefixProducts(body, store));
        for (const p of body.products) if (isObject(p)) poolStatus.set(text(p.barcode), text(p.status));
        if (body.products.length < PAGE_SIZE) break;
        await pause(delayMs);
      }
      // Fiyat ve stok güncel envanter servisinden (havuzdaki değerler eski olabiliyor).
      const inventory = new Map<string, IdefixInventory>();
      for (let page = 1; page <= MAX_PAGES; page++) {
        const body = await http(`${BASE}/pim/catalog/${vendor()}/inventory/list?page=${page}&limit=${INVENTORY_PAGE}`, headers());
        if (!isObject(body) || !Array.isArray(body.items)) throw new PermanentError('İdefix stok-fiyat listesi beklenen biçimde değil');
        for (const [k, v] of parseIdefixInventory(body)) inventory.set(k, v);
        if (page >= (num(body.pageCount) ?? 1) || body.items.length === 0) break;
        await pause(delayMs);
      }
      for (const l of out) applyIdefixInventory(l, inventory.get(l.key), poolStatus.get(l.key) ?? '');
      return out;
    },
    async submitPrices(changes: PriceChange[]) {
      // Yalnızca barkod ve fiyat alanları gönderilir; doküman yalnızca barkodu zorunlu tutuyor.
      const items = changes.map((c) => ({
        barcode: c.barcode,
        price: tlNumber(c.newSale),
        comparePrice: tlNumber(Math.max(c.newList ?? c.newSale, c.newSale)),
      }));
      const body = await http(
        `${BASE}/pim/catalog/${vendor()}/inventory-upload`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify({ items }), once: true },
      );
      const batchId = isObject(body) ? text(body.batchRequestId) : '';
      if (!batchId) throw new PermanentError('İdefix işlem numarası döndürmedi');
      return { batchId };
    },
    async checkBatch(batchId, changes) {
      const body = await http(`${BASE}/pim/catalog/${vendor()}/inventory-result/${encodeURIComponent(batchId)}`, headers());
      return parseIdefixResult(body, changes);
    },
    async submitStock(changes: StockChange[]) {
      // Doküman eksik alanların ne olacağını yazmıyor; fiyat bozulmasın diye gönderim anındaki fiyat da eklenir.
      const items = changes.map((c) => ({
        barcode: c.barcode,
        inventoryQuantity: c.newQty,
        ...(c.priceHint ? { price: tlNumber(c.priceHint.sale), comparePrice: tlNumber(Math.max(c.priceHint.list ?? c.priceHint.sale, c.priceHint.sale)) } : {}),
      }));
      const body = await http(
        `${BASE}/pim/catalog/${vendor()}/inventory-upload`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify({ items }), once: true },
      );
      const batchId = isObject(body) ? text(body.batchRequestId) : '';
      if (!batchId) throw new PermanentError('İdefix işlem numarası döndürmedi');
      return { batchId };
    },
    async checkStockBatch(batchId, changes) {
      const body = await http(`${BASE}/pim/catalog/${vendor()}/inventory-result/${encodeURIComponent(batchId)}`, headers());
      return parseIdefixResult(body, changes);
    },
  };
}

export function parseIdefixResult(body: unknown, changes: ChangeBase[]): BatchStatus {
  if (!isObject(body)) throw new PermanentError('İdefix işlem sonucu beklenen biçimde değil');
  const byBarcode = new Map<string, { status: string; reasons: string[] }>();
  for (const item of arr(body.items)) {
    if (!isObject(item)) continue;
    byBarcode.set(text(item.barcode), { status: text(item.status).toLowerCase(), reasons: arr(item.failureReasons).map((r) => (isObject(r) ? text(r.message) || text(r.code) : text(r))).filter(Boolean) });
  }
  const pending = [...byBarcode.values()].some((v) => v.status === 'created');
  const batchDone = ['completed', 'failed'].includes(text(body.status).toLowerCase());
  if (pending && !batchDone) return { done: false, results: [] };
  return {
    done: true,
    results: changes.map((c) => {
      const r = byBarcode.get(c.barcode);
      if (!r) return { key: c.key, ok: false, message: 'İdefix sonuçta bu ürünü listelemedi' };
      const ok = r.status === 'completed';
      return { key: c.key, ok, message: ok ? '' : short(r.reasons.join(', ') || `İdefix durumu: ${r.status}`) };
    }),
  };
}
