/**
 * n11 ve Pazarama.
 * - n11: ürünler SOAP GetProductList ile okunur; fiyat REST "Ürün Fiyat-Stok Güncelleme" ile gönderilir
 *   (developer.n11.com, api.n11.com/ms/product/tasks/price-stock-update), sonuç "Task Detail Sorgulama" ile.
 * - Pazarama: isortagim.pazarama.com/auth/integration dokümanı; /product/updatePrice-v2 ve listing-state batch sorgusu.
 */
import type { Adapter, BatchStatus, ChangeBase, Listing, PriceChange, StockChange, Store } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { arr, isObject, MAX_PAGES, num, pause, price, short, text, tlNumber, xmlBlocks, xmlEscape, xmlValue } from './common.ts';

/** Doküman: n11 tek seferde en fazla 1000 SKU. */
export const N11_PRICE_BATCH = 1000;
/** Doküman: Pazarama bir istekte en fazla 3000 ürün; satıcı başına istekler arası 10 saniye. */
export const PAZARAMA_PRICE_BATCH = 3000;
const PAZARAMA_GAP_MS = 10_500;
/** Doküman: Pazarama "işleniyor" sonucu 4 saate kadar sürebilir. */
export const PAZARAMA_RESULT_TIMEOUT_MS = 5 * 3_600_000;
/** n11'e gönderilen entegratör adı; doküman her gönderimde aynı değeri istiyor. */
const N11_INTEGRATOR = 'Remaks Fiyat Paneli';

/**
 * JSON'da sayıyı iki ondalıkla yazar (1600.50). n11 küsuratın noktadan sonra iki hane olmasını istiyor;
 * JSON.stringify 1600.5 yazacağı için sayı yer tutucuyla metne gömülür.
 */
export function jsonWithMoney(value: unknown): string {
  const marks: string[] = [];
  const text = JSON.stringify(value, (_k, v) => {
    if (v && typeof v === 'object' && '__money' in v) {
      marks.push((v as { __money: number }).__money.toFixed(2));
      return `__MONEY_${marks.length - 1}__`;
    }
    return v;
  });
  return text.replace(/"__MONEY_(\d+)__"/g, (_m, i: string) => marks[Number(i)]!);
}
const money = (kurus: number) => ({ __money: tlNumber(kurus) });

// ---------------- n11 ----------------

export interface N11Config {
  appKey: string;
  appSecret: string;
}

const N11_URL = 'https://api.n11.com/ws/ProductService/';
const N11_PAGE = 100;

/** n11 saleStatus: 1 satış öncesi, 2 satışta, 3 stok yok, 4 satışa kapalı. */
const N11_SALE_STATUS: Record<string, string> = { '1': 'Satış öncesi', '2': 'Satışta', '3': 'Stok yok', '4': 'Satışa kapalı' };

export function parseN11Products(xml: string, store: Store): Listing[] {
  const out: Listing[] = [];
  for (const product of xmlBlocks(xml, 'product')) {
    const productId = xmlValue(product, 'id');
    const productCode = xmlValue(product, 'productSellerCode');
    const title = xmlValue(product, 'title');
    const saleStatus = xmlValue(product, 'saleStatus');
    const stockItems = xmlBlocks(product, 'stockItem');
    const items = stockItems.length ? stockItems : [product];
    for (const item of items) {
      const stockItemId = stockItems.length ? xmlValue(item, 'id') : productId;
      const stockCode = xmlValue(item, 'sellerStockCode') || productCode;
      if (!stockCode) continue;
      // displayPrice indirimli satış fiyatıdır; price/optionPrice indirimsiz fiyat.
      const sale = price(xmlValue(item, 'displayPrice') || xmlValue(product, 'displayPrice'));
      const list = price(xmlValue(item, 'optionPrice') || xmlValue(product, 'price'));
      const quantity = num(xmlValue(item, 'quantity'));
      out.push({
        store,
        key: stockItemId || `${productId}:${stockCode}`,
        stockCode,
        barcode: xmlValue(item, 'gtin'),
        title,
        imageUrl: '',
        productUrl: productId ? `https://urun.n11.com/urun/urun-P${encodeURIComponent(productId)}` : '',
        salePrice: sale,
        listPrice: list && sale && list > sale ? list : null,
        quantity,
        onSale: saleStatus === '2' && (quantity ?? 0) > 0,
        status: N11_SALE_STATUS[saleStatus] ?? 'Bilinmiyor',
        vatRate: null,
        commissionRate: null,
        locked: false,
        lockReason: '',
        ref: { productId, stockItemId, productSellerCode: productCode },
      });
    }
  }
  return out;
}

export function createN11Adapter(store: Store, config: N11Config, http: HttpGet, delayMs = 300): Adapter {
  async function page(n: number, size: number): Promise<string> {
    const auth = `<auth><appKey>${xmlEscape(config.appKey)}</appKey><appSecret>${xmlEscape(config.appSecret)}</appSecret></auth>`;
    const envelope = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:sch="http://www.n11.com/ws/schemas"><soapenv:Header/><soapenv:Body><sch:GetProductListRequest>${auth}<pagingData><currentPage>${n}</currentPage><pageSize>${size}</pageSize></pagingData></sch:GetProductListRequest></soapenv:Body></soapenv:Envelope>`;
    // POST ama yalnızca okuma: ürün listesi ister.
    const xml = (await http(N11_URL, { 'Content-Type': 'text/xml; charset=utf-8', Accept: 'text/xml' }, { body: envelope, text: true })) as string;
    if (xmlValue(xmlBlocks(xml, 'result')[0] ?? '', 'status') !== 'success') {
      throw new PermanentError(`n11 ürün listesi: ${xmlValue(xml, 'errorMessage') || 'istek reddedildi'}`);
    }
    return xml;
  }
  return {
    store,
    isConfigured: () => Boolean(config.appKey && config.appSecret),
    async testConnection() {
      await page(0, 1);
    },
    async fetchListings() {
      const out: Listing[] = [];
      for (let n = 0; n < MAX_PAGES; n++) {
        const xml = await page(n, N11_PAGE);
        out.push(...parseN11Products(xml, store));
        const pageCount = num(xmlValue(xmlBlocks(xml, 'pagingData')[0] ?? '', 'pageCount')) ?? 0;
        if (n + 1 >= pageCount) break;
        await pause(delayMs);
      }
      return out;
    },
    async submitPrices(changes: PriceChange[]) {
      if (changes.length > N11_PRICE_BATCH) throw new Error('n11 tek istekte en fazla 1000 SKU kabul eder');
      // Doküman: liste ve satış fiyatı birlikte gönderilir, liste satıştan düşük olamaz; adet gönderilmez (değişmez).
      const skus = changes.map((c) => ({
        stockCode: c.stockCode,
        listPrice: money(Math.max(c.newList ?? c.newSale, c.newSale)),
        salePrice: money(c.newSale),
        currencyType: 'TL',
      }));
      const body = await http(
        N11_TASK_URL,
        { appKey: config.appKey, appSecret: config.appSecret, 'Content-Type': 'application/json' },
        { body: jsonWithMoney({ payload: { integrator: N11_INTEGRATOR, skus } }), once: true },
      );
      if (!isObject(body)) throw new PermanentError('n11 fiyat isteğine beklenmeyen yanıt verdi');
      if (text(body.status).toUpperCase() === 'REJECT') {
        const error = new PermanentError('n11 fiyat isteğini reddetti');
        error.detail = arr(body.reasons).map(text).join(', ') || 'açıklama yok';
        throw error;
      }
      const batchId = text(body.id);
      if (!batchId) throw new PermanentError('n11 işlem numarası (taskId) döndürmedi');
      return { batchId };
    },
    async checkBatch(batchId, changes) {
      const body = await http(
        N11_TASK_DETAIL_URL,
        { appKey: config.appKey, appSecret: config.appSecret, 'Content-Type': 'application/json' },
        { body: JSON.stringify({ taskId: Number(batchId), pageable: { page: 0, size: N11_PRICE_BATCH } }) },
      );
      return parseN11Task(body, changes);
    },
    async submitStock(changes: StockChange[]) {
      if (changes.length > N11_PRICE_BATCH) throw new Error('n11 tek istekte en fazla 1000 SKU kabul eder');
      // Doküman: istekte olmayan alan güncellenmez; yalnız stok için stockCode + quantity yeterli.
      const skus = changes.map((c) => ({ stockCode: c.stockCode, quantity: c.newQty }));
      const body = await http(
        N11_TASK_URL,
        { appKey: config.appKey, appSecret: config.appSecret, 'Content-Type': 'application/json' },
        { body: JSON.stringify({ payload: { integrator: N11_INTEGRATOR, skus } }), once: true },
      );
      if (!isObject(body)) throw new PermanentError('n11 stok isteğine beklenmeyen yanıt verdi');
      if (text(body.status).toUpperCase() === 'REJECT') {
        const error = new PermanentError('n11 stok isteğini reddetti');
        error.detail = arr(body.reasons).map(text).join(', ') || 'açıklama yok';
        throw error;
      }
      const batchId = text(body.id);
      if (!batchId) throw new PermanentError('n11 işlem numarası (taskId) döndürmedi');
      return { batchId };
    },
    async checkStockBatch(batchId, changes) {
      const body = await http(
        N11_TASK_DETAIL_URL,
        { appKey: config.appKey, appSecret: config.appSecret, 'Content-Type': 'application/json' },
        { body: JSON.stringify({ taskId: Number(batchId), pageable: { page: 0, size: N11_PRICE_BATCH } }) },
      );
      return parseN11Task(body, changes);
    },
  };
}

const N11_TASK_URL = 'https://api.n11.com/ms/product/tasks/price-stock-update';
const N11_TASK_DETAIL_URL = 'https://api.n11.com/ms/product/task-details/page-query';

/** Task durumu: PROCESSED bitti, IN_QUEUE sürüyor, REJECT işlenmedi. SKU durumu SUCCESS / FAIL; itemCode stok kodudur. */
export function parseN11Task(body: unknown, changes: ChangeBase[]): BatchStatus {
  if (!isObject(body)) throw new PermanentError('n11 işlem sonucu beklenen biçimde değil');
  const status = text(body.status).toUpperCase();
  if (status === 'IN_QUEUE' || status === '') return { done: false, results: [] };
  const byCode = new Map<string, { ok: boolean; message: string }>();
  const skus = isObject(body.skus) ? body.skus : {};
  for (const item of arr(skus.content)) {
    if (!isObject(item)) continue;
    const ok = text(item.status).toUpperCase() === 'SUCCESS';
    const reasons = arr(item.reasons).map(text).filter(Boolean);
    byCode.set(text(item.itemCode).toLocaleUpperCase('en'), { ok, message: ok ? '' : short(reasons.join(', ') || 'n11 reddetti') });
  }
  return {
    done: true,
    results: changes.map((c) => {
      const r = byCode.get(c.stockCode.toLocaleUpperCase('en'));
      if (r) return { key: c.key, ...r };
      return { key: c.key, ok: false, message: status === 'REJECT' ? 'n11 işlemi reddetti' : 'n11 sonuçta bu ürünü listelemedi' };
    }),
  };
}

// ---------------- Pazarama ----------------

export interface PazaramaConfig {
  clientId: string;
  clientSecret: string;
}

const PAZARAMA_API = 'https://isortagimapi.pazarama.com';
const PAZARAMA_TOKEN = 'https://isortagimgiris.pazarama.com/connect/token';
const PAZARAMA_PAGE = 100;

export function parsePazaramaProducts(body: unknown, store: Store): Listing[] {
  const out: Listing[] = [];
  for (const p of arr(isObject(body) ? body.data : null)) {
    if (!isObject(p)) continue;
    const code = text(p.code);
    if (!code) continue;
    const sale = price(p.salePrice);
    const list = price(p.listPrice);
    const quantity = num(p.stockCount);
    out.push({
      store,
      key: code,
      stockCode: text(p.stockCode) || code,
      barcode: code,
      title: text(p.displayName) || text(p.name),
      imageUrl: arr(p.images).map((i) => (isObject(i) ? text(i.imageurl) || text(i.imageUrl) || text(i.url) : '')).find(Boolean) ?? '',
      productUrl: `https://www.pazarama.com/urun-p-${encodeURIComponent(code)}`,
      salePrice: sale,
      listPrice: list && sale && list > sale ? list : null,
      quantity,
      onSale: (quantity ?? 0) > 0 && sale !== null,
      status: (quantity ?? 0) > 0 ? 'Satışta' : 'Stok yok',
      vatRate: num(p.vatRate),
      commissionRate: null,
      locked: false,
      lockReason: '',
      ref: { code },
    });
  }
  return out;
}

export function createPazaramaAdapter(store: Store, config: PazaramaConfig, http: HttpGet, delayMs = 300): Adapter {
  let cached: { token: string; expiresAt: number } | null = null;
  async function token(): Promise<string> {
    if (cached && cached.expiresAt > Date.now()) return cached.token;
    const body = await http(
      PAZARAMA_TOKEN,
      {
        Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      { body: 'grant_type=client_credentials&scope=merchantgatewayapi.fullaccess' },
    );
    const data = isObject(body) && isObject(body.data) ? body.data : body;
    const t = isObject(data) ? text(data.accessToken) || text(data.access_token) : '';
    if (!t) throw new PermanentError('Pazarama token yanıtı beklenen biçimde değil');
    cached = { token: t, expiresAt: Date.now() + 50 * 60_000 };
    return t;
  }
  async function page(n: number, size: number): Promise<unknown> {
    const body = await http(`${PAZARAMA_API}/product/products?Approved=true&Size=${size}&Page=${n}`, { Authorization: `Bearer ${await token()}` });
    if (!isObject(body) || !Array.isArray(body.data)) throw new PermanentError('Pazarama ürün listesi beklenen biçimde değil');
    return body;
  }
  return {
    store,
    isConfigured: () => Boolean(config.clientId && config.clientSecret),
    async testConnection() {
      await page(1, 1);
    },
    async fetchListings() {
      const out: Listing[] = [];
      for (let n = 1; n <= MAX_PAGES; n++) {
        const body = (await page(n, PAZARAMA_PAGE)) as Record<string, unknown>;
        out.push(...parsePazaramaProducts(body, store));
        if (body.hasNextPage !== true) break;
        await pause(delayMs);
      }
      return out;
    },
    resultTimeoutMs: PAZARAMA_RESULT_TIMEOUT_MS,
    async submitPrices(changes: PriceChange[]) {
      if (changes.length > PAZARAMA_PRICE_BATCH) throw new Error('Pazarama tek istekte en fazla 3000 ürün kabul eder');
      // Doküman: satıcı başına stok-fiyat istekleri arasında 10 saniye olmalı.
      const wait = lastSubmitAt + PAZARAMA_GAP_MS - Date.now();
      if (wait > 0) await pause(wait);
      lastSubmitAt = Date.now();
      const items = changes.map((c) => ({
        code: String(c.ref.code ?? c.barcode ?? c.key),
        listPrice: money(Math.max(c.newList ?? c.newSale, c.newSale)),
        salePrice: money(c.newSale),
      }));
      const body = await http(
        `${PAZARAMA_API}/product/updatePrice-v2`,
        { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
        { body: jsonWithMoney({ items }), once: true },
      );
      // Pazarama hata durumunda da 200 dönebiliyor; success alanına bakılır.
      if (!isObject(body) || body.success === false) {
        const error = new PermanentError('Pazarama fiyat isteğini reddetti');
        error.detail = isObject(body) ? text(body.userMessage) || text(body.message) || 'açıklama yok' : 'beklenmeyen yanıt';
        throw error;
      }
      const batchId = text(body.data);
      if (!batchId) throw new PermanentError('Pazarama işlem numarası döndürmedi');
      return { batchId };
    },
    async checkBatch(batchId, changes) {
      const body = await http(`${PAZARAMA_API}/listing-state/batch-id/${encodeURIComponent(batchId)}/lake-projections?page=1&pageSize=${PAZARAMA_PRICE_BATCH}`, {
        Authorization: `Bearer ${await token()}`,
      });
      return parsePazaramaBatch(body, changes);
    },
    async submitStock(changes: StockChange[]) {
      if (changes.length > PAZARAMA_PRICE_BATCH) throw new Error('Pazarama tek istekte en fazla 3000 ürün kabul eder');
      // Fiyat ve stok istekleri aynı 10 saniye kuralına tabi.
      const wait = lastSubmitAt + PAZARAMA_GAP_MS - Date.now();
      if (wait > 0) await pause(wait);
      lastSubmitAt = Date.now();
      const items = changes.map((c) => ({ code: String(c.ref.code ?? c.barcode ?? c.key), stockCount: c.newQty }));
      const body = await http(
        `${PAZARAMA_API}/product/updateStock-v2`,
        { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
        { body: JSON.stringify({ items }), once: true },
      );
      if (!isObject(body) || body.success === false) {
        const error = new PermanentError('Pazarama stok isteğini reddetti');
        error.detail = isObject(body) ? text(body.userMessage) || text(body.message) || 'açıklama yok' : 'beklenmeyen yanıt';
        throw error;
      }
      const batchId = text(body.data);
      if (!batchId) throw new PermanentError('Pazarama işlem numarası döndürmedi');
      return { batchId };
    },
    async checkStockBatch(batchId, changes) {
      const body = await http(`${PAZARAMA_API}/listing-state/batch-id/${encodeURIComponent(batchId)}/lake-projections?page=1&pageSize=${PAZARAMA_PRICE_BATCH}`, {
        Authorization: `Bearer ${await token()}`,
      });
      return parsePazaramaBatch(body, changes, 'stock');
    },
  };
}

let lastSubmitAt = 0;

/** Doküman: price.status 0 başarılı, 1 tamamlanamadı, 2 hata, 3 işleniyor, 5 onaya gönderildi (%70 üstü indirim). */
export function parsePazaramaBatch(body: unknown, changes: ChangeBase[], field: 'price' | 'stock' = 'price'): BatchStatus {
  const outer = isObject(body) && isObject(body.data) ? body.data : null;
  if (!outer) throw new PermanentError('Pazarama işlem sonucu beklenen biçimde değil');
  const byCode = new Map<string, { status: number | null; detail: string }>();
  for (const row of arr(outer.data)) {
    if (!isObject(row)) continue;
    const p = isObject(row[field]) ? (row[field] as Record<string, unknown>) : {};
    byCode.set(text(row.code), { status: num(p.status), detail: text(p.operationDetail) || text(row.operationStatusText) });
  }
  const codeOf = (c: ChangeBase) => String(c.ref.code ?? c.barcode ?? c.key);
  if (changes.some((c) => !byCode.has(codeOf(c)) || byCode.get(codeOf(c))!.status === 3)) return { done: false, results: [] };
  return {
    done: true,
    results: changes.map((c) => {
      const r = byCode.get(codeOf(c))!;
      if (r.status === 0) return { key: c.key, ok: true, message: '' };
      if (r.status === 5) return { key: c.key, ok: true, message: 'Pazarama fiyat onayına gönderdi (%70 üstü indirim); onaydan sonra satışa açılır' };
      return { key: c.key, ok: false, message: short(r.detail || 'Pazarama işlemedi') };
    }),
  };
}
