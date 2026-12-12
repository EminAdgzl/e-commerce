/**
 * Ürün gönderimi: Trendyol'daki ürünü başka pazaryerine uyarlama.
 * Bu dosya saf hesaptır (ağ, veritabanı ve Node modülü yok; arayüz de aynı denetimi kullanır): kategori önerisi,
 * özellik eşleme, taslak ve denetim.
 */
import { marketplaceOf, type Kurus, type Marketplace, type Store } from '../domain.ts';

/** Kaynak (Trendyol) ürünün pazaryerinden bağımsız hali. */
export interface SourceProduct {
  store: Store;
  barcode: string;
  stockCode: string;
  productMainId: string;
  title: string;
  /** HTML olabilir. */
  description: string;
  images: string[];
  brand: string;
  categoryId: string;
  categoryName: string;
  /** Kaynak kategorinin yolu ("Mobilya / Yatak Odası / Komodin"); bilinmiyorsa kategori adı. */
  categoryPath: string;
  attributes: SourceAttribute[];
  vatRate: number;
  desi: number;
  salePrice: Kurus | null;
  listPrice: Kurus | null;
  quantity: number | null;
  deliveryDays: number | null;
}

export interface SourceAttribute {
  id: string;
  name: string;
  valueId: string;
  value: string;
}

export interface TargetCategory {
  id: string;
  name: string;
  path: string;
}

export interface AttributeValue {
  id: string;
  name: string;
}

export interface TargetAttribute {
  id: string;
  name: string;
  required: boolean;
  /** Listede olmayan değer yazılabilir mi. */
  allowCustom: boolean;
  varianter: boolean;
  values: AttributeValue[];
}

/** Taslakta bir özelliğin değeri. `valueId` boşsa `text` serbest (özel) değerdir. */
export interface DraftValue {
  valueId: string;
  text: string;
  /** Değer nereden geldi: kaynak üründen, daha önceki seçimden, markadan ya da elle. */
  from: 'kaynak' | 'hatirlandi' | 'marka' | 'elle';
}

export interface Draft {
  store: Store;
  categoryId: string;
  categoryPath: string;
  title: string;
  description: string;
  barcode: string;
  stockCode: string;
  productMainId: string;
  brand: string;
  images: string[];
  salePrice: Kurus;
  listPrice: Kurus;
  quantity: number;
  vatRate: number;
  desi: number;
  attributes: Record<string, DraftValue>;
  /** Pazaryerine özel ek alanlar (n11 kargo şablonu, garanti süresi vb.). */
  extras: Record<string, string>;
}

export interface Issue {
  /** Sorunlu alan: 'title', 'categoryId', 'attr:<id>', 'extra:<key>' gibi. */
  field: string;
  message: string;
}

export interface ExtraField {
  key: string;
  label: string;
  required: boolean;
  type: 'number' | 'text';
  default: string;
  hint?: string;
  min?: number;
  max?: number;
}

export interface MarketplaceRules {
  titleMax: number;
  imagesMax: number;
  /** Desi 0 kabul edilmez. */
  desiRequired: boolean;
  /** Marka pazaryerinde numarayla bulunmalı (Trendyol, İdefix, Pazarama). */
  brandLookup: boolean;
  /** Kategori özellikleri var mı (PttAVM'de yok). */
  hasAttributes: boolean;
  extras: ExtraField[];
  note?: string;
}

/**
 * Pazaryeri kuralları. Sınırlar resmî ürün oluşturma dokümanlarından (2026-12):
 * Trendyol başlık 100 / 8 görsel; Pazarama Name 100; PttAVM ad 200; İdefix 8 görsel; Hepsiburada 10 görsel.
 */
export const LISTING_RULES: Record<Marketplace, MarketplaceRules | { disabled: string }> = {
  trendyol: { titleMax: 100, imagesMax: 8, desiRequired: false, brandLookup: true, hasAttributes: true, extras: [] },
  hepsiburada: {
    titleMax: 200,
    imagesMax: 10,
    desiRequired: false,
    brandLookup: false,
    hasAttributes: true,
    extras: [{ key: 'garanti', label: 'Garanti süresi (ay)', required: true, type: 'number', default: '24', min: 0, max: 120 }],
    note: 'Hepsiburada ürünü katalog incelemesine alır; onaylanınca fiyat ve stokla satışa açılır.',
  },
  n11: {
    titleMax: 200,
    imagesMax: 8,
    desiRequired: false,
    brandLookup: false,
    hasAttributes: true,
    extras: [
      { key: 'kargoSablonu', label: 'Kargo şablonu adı', required: true, type: 'text', default: '', hint: 'n11 satıcı panelindeki teslimat şablonunun adı, birebir aynı yazılmalı.' },
      { key: 'hazirlik', label: 'Hazırlık süresi (gün)', required: true, type: 'number', default: '3', min: 0, max: 60 },
    ],
  },
  idefix: {
    titleMax: 200,
    imagesMax: 8,
    desiRequired: true,
    brandLookup: true,
    hasAttributes: true,
    extras: [{ key: 'teslimat', label: 'Teslimat süresi (gün)', required: true, type: 'number', default: '3', min: 0, max: 60 }],
  },
  pazarama: { titleMax: 100, imagesMax: 8, desiRequired: true, brandLookup: true, hasAttributes: true, extras: [] },
  pttavm: {
    titleMax: 200,
    imagesMax: 8,
    desiRequired: true,
    brandLookup: false,
    hasAttributes: false,
    extras: [
      { key: 'kargoSuresi', label: 'Kargoya veriliş (gün)', required: true, type: 'number', default: '3', min: 0, max: 30 },
      { key: 'garanti', label: 'Garanti süresi (ay)', required: true, type: 'number', default: '24', min: 0, max: 24 },
    ],
  },
  koctas: { disabled: 'Koçtaş (Mirakl) yeni ürünü pazaryerine özel ürün dosyasıyla (P41) ve operatör onayıyla alıyor; panelden gönderim henüz yok.' },
};

export const rulesOf = (store: Store): MarketplaceRules | null => {
  const r = LISTING_RULES[marketplaceOf(store)];
  return 'disabled' in r ? null : r;
};

// ---------------- Metin eşleme ----------------

const TR: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', i: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

/** Karşılaştırma için sadeleştirir: küçük harf, Türkçe harfler Latin, noktalama boşluk. */
export function norm(s: string): string {
  return s
    .toLocaleLowerCase('tr')
    .replace(/[çğıiöşüâîû]/g, (c) => TR[c] ?? c)
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[^a-z0-9.]+/g, ' ')
    .trim();
}

/** "45 cm" ile "45cm" aynı sayılsın diye boşluksuz hali. */
const tight = (s: string) => norm(s).replace(/\s+/g, '');

const STOP = new Set(['ve', 'ile', 'icin', 'urun', 'urunleri', 'diger', 'aksesuar', 'aksesuarlari', 'set', 'takim']);

export function tokens(s: string): string[] {
  return norm(s)
    .split(' ')
    .filter((t) => t.length >= 2 && !STOP.has(t));
}

/** Ekler yüzünden ("komodin" / "komodinler") kaçmasın: biri ötekinin başıysa ve en az 4 harfse eş sayılır. */
const sameWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));
const overlap = (a: string[], b: string[]) => a.filter((x) => b.some((y) => sameWord(x, y))).length;

export interface CategorySuggestion extends TargetCategory {
  score: number;
}

/**
 * Kaynak kategoriye en yakın hedef kategoriler. Yaprak adının eşleşmesi en ağır basar, sonra yol, sonra ürün adı.
 */
export function suggestCategories(source: { categoryName: string; categoryPath: string; title: string }, targets: TargetCategory[], limit = 8): CategorySuggestion[] {
  const leaf = tokens(source.categoryName);
  const path = tokens(source.categoryPath);
  const title = tokens(source.title);
  const leafTight = tight(source.categoryName);
  const scored: CategorySuggestion[] = [];
  for (const c of targets) {
    const name = tokens(c.name);
    const cpath = tokens(c.path);
    let score = 0;
    if (tight(c.name) === leafTight) score += 12;
    score += 4 * overlap(leaf, name);
    score += 1.5 * overlap(path, cpath);
    score += 1 * overlap(title, name);
    if (score > 0) scored.push({ ...c, score: score - name.length * 0.05 });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Kategori arama kutusu: bütün kelimeler yolda geçmeli. */
export function searchCategories(q: string, targets: TargetCategory[], limit = 40): TargetCategory[] {
  const words = tokens(q);
  if (!words.length) return [];
  const out: Array<TargetCategory & { score: number }> = [];
  for (const c of targets) {
    const p = tokens(c.path);
    const n = tokens(c.name);
    if (!words.every((w) => p.some((x) => x.startsWith(w) || sameWord(x, w)))) continue;
    out.push({ ...c, score: overlap(words, n) * 2 - p.length * 0.1 });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit).map(({ score: _s, ...c }) => c);
}

// ---------------- Özellik eşleme ----------------

/** Aynı anlama gelen özellik adları (sadeleştirilmiş). */
const SYNONYMS: string[][] = [
  ['renk', 'urun rengi', 'renk secenegi', 'ana renk'],
  ['genislik', 'en', 'urun genisligi', 'genislik cm'],
  ['yukseklik', 'boy', 'urun yuksekligi', 'yukseklik cm'],
  ['derinlik', 'urun derinligi', 'derinlik cm'],
  ['mensei', 'mense', 'uretim yeri', 'mensei ulke'],
  ['materyal', 'malzeme', 'ana malzeme', 'materyal malzeme'],
  ['stil', 'tema stil', 'tarz'],
  ['garanti suresi', 'garanti'],
];

function sameAttributeName(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  if (x === y) return true;
  return SYNONYMS.some((g) => g.includes(x) && g.includes(y));
}

const isBrandAttribute = (name: string) => ['marka', 'brand'].includes(norm(name));

/** Kaynak değerini hedef listedeki değere eşler: birebir, boşluksuz, sonra sayı + birim. */
export function matchValue(value: string, values: AttributeValue[]): AttributeValue | null {
  if (!value) return null;
  const n = norm(value);
  const t = tight(value);
  const exact = values.find((v) => norm(v.name) === n) ?? values.find((v) => tight(v.name) === t);
  if (exact) return exact;
  const num = /^(\d+(?:\.\d+)?)\s*([a-z]*)$/.exec(n);
  if (num) {
    const [, digits, unit] = num;
    const candidates = values.filter((v) => {
      const m = /^(\d+(?:\.\d+)?)\s*([a-z]*)$/.exec(norm(v.name));
      return m && Number(m[1]) === Number(digits) && (!m[2] || !unit || m[2] === unit);
    });
    if (candidates.length === 1) return candidates[0]!;
  }
  return null;
}

export interface Remembered {
  valueId: string;
  text: string;
}

/**
 * Hedef kategorinin özelliklerini doldurur. Sıra: aynı pazaryeriyse aynı numaralı özellik, sonra aynı/eş adlı kaynak
 * özelliği, marka alanı, son olarak bu kategoride daha önce seçilen değer.
 */
export function autofillAttributes(
  source: SourceProduct,
  targetMarketplace: Marketplace,
  attributes: TargetAttribute[],
  remembered: Map<string, Remembered>,
  brand: string,
): Record<string, DraftValue> {
  const out: Record<string, DraftValue> = {};
  const sameMarketplace = marketplaceOf(source.store) === targetMarketplace;
  const used = new Set<SourceAttribute>();
  for (const a of attributes) {
    const put = (v: DraftValue | null) => {
      if (v) out[a.id] = v;
      return Boolean(v);
    };
    const fromSource = (s: SourceAttribute): DraftValue | null => {
      if (sameMarketplace && s.id === a.id) {
        if (s.valueId && (a.values.length === 0 || a.values.some((v) => v.id === s.valueId))) return { valueId: s.valueId, text: s.value, from: 'kaynak' };
        if (!s.valueId && s.value) return { valueId: '', text: s.value, from: 'kaynak' };
      }
      if (a.values.length) {
        const m = matchValue(s.value, a.values);
        if (m) return { valueId: m.id, text: m.name, from: 'kaynak' };
        return a.allowCustom && s.value ? { valueId: '', text: s.value, from: 'kaynak' } : null;
      }
      return s.value ? { valueId: '', text: s.value, from: 'kaynak' } : null;
    };

    if (isBrandAttribute(a.name) && brand) {
      const m = a.values.length ? matchValue(brand, a.values) : null;
      if (put(m ? { valueId: m.id, text: m.name, from: 'marka' } : a.allowCustom || !a.values.length ? { valueId: '', text: brand, from: 'marka' } : null)) continue;
    }
    const sameId = sameMarketplace ? source.attributes.find((s) => s.id === a.id && !used.has(s)) : undefined;
    const candidates = sameId ? [sameId] : source.attributes.filter((s) => !used.has(s) && sameAttributeName(s.name, a.name));
    let filled = false;
    for (const s of candidates) {
      const v = fromSource(s);
      if (v) {
        used.add(s);
        filled = put(v);
        break;
      }
    }
    if (filled) continue;
    const r = remembered.get(a.id);
    if (r && (!r.valueId || a.values.length === 0 || a.values.some((v) => v.id === r.valueId))) {
      if (r.valueId || a.allowCustom || !a.values.length) put({ valueId: r.valueId, text: r.text, from: 'hatirlandi' });
    }
  }
  return out;
}

// ---------------- Taslak ----------------

/** Hepsiburada satıcı stok kodu büyük harf ve boşluksuz olmalı. */
export const hbSku = (code: string) => code.toLocaleUpperCase('en').replace(/\s+/g, '');

/** Mağaza farkı: hedef fiyat = kaynak fiyat × (1 + hedef%) / (1 + kaynak%). */
export function adjustPrice(price: Kurus, sourcePct: number, targetPct: number): Kurus {
  return Math.round((price * (1 + targetPct / 100)) / (1 + sourcePct / 100));
}

export function initialDraft(
  source: SourceProduct,
  store: Store,
  category: TargetCategory | null,
  attributes: Record<string, DraftValue>,
  prices: { sale: Kurus; list: Kurus },
  extras: Record<string, string>,
): Draft {
  const rules = rulesOf(store);
  return {
    store,
    categoryId: category?.id ?? '',
    categoryPath: category?.path ?? '',
    title: source.title,
    description: source.description,
    barcode: source.barcode,
    stockCode: source.stockCode,
    productMainId: source.productMainId || source.stockCode,
    brand: source.brand,
    images: source.images.slice(0, rules?.imagesMax ?? 8),
    salePrice: prices.sale,
    listPrice: Math.max(prices.list, prices.sale),
    quantity: Math.max(0, source.quantity ?? 0),
    vatRate: source.vatRate,
    desi: source.desi,
    attributes,
    extras: Object.fromEntries((rules?.extras ?? []).map((e) => [e.key, extras[e.key] ?? e.default])),
  };
}

/** Taslağı denetler. `attributes` hedef kategorinin özellikleridir; marka numarası bulunamadıysa `brandFound` false. */
export function validateDraft(draft: Draft, attributes: TargetAttribute[] | null, brandFound: boolean | null): Issue[] {
  const rules = rulesOf(draft.store);
  if (!rules) return [{ field: 'store', message: 'Bu pazaryerine ürün gönderimi yok' }];
  const issues: Issue[] = [];
  const add = (field: string, message: string) => issues.push({ field, message });
  if (!draft.categoryId) add('categoryId', 'Kategori seçin');
  const title = draft.title.trim();
  if (!title) add('title', 'Ürün adı boş');
  else if (title.length > rules.titleMax) add('title', `Ürün adı en fazla ${rules.titleMax} karakter (şu an ${title.length})`);
  if (!draft.description.trim()) add('description', 'Açıklama boş');
  if (!draft.barcode.trim()) add('barcode', 'Barkod boş');
  if (!draft.stockCode.trim()) add('stockCode', 'Stok kodu boş');
  if (!draft.brand.trim()) add('brand', 'Marka boş');
  else if (rules.brandLookup && brandFound === false) add('brand', `"${draft.brand}" markası bu pazaryerinde bulunamadı; pazaryerinde kayıtlı marka adını yazın`);
  if (!draft.images.length) add('images', 'En az bir görsel gerekli');
  else if (draft.images.length > rules.imagesMax) add('images', `En fazla ${rules.imagesMax} görsel gönderilebilir`);
  if (draft.images.some((u) => !/^https:\/\//i.test(u))) add('images', 'Görsel adresleri https ile başlamalı');
  if (!(draft.salePrice > 0)) add('salePrice', 'Satış fiyatı girin');
  if (draft.listPrice < draft.salePrice) add('listPrice', 'Liste fiyatı satış fiyatından düşük olamaz');
  if (!Number.isInteger(draft.quantity) || draft.quantity < 0) add('quantity', 'Stok adedi 0 ya da daha büyük tam sayı olmalı');
  if (![0, 1, 10, 20].includes(draft.vatRate)) add('vatRate', 'KDV oranı 0, 1, 10 ya da 20 olmalı');
  if (!(draft.desi >= 0)) add('desi', 'Desi geçersiz');
  else if (rules.desiRequired && !(draft.desi > 0)) add('desi', 'Bu pazaryeri desi istiyor (0 olamaz)');
  for (const e of rules.extras) {
    const v = (draft.extras[e.key] ?? '').trim();
    if (!v) {
      if (e.required) add(`extra:${e.key}`, `${e.label} gerekli`);
      continue;
    }
    if (e.type === 'number') {
      const n = Number(v);
      if (!Number.isInteger(n) || (e.min !== undefined && n < e.min) || (e.max !== undefined && n > e.max)) {
        add(`extra:${e.key}`, `${e.label} ${e.min ?? 0}-${e.max ?? '…'} arası tam sayı olmalı`);
      }
    }
  }
  if (rules.hasAttributes && draft.categoryId) {
    if (!attributes) add('categoryId', 'Kategori özellikleri alınamadı');
    else {
      for (const a of attributes) {
        const v = draft.attributes[a.id];
        const empty = !v || (!v.valueId && !v.text.trim());
        if (empty) {
          if (a.required) add(`attr:${a.id}`, `${a.name} zorunlu`);
          continue;
        }
        if (!v.valueId && a.values.length && !a.allowCustom) add(`attr:${a.id}`, `${a.name}: listeden bir değer seçin`);
        if (v.valueId && a.values.length && !a.values.some((x) => x.id === v.valueId)) add(`attr:${a.id}`, `${a.name}: seçilen değer bu kategoride yok`);
      }
    }
  }
  return issues;
}

/** İstekten gelen taslağı tipine oturtur; beklenmeyen alanları atar. */
export function parseDraft(raw: unknown, isStore: (s: unknown) => s is Store): Draft | string {
  if (!raw || typeof raw !== 'object') return 'Geçersiz taslak';
  const r = raw as Record<string, unknown>;
  if (!isStore(r.store)) return 'Geçersiz mağaza';
  const str = (k: string, max = 500) => (typeof r[k] === 'string' ? (r[k] as string).slice(0, max) : '');
  const int = (k: string) => (typeof r[k] === 'number' && Number.isFinite(r[k]) ? Math.round(r[k] as number) : NaN);
  const attrs: Record<string, DraftValue> = {};
  if (r.attributes && typeof r.attributes === 'object') {
    for (const [k, v] of Object.entries(r.attributes as Record<string, unknown>).slice(0, 300)) {
      if (!v || typeof v !== 'object') continue;
      const o = v as Record<string, unknown>;
      const from = ['kaynak', 'hatirlandi', 'marka', 'elle'].includes(o.from as string) ? (o.from as DraftValue['from']) : 'elle';
      attrs[k.slice(0, 80)] = { valueId: typeof o.valueId === 'string' ? o.valueId.slice(0, 80) : '', text: typeof o.text === 'string' ? o.text.slice(0, 300) : '', from };
    }
  }
  const extras: Record<string, string> = {};
  if (r.extras && typeof r.extras === 'object') {
    for (const [k, v] of Object.entries(r.extras as Record<string, unknown>).slice(0, 20)) if (typeof v === 'string') extras[k.slice(0, 40)] = v.slice(0, 200);
  }
  return {
    store: r.store,
    categoryId: str('categoryId', 80),
    categoryPath: str('categoryPath', 400),
    title: str('title', 400),
    description: str('description', 30_000),
    barcode: str('barcode', 60).trim(),
    stockCode: str('stockCode', 100).trim(),
    productMainId: str('productMainId', 100).trim(),
    brand: str('brand', 100).trim(),
    images: Array.isArray(r.images) ? r.images.filter((u): u is string => typeof u === 'string').map((u) => u.trim().slice(0, 1000)).filter(Boolean).slice(0, 12) : [],
    salePrice: int('salePrice'),
    listPrice: int('listPrice'),
    quantity: int('quantity'),
    vatRate: int('vatRate'),
    desi: typeof r.desi === 'number' && Number.isFinite(r.desi) ? Math.round((r.desi as number) * 100) / 100 : NaN,
    attributes: attrs,
    extras,
  };
}
