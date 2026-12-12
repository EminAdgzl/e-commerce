/**
 * Pazaryeri başına ürün oluşturma servisleri: kategori ağacı, kategori özellikleri, marka, gönderim ve sonuç.
 * Adresler ve alanlar resmî dokümanlardan (2026-12-04), yanıt biçimleri canlı salt okuma ile doğrulandı:
 * - Trendyol: product-categories, product-categories/{id}/attributes, brands/by-name, v2/products, batch-requests.
 * - Hepsiburada (mpop): get-all-categories (sayfalı), attributes?version=2 (baseAttributes/attributes/variantAttributes),
 *   attribute/{id}/values?version=5 (yalnız metin), products/import (çok parçalı .json dosya), products/status/{trackingId}.
 * - n11: cdn/categories, cdn/category/{id}/attribute, ms/product/tasks/product-create, task-details/page-query.
 * - İdefix: pim/product-category, pim/category-attribute/{id}, pim/brand/search-by-name, pim/pool/{vendor}/create, batch-result.
 * - Pazarama: category/getCategoryTree, category/getCategoryWithAttributes, brand/getBrands, product/create, getProductBatchResult.
 * - PttAVM: categories/category-tree?parentId=0 (iç içe), products/upsert, products/tracking-result/{id}. Kategori özelliği yok.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { StoredCredentials } from '../credentials.ts';
import { marketplaceOf, type ChangeBase, type Store } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { arr, isObject, multipartFile, num, short, text, tlNumber } from '../adapters/common.ts';
import { jsonWithMoney, parseN11Task } from '../adapters/n11-pazarama.ts';
import { parsePttavmTracking } from '../adapters/pttavm.ts';
import { hbSku, norm, type Draft, type SourceProduct, type TargetAttribute, type TargetCategory } from './model.ts';

export interface SubmitItem {
  draft: Draft;
  brandId: string;
  attributes: TargetAttribute[];
}

export interface UploadResult {
  barcode: string;
  ok: boolean;
  message: string;
}

export interface UploadStatus {
  done: boolean;
  results: UploadResult[];
}

export interface ListingTarget {
  store: Store;
  configured(): boolean;
  categories(): Promise<TargetCategory[]>;
  attributes(categoryId: string): Promise<TargetAttribute[]>;
  /** Marka numarası (Trendyol, İdefix, Pazarama). Bulunamazsa null. */
  findBrand?(name: string): Promise<{ id: string; name: string } | null>;
  submit(items: SubmitItem[]): Promise<{ batchId: string }>;
  check(batchId: string, drafts: Draft[]): Promise<UploadStatus>;
}

const money = (kurus: number) => ({ __money: tlNumber(kurus) });

/** Pazarama grup kodu en fazla 10 karakter: sığarsa ana ürün kodu, sığmazsa ondan türetilen sabit kod. */
export function shortGroupCode(productMainId: string): string {
  const clean = productMainId.replace(/\s+/g, '');
  if (clean.length > 0 && clean.length <= 10) return clean;
  return createHash('sha1').update(productMainId).digest('hex').slice(0, 10).toUpperCase();
}


/** Ağaçtaki yaprak kategorileri yol adıyla düzleştirir. */
export function flattenTree(nodes: unknown, childKey: string, nameKey = 'name', parents: string[] = [], out: TargetCategory[] = []): TargetCategory[] {
  for (const n of arr(nodes)) {
    if (!isObject(n)) continue;
    const name = text(n[nameKey]);
    const id = text(n.id);
    const path = [...parents, name];
    const children = arr(n[childKey]);
    if (children.length) flattenTree(children, childKey, nameKey, path, out);
    else if (id) out.push({ id, name, path: path.join(' / ') });
  }
  return out;
}

/** Ad listesinde birebir (sadeleştirilmiş) eşleşen markayı seçer; benzer ada bağlanmaz. */
function pickBrand(list: unknown[], nameKey: string, wanted: string): { id: string; name: string } | null {
  const w = norm(wanted);
  for (const b of list) {
    if (isObject(b) && norm(text(b[nameKey])) === w && text(b.id)) return { id: text(b.id), name: text(b[nameKey]) };
  }
  return null;
}

const attrValuesFor = (item: SubmitItem) =>
  Object.entries(item.draft.attributes).filter(([id, v]) => item.attributes.some((a) => a.id === id) && (v.valueId || v.text.trim()));

const toChanges = (drafts: Draft[], key: (d: Draft) => string = (d) => d.barcode): ChangeBase[] =>
  drafts.map((d) => ({ key: d.barcode, ref: {}, stockCode: d.stockCode, barcode: key(d) }));

// ---------------- Trendyol (kaynak ve hedef) ----------------

export interface TrendyolCreds {
  sellerId: string;
  apiKey: string;
  apiSecret: string;
  environment: 'live' | 'test';
}

const trendyolBase = (c: TrendyolCreds) => (c.environment === 'test' ? 'https://stageapigw.trendyol.com/integration' : 'https://apigw.trendyol.com/integration');
const trendyolHeaders = (c: TrendyolCreds) => ({
  Authorization: `Basic ${Buffer.from(`${c.apiKey}:${c.apiSecret}`).toString('base64')}`,
  'User-Agent': `${c.sellerId} - SelfIntegration`,
});

/** Onaylı ürün yanıtından barkodu verilen varyantı kaynak ürüne çevirir. Kategori yolu sonradan doldurulur. */
export function parseTrendyolSource(body: unknown, barcode: string, store: Store): SourceProduct | null {
  for (const content of arr(isObject(body) ? body.content : null)) {
    if (!isObject(content)) continue;
    const variant = arr(content.variants).find((v) => isObject(v) && text(v.barcode) === barcode);
    if (!isObject(variant)) continue;
    const brand = isObject(content.brand) ? content.brand : {};
    const category = isObject(content.category) ? content.category : {};
    const price = isObject(variant.price) ? variant.price : {};
    const stock = isObject(variant.stock) ? variant.stock : {};
    const delivery = isObject(variant.deliveryOptions) ? variant.deliveryOptions : {};
    const attrs = [...arr(content.attributes), ...arr(variant.attributes)].filter(isObject).map((a) => ({
      id: text(a.attributeId),
      name: text(a.attributeName),
      valueId: text(a.attributeValueId),
      value: text(a.attributeValue),
    }));
    const sale = num(price.salePrice);
    const list = num(price.listPrice);
    return {
      store,
      barcode,
      stockCode: text(variant.stockCode) || barcode,
      productMainId: text(content.productMainId),
      title: text(content.title),
      description: typeof content.description === 'string' ? content.description : '',
      images: arr(content.images).filter(isObject).map((i) => text(i.url)).filter(Boolean),
      brand: text(brand.name),
      categoryId: text(category.id),
      categoryName: text(category.name),
      categoryPath: text(category.name),
      attributes: attrs.filter((a) => a.id && (a.valueId || a.value)),
      vatRate: num(variant.vatRate) ?? 20,
      desi: num(variant.dimensionalWeight) ?? 0,
      salePrice: sale && sale > 0 ? Math.round(sale * 100) : null,
      listPrice: list && list > 0 ? Math.round(list * 100) : null,
      quantity: num(stock.quantity),
      deliveryDays: num(delivery.deliveryDuration),
    };
  }
  return null;
}

export async function fetchTrendyolSource(c: TrendyolCreds, http: HttpGet, store: Store, barcode: string): Promise<SourceProduct | null> {
  const url = `${trendyolBase(c)}/product/sellers/${encodeURIComponent(c.sellerId)}/products/approved?barcode=${encodeURIComponent(barcode)}&page=0&size=10`;
  return parseTrendyolSource(await http(url, trendyolHeaders(c)), barcode, store);
}

export function parseTrendyolAttributes(body: unknown): TargetAttribute[] {
  return arr(isObject(body) ? body.categoryAttributes : null)
    .filter(isObject)
    .map((a) => {
      const attr = isObject(a.attribute) ? a.attribute : {};
      return {
        id: text(attr.id),
        name: text(attr.name),
        required: a.required === true,
        allowCustom: a.allowCustom === true,
        varianter: a.varianter === true,
        values: arr(a.attributeValues).filter(isObject).map((v) => ({ id: text(v.id), name: text(v.name) })),
      };
    })
    .filter((a) => a.id);
}

/** Ürün oluşturma sonucu: kalemde istek "requestItem.product" altında ya da doğrudan "requestItem"da. */
export function parseTrendyolCreate(body: unknown, drafts: Draft[]): UploadStatus {
  if (!isObject(body)) throw new PermanentError('Trendyol işlem sonucu beklenen biçimde değil');
  const items = arr(body.items).filter(isObject);
  const byBarcode = new Map<string, UploadResult>();
  for (const item of items) {
    const req = isObject(item.requestItem) ? item.requestItem : {};
    const product = isObject(req.product) ? req.product : req;
    const barcode = text(product.barcode) || text(item.barcode);
    const ok = text(item.status).toUpperCase() === 'SUCCESS';
    const reasons = arr(item.failureReasons).map((r) => (isObject(r) ? text(r.message) || text(r.key) : text(r))).filter(Boolean);
    byBarcode.set(barcode, { barcode, ok, message: ok ? '' : short(reasons.join('; ') || 'Trendyol reddetti', 600) });
  }
  const status = text(body.status).toUpperCase();
  const done = status === 'COMPLETED' || (status === '' && drafts.every((d) => byBarcode.has(d.barcode)));
  if (!done) return { done: false, results: [] };
  return { done: true, results: drafts.map((d) => byBarcode.get(d.barcode) ?? { barcode: d.barcode, ok: false, message: 'Trendyol sonuçta bu ürünü listelemedi' }) };
}

function createTrendyolTarget(store: Store, c: TrendyolCreds, http: HttpGet): ListingTarget {
  const base = trendyolBase(c);
  const h = () => trendyolHeaders(c);
  return {
    store,
    configured: () => Boolean(c.sellerId && c.apiKey && c.apiSecret),
    async categories() {
      const body = await http(`${base}/product/product-categories`, h());
      const list = flattenTree(isObject(body) ? body.categories : null, 'subCategories');
      if (!list.length) throw new PermanentError('Trendyol kategori listesi boş geldi');
      return list;
    },
    async attributes(categoryId) {
      return parseTrendyolAttributes(await http(`${base}/product/product-categories/${encodeURIComponent(categoryId)}/attributes`, h()));
    },
    async findBrand(name) {
      const body = await http(`${base}/product/brands/by-name?name=${encodeURIComponent(name)}`, h());
      return pickBrand(Array.isArray(body) ? body : arr(isObject(body) ? body.brands : null), 'name', name);
    },
    async submit(items) {
      const payload = items.map((item) => {
        const d = item.draft;
        return {
        barcode: d.barcode,
        title: d.title.trim(),
        productMainId: d.productMainId,
        brandId: Number(item.brandId),
        categoryId: Number(d.categoryId),
        quantity: d.quantity,
        stockCode: d.stockCode,
        dimensionalWeight: d.desi,
        description: d.description,
        listPrice: tlNumber(d.listPrice),
        salePrice: tlNumber(d.salePrice),
        vatRate: d.vatRate,
        images: d.images.map((url) => ({ url })),
        attributes: attrValuesFor(item).map(([id, v]) =>
          v.valueId ? { attributeId: Number(id), attributeValueId: Number(v.valueId) } : { attributeId: Number(id), customAttributeValue: v.text.trim() },
        ),
        };
      });
      const body = await http(
        `${base}/product/sellers/${encodeURIComponent(c.sellerId)}/v2/products`,
        { ...h(), 'Content-Type': 'application/json' },
        { body: JSON.stringify({ items: payload }), once: true },
      );
      const batchId = isObject(body) ? text(body.batchRequestId) : '';
      if (!batchId) throw new PermanentError('Trendyol işlem numarası (batchRequestId) döndürmedi');
      return { batchId };
    },
    async check(batchId, drafts) {
      return parseTrendyolCreate(await http(`${base}/product/sellers/${encodeURIComponent(c.sellerId)}/products/batch-requests/${encodeURIComponent(batchId)}`, h()), drafts);
    },
  };
}

// ---------------- Hepsiburada ----------------

interface HbCreds {
  merchantId: string;
  username: string;
  password: string;
  userAgent: string;
  environment: 'live' | 'test';
}

/** HB özellik grupları: temel alanlar (ad, barkod, görsel...) taslağın kendi alanlarıdır; burada yalnız kategori özellikleri. */
export function parseHbAttributeGroups(body: unknown): Array<{ id: string; name: string; required: boolean; enum: boolean; varianter: boolean }> {
  const data = isObject(body) && isObject(body.data) ? body.data : {};
  const out: Array<{ id: string; name: string; required: boolean; enum: boolean; varianter: boolean }> = [];
  for (const [group, varianter] of [['attributes', false], ['variantAttributes', true]] as const) {
    for (const a of arr(data[group])) {
      if (!isObject(a)) continue;
      const type = text(a.type).toLowerCase();
      if (type === 'media' || type === 'video') continue;
      out.push({ id: text(a.id), name: text(a.name), required: a.mandatory === true, enum: type === 'enum', varianter });
    }
  }
  return out.filter((a) => a.id);
}

const HB_VALUES_PAGE = 1000;

/** HB ürün durumu: hata sözcükleri ret, bekleme sözcükleri süren iş, gerisi kabul. */
export function parseHbStatus(body: unknown, drafts: Draft[]): UploadStatus {
  const list = arr(isObject(body) ? body.data : null).filter(isObject);
  if (!list.length) return { done: false, results: [] };
  const bySku = new Map<string, UploadResult & { pending: boolean }>();
  for (const p of list) {
    const status = text(p.productStatus) || text(p.status);
    const up = status.toLocaleUpperCase('en');
    const reasons = arr(p.taskDetails).map((t) => (isObject(t) ? text(t.reason) || text(t.message) : text(t))).filter(Boolean);
    const failed = /FAIL|ERROR|REJECT|INVALID|HATA|RED/.test(up);
    const pending = !failed && /PENDING|WAIT|PROCESS|PROGRESS|QUEUE|BEKLE/.test(up) && !reasons.length;
    bySku.set(hbSku(text(p.merchantSku)), {
      barcode: '',
      ok: !failed && !(reasons.length && !/MATCH|CREATED|SUCCESS|ONAY|SATIS/.test(up)),
      pending,
      message: short([status && `Hepsiburada durumu: ${status}`, ...reasons].filter(Boolean).join(' · '), 600),
    });
  }
  const results: UploadResult[] = [];
  for (const d of drafts) {
    const r = bySku.get(hbSku(d.stockCode));
    if (!r || r.pending) return { done: false, results: [] };
    results.push({ barcode: d.barcode, ok: r.ok, message: r.message });
  }
  return { done: true, results };
}

function createHepsiburadaTarget(store: Store, c: HbCreds, http: HttpGet): ListingTarget {
  const base = c.environment === 'test' ? 'https://mpop-sit.hepsiburada.com/product/api' : 'https://mpop.hepsiburada.com/product/api';
  const h = () => ({ Authorization: `Basic ${Buffer.from(`${c.username}:${c.password}`).toString('base64')}`, 'User-Agent': c.userAgent });
  return {
    store,
    configured: () => Boolean(c.merchantId && c.username && c.password),
    async categories() {
      const out: TargetCategory[] = [];
      for (let page = 0; page < 20; page++) {
        const body = await http(`${base}/categories/get-all-categories?leaf=true&status=ACTIVE&available=true&page=${page}&size=2000&version=1`, h());
        for (const cat of arr(isObject(body) ? body.data : null)) {
          if (!isObject(cat) || cat.leaf === false) continue;
          const paths = arr(cat.paths).map(text).filter(Boolean);
          out.push({ id: text(cat.categoryId), name: text(cat.name), path: (paths.length ? paths : [text(cat.name)]).join(' / ') });
        }
        if (!isObject(body) || body.last === true || page + 1 >= (num(body.totalPages) ?? 0)) break;
      }
      if (!out.length) throw new PermanentError('Hepsiburada kategori listesi boş geldi');
      return out;
    },
    async attributes(categoryId) {
      const defs = parseHbAttributeGroups(await http(`${base}/categories/${encodeURIComponent(categoryId)}/attributes?version=2`, h()));
      const out: TargetAttribute[] = [];
      for (const d of defs) {
        let values: Array<{ id: string; name: string }> = [];
        if (d.enum) {
          const body = await http(`${base}/categories/${encodeURIComponent(categoryId)}/attribute/${encodeURIComponent(d.id)}/values?version=5&page=0&size=${HB_VALUES_PAGE}`, h());
          values = arr(isObject(body) ? body.data : null)
            .filter(isObject)
            .map((v) => text(v.value))
            .filter(Boolean)
            .map((v) => ({ id: v, name: v }));
        }
        // HB değeri metin olarak alır; liste 1000'den uzunsa (yazar, yayınevi gibi) yazarak girilebilir.
        out.push({ id: d.id, name: d.name, required: d.required, varianter: d.varianter, values, allowCustom: !d.enum || values.length >= HB_VALUES_PAGE });
      }
      return out;
    },
    async submit(items) {
      const products = items.map((item) => {
        const d = item.draft;
        const attributes: Record<string, string | number> = {
          merchantSku: hbSku(d.stockCode),
          VaryantGroupID: d.productMainId,
          Barcode: d.barcode,
          UrunAdi: d.title.trim(),
          UrunAciklamasi: d.description,
          Marka: d.brand,
          GarantiSuresi: Number(d.extras.garanti ?? 0),
          kg: String(d.desi),
          tax_vat_rate: String(d.vatRate),
          price: (d.salePrice / 100).toFixed(2).replace('.', ','),
          stock: String(d.quantity),
        };
        d.images.forEach((url, i) => (attributes[`Image${i + 1}`] = url));
        for (const [id, v] of attrValuesFor(item)) attributes[id] = v.valueId || v.text.trim();
        return { categoryId: Number(d.categoryId), merchant: c.merchantId, attributes };
      });
      const file = multipartFile('file', 'urunler.json', 'application/json', JSON.stringify(products));
      const body = await http(`${base}/products/import?version=1`, { ...h(), 'Content-Type': file.contentType }, { body: file.body, once: true });
      const data = isObject(body) && isObject(body.data) ? body.data : body;
      const trackingId = isObject(data) ? text(data.trackingId) : '';
      if (!trackingId) throw new PermanentError('Hepsiburada takip numarası (trackingId) döndürmedi');
      return { batchId: trackingId };
    },
    async check(batchId, drafts) {
      return parseHbStatus(await http(`${base}/products/status/${encodeURIComponent(batchId)}?version=1&page=0&size=1000`, h()), drafts);
    },
  };
}

// ---------------- n11 ----------------

export function parseN11Attributes(body: unknown): TargetAttribute[] {
  return arr(isObject(body) ? body.categoryAttributes : null)
    .filter(isObject)
    .map((a) => ({
      id: text(a.attributeId),
      name: text(a.attributeName),
      required: a.isMandatory === true,
      allowCustom: a.isCustomValue === true,
      varianter: a.isVariant === true,
      values: arr(a.attributeValues).filter(isObject).map((v) => ({ id: text(v.id), name: text(v.value) })),
    }))
    .filter((a) => a.id);
}

function createN11Target(store: Store, c: { appKey: string; appSecret: string }, http: HttpGet): ListingTarget {
  const h = () => ({ appKey: c.appKey, appSecret: c.appSecret });
  return {
    store,
    configured: () => Boolean(c.appKey && c.appSecret),
    async categories() {
      const body = await http('https://api.n11.com/cdn/categories', h());
      const list = flattenTree(isObject(body) ? body.categories : null, 'subCategories');
      if (!list.length) throw new PermanentError('n11 kategori listesi boş geldi');
      return list;
    },
    async attributes(categoryId) {
      return parseN11Attributes(await http(`https://api.n11.com/cdn/category/${encodeURIComponent(categoryId)}/attribute`, h()));
    },
    async submit(items) {
      const skus = items.map((item) => {
        const d = item.draft;
        return {
          title: d.title.trim(),
          description: d.description,
          categoryId: Number(d.categoryId),
          currencyType: 'TL',
          productMainId: d.productMainId,
          preparingDay: Number(d.extras.hazirlik ?? 3),
          shipmentTemplate: (d.extras.kargoSablonu ?? '').trim(),
          stockCode: d.stockCode,
          barcode: d.barcode,
          quantity: d.quantity,
          images: d.images.map((url, i) => ({ url, order: i + 1 })),
          attributes: attrValuesFor(item).map(([id, v]) => ({ id: Number(id), valueId: v.valueId ? Number(v.valueId) : null, customValue: v.valueId ? null : v.text.trim() })),
          salePrice: money(d.salePrice),
          listPrice: money(d.listPrice),
          vatRate: d.vatRate,
        };
      });
      const body = await http(
        'https://api.n11.com/ms/product/tasks/product-create',
        { ...h(), 'Content-Type': 'application/json' },
        { body: jsonWithMoney({ payload: { integrator: 'Remaks Fiyat Paneli', skus } }), once: true },
      );
      if (!isObject(body)) throw new PermanentError('n11 ürün isteğine beklenmeyen yanıt verdi');
      if (text(body.status).toUpperCase() === 'REJECT') {
        const error = new PermanentError('n11 ürün isteğini reddetti');
        error.detail = arr(body.reasons).map(text).join(', ') || 'açıklama yok';
        throw error;
      }
      const batchId = text(body.id);
      if (!batchId) throw new PermanentError('n11 işlem numarası (taskId) döndürmedi');
      return { batchId };
    },
    async check(batchId, drafts) {
      const body = await http(
        'https://api.n11.com/ms/product/task-details/page-query',
        { ...h(), 'Content-Type': 'application/json' },
        { body: JSON.stringify({ taskId: Number(batchId), pageable: { page: 0, size: 1000 } }) },
      );
      const s = parseN11Task(body, toChanges(drafts));
      return { done: s.done, results: s.results.map((r) => ({ barcode: r.key, ok: r.ok, message: r.message })) };
    },
  };
}

// ---------------- İdefix ----------------

const IDEFIX = 'https://merchantapi.idefix.com';
/** Ürün durumları: ret sayılanlar. Diğerleri (eşleşme/onay bekliyor, satışa hazır) kabul. */
const IDEFIX_FAILED = ['vendor_declined', 'missing_info', 'platform_declined'];

export function parseIdefixAttributes(body: unknown): TargetAttribute[] {
  return arr(isObject(body) ? body.categoryAttributes : null)
    .filter(isObject)
    .map((a) => ({
      id: text(a.attributeId),
      name: text(a.attributeTitle),
      required: a.required === true,
      allowCustom: a.allowCustom === true,
      varianter: a.isVariant === true,
      values: arr(a.attributeValues).filter(isObject).map((v) => ({ id: text(v.id), name: text(v.name) })),
    }))
    .filter((a) => a.id);
}

export function parseIdefixCreate(body: unknown, drafts: Draft[]): UploadStatus {
  if (!isObject(body)) throw new PermanentError('İdefix işlem sonucu beklenen biçimde değil');
  const status = text(body.status).toLowerCase();
  if (!['completed', 'failed', 'cancelled'].includes(status)) return { done: false, results: [] };
  const byBarcode = new Map<string, UploadResult>();
  for (const p of arr(body.products)) {
    if (!isObject(p)) continue;
    const ps = text(p.status).toLowerCase();
    const reasons = arr(p.failureReasons).map((r) => (isObject(r) ? text(r.message) || text(r.key) : text(r))).filter(Boolean);
    const ok = !IDEFIX_FAILED.includes(ps) && !reasons.length;
    byBarcode.set(text(p.barcode), { barcode: text(p.barcode), ok, message: short([ps && `İdefix durumu: ${ps}`, ...reasons].filter(Boolean).join(' · '), 600) });
  }
  return {
    done: true,
    results: drafts.map(
      (d) => byBarcode.get(d.barcode) ?? { barcode: d.barcode, ok: false, message: status === 'completed' ? 'İdefix sonuçta bu ürünü listelemedi' : `İdefix işlemi: ${status}` },
    ),
  };
}

function createIdefixTarget(store: Store, c: { vendorId: string; apiKey: string; apiSecret: string }, http: HttpGet): ListingTarget {
  const h = () => ({ 'X-API-KEY': Buffer.from(`${c.apiKey}:${c.apiSecret}`).toString('base64') });
  const vendor = () => encodeURIComponent(c.vendorId);
  return {
    store,
    configured: () => Boolean(c.vendorId && c.apiKey && c.apiSecret),
    async categories() {
      const body = await http(`${IDEFIX}/pim/product-category`, h());
      const list = flattenTree(Array.isArray(body) ? body : isObject(body) ? body.data : null, 'subs');
      if (!list.length) throw new PermanentError('İdefix kategori listesi boş geldi');
      return list;
    },
    async attributes(categoryId) {
      return parseIdefixAttributes(await http(`${IDEFIX}/pim/category-attribute/${encodeURIComponent(categoryId)}`, h()));
    },
    async findBrand(name) {
      const body = await http(`${IDEFIX}/pim/brand/search-by-name?title=${encodeURIComponent(name)}`, h());
      return pickBrand(Array.isArray(body) ? body : isObject(body) ? [body] : [], 'title', name);
    },
    async submit(items) {
      const products = items.map((item) => {
        const d = item.draft;
        return {
          barcode: d.barcode,
          title: d.title.trim(),
          productMainId: d.productMainId,
          brandId: Number(item.brandId),
          categoryId: Number(d.categoryId),
          inventoryQuantity: d.quantity,
          vendorStockCode: d.stockCode,
          desi: d.desi,
          weight: d.desi,
          description: d.description,
          price: tlNumber(d.salePrice),
          comparePrice: tlNumber(d.listPrice),
          vatRate: d.vatRate,
          deliveryDuration: Number(d.extras.teslimat ?? 3),
          images: d.images.map((url) => ({ url })),
          attributes: attrValuesFor(item).map(([id, v]) =>
            v.valueId ? { attributeId: Number(id), attributeValueId: Number(v.valueId) } : { attributeId: Number(id), customAttributeValue: v.text.trim() },
          ),
        };
      });
      const body = await http(`${IDEFIX}/pim/pool/${vendor()}/create`, { ...h(), 'Content-Type': 'application/json' }, { body: JSON.stringify({ products }), once: true });
      const batchId = isObject(body) ? text(body.batchRequestId) || text(body.id) : '';
      if (!batchId) throw new PermanentError('İdefix işlem numarası döndürmedi');
      return { batchId };
    },
    async check(batchId, drafts) {
      return parseIdefixCreate(await http(`${IDEFIX}/pim/pool/${vendor()}/batch-result/${encodeURIComponent(batchId)}`, h()), drafts);
    },
  };
}

// ---------------- Pazarama ----------------

const PAZARAMA = 'https://isortagimapi.pazarama.com';

export function parsePazaramaCategories(body: unknown): TargetCategory[] {
  return arr(isObject(body) ? body.data : null)
    .filter((c): c is Record<string, unknown> => isObject(c) && c.leaf === true)
    .map((c) => {
      const name = text(c.displayName) || text(c.name);
      return { id: text(c.id), name, path: [...arr(c.parentCategories).map((p) => text(p).trim()), name].filter(Boolean).join(' / ') };
    })
    .filter((c) => c.id);
}

export function parsePazaramaAttributes(body: unknown): TargetAttribute[] {
  const data = isObject(body) && isObject(body.data) ? body.data : {};
  return arr(data.attributes)
    .filter(isObject)
    .map((a) => ({
      id: text(a.id),
      name: text(a.displayName) || text(a.name),
      required: a.isRequired === true,
      allowCustom: false,
      varianter: a.isVariantable === true,
      values: arr(a.attributeValues).filter(isObject).map((v) => ({ id: text(v.id), name: text(v.value) })),
    }))
    .filter((a) => a.id);
}

/** Toplu sonuç: data.status 1 sürüyor, 2 bitti, 3 hata; başarısız ürünler failedProducts'ta (productCode = barkod). */
export function parsePazaramaCreate(body: unknown, drafts: Draft[]): UploadStatus {
  const data = isObject(body) && isObject(body.data) ? body.data : null;
  if (!data) throw new PermanentError('Pazarama işlem sonucu beklenen biçimde değil');
  const status = num(data.status);
  if (status !== 2 && status !== 3) return { done: false, results: [] };
  const failed = new Map<string, string>();
  for (const f of arr(data.failedProducts)) if (isObject(f)) failed.set(text(f.productCode), text(f.errorReason) || 'Pazarama reddetti');
  return {
    done: true,
    results: drafts.map((d) => {
      const reason = failed.get(d.barcode);
      if (reason !== undefined) return { barcode: d.barcode, ok: false, message: short(reason, 600) };
      if (status === 3 && (num(data.successfulCount) ?? 0) === 0) return { barcode: d.barcode, ok: false, message: 'Pazarama işlemi hata ile bitti' };
      return { barcode: d.barcode, ok: true, message: '' };
    }),
  };
}

function createPazaramaTarget(store: Store, c: { clientId: string; clientSecret: string }, http: HttpGet): ListingTarget {
  let cached: { token: string; expiresAt: number } | null = null;
  async function h(): Promise<Record<string, string>> {
    if (!cached || cached.expiresAt < Date.now()) {
      const body = await http(
        'https://isortagimgiris.pazarama.com/connect/token',
        { Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        { body: 'grant_type=client_credentials&scope=merchantgatewayapi.fullaccess' },
      );
      const data = isObject(body) && isObject(body.data) ? body.data : body;
      const t = isObject(data) ? text(data.accessToken) || text(data.access_token) : '';
      if (!t) throw new PermanentError('Pazarama token yanıtı beklenen biçimde değil');
      cached = { token: t, expiresAt: Date.now() + 50 * 60_000 };
    }
    return { Authorization: `Bearer ${cached.token}` };
  }
  return {
    store,
    configured: () => Boolean(c.clientId && c.clientSecret),
    async categories() {
      const list = parsePazaramaCategories(await http(`${PAZARAMA}/category/getCategoryTree`, await h()));
      if (!list.length) throw new PermanentError('Pazarama kategori listesi boş geldi');
      return list;
    },
    async attributes(categoryId) {
      return parsePazaramaAttributes(await http(`${PAZARAMA}/category/getCategoryWithAttributes?Id=${encodeURIComponent(categoryId)}`, await h()));
    },
    async findBrand(name) {
      const body = await http(`${PAZARAMA}/brand/getBrands?Page=1&Size=100&name=${encodeURIComponent(name)}`, await h());
      return pickBrand(arr(isObject(body) ? body.data : null), 'name', name);
    },
    async submit(items) {
      const products = items.map((item) => {
        const d = item.draft;
        return {
          name: d.title.trim(),
          displayName: d.title.trim(),
          description: d.description,
          brandId: item.brandId,
          desi: Math.max(1, Math.round(d.desi)),
          code: d.barcode,
          groupCode: shortGroupCode(d.productMainId),
          stockCount: d.quantity,
          stockCode: d.stockCode,
          vatRate: d.vatRate,
          listPrice: tlNumber(d.listPrice),
          salePrice: tlNumber(d.salePrice),
          currencyType: 'TRY',
          categoryId: d.categoryId,
          images: d.images.map((url) => ({ imageurl: url })),
          attributes: attrValuesFor(item)
            .filter(([, v]) => v.valueId)
            .map(([id, v]) => ({ attributeId: id, attributeValueId: v.valueId })),
          deliveries: [],
        };
      });
      const body = await http(`${PAZARAMA}/product/create`, { ...(await h()), 'Content-Type': 'application/json' }, { body: JSON.stringify({ products }), once: true });
      const data = isObject(body) && isObject(body.data) ? body.data : body;
      const batchId = isObject(data) ? text(data.batchRequestId) : '';
      if (!batchId) {
        const error = new PermanentError('Pazarama işlem numarası döndürmedi');
        if (isObject(body)) error.detail = text(body.userMessage) || text(body.message);
        throw error;
      }
      return { batchId };
    },
    async check(batchId, drafts) {
      return parsePazaramaCreate(await http(`${PAZARAMA}/product/getProductBatchResult?BatchRequestId=${encodeURIComponent(batchId)}`, await h()), drafts);
    },
  };
}

// ---------------- PttAVM ----------------

const PTT = 'https://integration-api.pttavm.com/api/v1';

function createPttavmTarget(store: Store, c: { apiKey: string; accessToken: string }, http: HttpGet): ListingTarget {
  const h = () => ({ 'Api-Key': c.apiKey, 'access-token': c.accessToken, 'X-Correlation-Id': randomUUID() });
  return {
    store,
    configured: () => Boolean(c.apiKey && c.accessToken),
    async categories() {
      // Canlıda parentId verilmezse 400 dönüyor; 0 bütün ağacı iç içe veriyor (2026-12-04).
      const body = await http(`${PTT}/categories/category-tree?parentId=0`, h());
      const list = flattenTree(isObject(body) ? body.category_tree : null, 'children');
      if (!list.length) throw new PermanentError('PttAVM kategori listesi boş geldi');
      return list;
    },
    async attributes() {
      return [];
    },
    async submit(items) {
      const payload = items.map(({ draft: d }) => ({
        categoryId: Number(d.categoryId),
        // PttAVM'de "barcode" satıcının ürün kodudur (fiyat/stok gönderiminde de bu kullanılıyor); gerçek barkod "ean".
        barcode: d.stockCode,
        ean: d.barcode,
        name: d.title.trim(),
        priceWithVat: tlNumber(d.salePrice),
        vatRate: d.vatRate,
        quantity: Math.min(d.quantity, 9999),
        shortDescription: d.title.trim(),
        longDescription: d.description,
        desi: d.desi,
        images: d.images.map((url) => ({ url })),
        brand: d.brand,
        productCode: d.productMainId,
        estimatedCourierDelivery: Number(d.extras.kargoSuresi ?? 3),
        warrantyDuration: Number(d.extras.garanti ?? 24),
        active: true,
      }));
      const body = await http(`${PTT}/products/upsert`, { ...h(), 'Content-Type': 'application/json' }, { body: JSON.stringify({ items: payload }), once: true });
      const trackingId = isObject(body) ? text(body.trackingId) || text(body.tracking_id) : '';
      if (!trackingId) throw new PermanentError('PttAVM takip numarası döndürmedi');
      return { batchId: trackingId };
    },
    async check(batchId, drafts) {
      const s = parsePttavmTracking(await http(`${PTT}/products/tracking-result/${encodeURIComponent(batchId)}`, h()), toChanges(drafts, (d) => d.stockCode));
      return { done: s.done, results: s.results.map((r) => ({ barcode: r.key, ok: r.ok, message: r.message })) };
    },
  };
}

// ---------------- Demo ----------------

const DEMO_CATEGORIES: TargetCategory[] = [
  ['Komodin', 'Mobilya / Yatak Odası / Komodin'],
  ['Şifonyer', 'Mobilya / Yatak Odası / Şifonyer'],
  ['Gardırop', 'Mobilya / Yatak Odası / Gardırop'],
  ['Kitaplık', 'Mobilya / Çalışma Odası / Kitaplık'],
  ['Çalışma Masası', 'Mobilya / Çalışma Odası / Çalışma Masası'],
  ['TV Ünitesi', 'Mobilya / Oturma Odası / TV Ünitesi'],
  ['Sehpa', 'Mobilya / Oturma Odası / Sehpa'],
  ['Ayakkabılık', 'Mobilya / Antre / Ayakkabılık'],
  ['Banyo Dolabı', 'Banyo / Banyo Mobilyası / Banyo Dolabı'],
  ['Mutfak Dolabı', 'Mobilya / Mutfak / Mutfak Dolabı'],
].map(([name, path], i) => ({ id: String(1000 + i), name: name!, path: path! }));

const DEMO_ATTRIBUTES: TargetAttribute[] = [
  { id: '1', name: 'Marka', required: true, allowCustom: true, varianter: false, values: [] },
  { id: '47', name: 'Renk', required: true, allowCustom: false, varianter: true, values: ['Beyaz', 'Siyah', 'Ceviz', 'Antrasit', 'Meşe'].map((n, i) => ({ id: String(700 + i), name: n })) },
  { id: '146', name: 'Genişlik', required: false, allowCustom: true, varianter: false, values: ['40 cm', '45 cm', '50 cm', '60 cm'].map((n, i) => ({ id: String(800 + i), name: n })) },
  { id: '200', name: 'Menşei', required: true, allowCustom: false, varianter: false, values: [{ id: '900', name: 'TR' }, { id: '901', name: 'CN' }] },
  { id: '210', name: 'Materyal', required: false, allowCustom: true, varianter: false, values: [] },
];

export const DEMO_SOURCE = (store: Store, barcode: string, stockCode: string, title: string, sale: number | null, qty: number | null): SourceProduct => ({
  store,
  barcode,
  stockCode,
  productMainId: stockCode,
  title,
  description: `<p>${title}. Demo açıklaması: 18 mm suntalam gövde, kolay kurulum.</p>`,
  images: ['https://cdn.dsmcdn.com/demo/1.jpg', 'https://cdn.dsmcdn.com/demo/2.jpg'],
  brand: 'Remaks',
  categoryId: '917',
  categoryName: 'Komodin',
  categoryPath: 'Mobilya / Yatak Odası / Komodin',
  attributes: [
    { id: '47', name: 'Renk', valueId: '', value: 'Beyaz' },
    { id: '146', name: 'Genişlik', valueId: '249025', value: '45 cm' },
    { id: '250', name: 'Stil', valueId: '1211615', value: 'Modern' },
  ],
  vatRate: 10,
  desi: 0,
  salePrice: sale,
  listPrice: sale,
  quantity: qty,
  deliveryDays: 3,
});

function createDemoTarget(store: Store): ListingTarget {
  const polls = new Map<string, number>();
  let n = 0;
  return {
    store,
    configured: () => true,
    categories: async () => (marketplaceOf(store) === 'pttavm' ? DEMO_CATEGORIES.slice(0, 8) : DEMO_CATEGORIES),
    attributes: async () => (marketplaceOf(store) === 'pttavm' ? [] : DEMO_ATTRIBUTES),
    findBrand: async (name) => (norm(name) === 'remaks' || norm(name) === 'modaks' ? { id: '33440', name } : null),
    async submit(items) {
      if (items.some((i) => /hata/i.test(i.draft.title))) {
        const e = new PermanentError('Demo: pazaryeri isteği reddetti');
        e.detail = 'Başlıkta "hata" geçiyor (demo kuralı)';
        throw e;
      }
      return { batchId: `demo-urun-${store}-${++n}` };
    },
    async check(batchId, drafts) {
      const count = (polls.get(batchId) ?? 0) + 1;
      polls.set(batchId, count);
      if (count < 2) return { done: false, results: [] };
      return { done: true, results: drafts.map((d) => ({ barcode: d.barcode, ok: !/red/i.test(d.title), message: /red/i.test(d.title) ? 'Demo: kategori onayı reddedildi' : '' })) };
    },
  };
}

export function makeListingTarget(store: Store, stored: StoredCredentials, http: HttpGet, demo: boolean): ListingTarget | null {
  if (demo) return marketplaceOf(store) === 'koctas' ? null : createDemoTarget(store);
  const entry = stored[store];
  const v = entry?.values ?? {};
  const environment = entry?.environment ?? 'live';
  const s = (k: string) => v[k] ?? '';
  switch (marketplaceOf(store)) {
    case 'trendyol':
      return createTrendyolTarget(store, { sellerId: s('sellerId'), apiKey: s('apiKey'), apiSecret: s('apiSecret'), environment }, http);
    case 'hepsiburada':
      return createHepsiburadaTarget(store, { merchantId: s('merchantId'), username: s('username'), password: s('password'), userAgent: s('userAgent'), environment }, http);
    case 'n11':
      return createN11Target(store, { appKey: s('appKey'), appSecret: s('appSecret') }, http);
    case 'idefix':
      return createIdefixTarget(store, { vendorId: s('vendorId'), apiKey: s('apiKey'), apiSecret: s('apiSecret') }, http);
    case 'pazarama':
      return createPazaramaTarget(store, { clientId: s('clientId'), clientSecret: s('clientSecret') }, http);
    case 'pttavm':
      return createPttavmTarget(store, { apiKey: s('apiKey'), accessToken: s('accessToken') }, http);
    case 'koctas':
      return null;
  }
}

export function trendyolCreds(stored: StoredCredentials, store: Store): TrendyolCreds {
  const entry = stored[store];
  const v = entry?.values ?? {};
  return { sellerId: v.sellerId ?? '', apiKey: v.apiKey ?? '', apiSecret: v.apiSecret ?? '', environment: entry?.environment ?? 'live' };
}
