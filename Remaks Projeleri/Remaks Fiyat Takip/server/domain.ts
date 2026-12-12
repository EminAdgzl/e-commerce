/**
 * Fiyat panelinin ortak tanımları: mağazalar, para (kuruş), stok kodu anahtarı, ürün grupları.
 * Mağaza kodları sipariş paneliyle aynıdır; API bilgileri oradan aynen içe aktarılabilir.
 */

export const STORES = [
  'trendyol',
  'trendyol_modaks',
  'hepsiburada',
  'hepsiburada_modaks',
  'hepsiburada_violet',
  'n11',
  'n11_modaks',
  'idefix',
  'idefix_modaks',
  'pazarama',
  'pazarama_modaks',
  'koctas',
  'koctas_modaks',
  'pttavm',
  'pttavm_modaks',
] as const;
export type Store = (typeof STORES)[number];
export type Marketplace = Exclude<Store, `${string}_modaks` | `${string}_violet`>;
export const MARKETPLACES: readonly Marketplace[] = ['trendyol', 'hepsiburada', 'n11', 'idefix', 'pazarama', 'koctas', 'pttavm'];

export const BRANDS = ['remaks', 'modaks', 'violet'] as const;
export type Brand = (typeof BRANDS)[number];

export const isStore = (value: unknown): value is Store => typeof value === 'string' && (STORES as readonly string[]).includes(value);
export const marketplaceOf = (store: Store): Marketplace => store.replace(/_(modaks|violet)$/, '') as Marketplace;
export const brandOf = (store: Store): Brand => (store.endsWith('_modaks') ? 'modaks' : store.endsWith('_violet') ? 'violet' : 'remaks');

export const MARKETPLACE_LABEL: Record<Marketplace, string> = {
  trendyol: 'Trendyol',
  hepsiburada: 'Hepsiburada',
  n11: 'n11',
  idefix: 'İdefix',
  pazarama: 'Pazarama',
  koctas: 'Koçtaş',
  pttavm: 'PttAVM',
};
export const BRAND_LABEL: Record<Brand, string> = { remaks: 'Remaks', modaks: 'Modaks', violet: 'Violet' };
export const storeLabel = (store: Store): string => `${MARKETPLACE_LABEL[marketplaceOf(store)]} ${BRAND_LABEL[brandOf(store)]}`;

/**
 * Fiyat yazma desteği. Yalnızca resmî dokümanı okunup canlıda okuma ile doğrulanan servislerde açıktır.
 * Kapalı olanlarda sebep ekranda yazar; fiyat yine görünür.
 */
export const PRICE_WRITE: Record<Marketplace, { enabled: true; note?: string } | { enabled: false; reason: string }> = {
  trendyol: { enabled: true },
  hepsiburada: {
    enabled: true,
    note: 'Hepsiburada kategori bazlı fiyat aralığı dışındaki değişikliği kilitler; kilitlenen ürün satıcı panelinden açılır.',
  },
  idefix: { enabled: true, note: 'İlk gönderimden sonra stok adedinin değişmediğini kontrol edin (dokümanda belirtilmemiş).' },
  pttavm: { enabled: true, note: 'Fiyat KDV dahil gönderilir. İskonto tanımlı üründe gönderilmez.' },
  koctas: { enabled: true, note: 'Mirakl fiyat dosyası (PRI01) ile gönderilir. İndirim tanımlı teklifte gönderilmez.' },
  n11: { enabled: true, note: 'Liste ve satış fiyatı birlikte gönderilir; liste fiyatı satış fiyatından düşük olamaz.' },
  pazarama: { enabled: true, note: "%70'ten büyük indirim Pazarama'nın fiyat onayına gider; sonuç 4 saate kadar sürebilir." },
};
export const canWritePrice = (store: Store) => PRICE_WRITE[marketplaceOf(store)].enabled;

/**
 * Stok yazma. Her pazaryerinin resmî stok servisi (2026-11-26 dokümanları):
 * Trendyol ve n11 fiyat-stok servisinde yalnızca adet; Hepsiburada stock-uploads; Pazarama updateStock-v2;
 * PttAVM stock-prices (adet 0-9999); İdefix inventory-upload; Koçtaş Mirakl STO01 stok dosyası.
 */
export const STOCK_WRITE: Record<Marketplace, { enabled: true; max: number; note?: string } | { enabled: false; reason: string }> = {
  trendyol: { enabled: true, max: 20_000 },
  hepsiburada: { enabled: true, max: 20_000, note: 'Stok 0 gönderilince ilan satışa kapanır; stok girilince yeniden açılır.' },
  n11: { enabled: true, max: 20_000 },
  idefix: { enabled: true, max: 20_000, note: 'Doküman yalnız stok gönderimini tarif etmediği için stokla birlikte mevcut fiyat da gönderilir.' },
  pazarama: { enabled: true, max: 20_000 },
  koctas: { enabled: true, max: 20_000, note: "Mirakl stok dosyası (STO01) ile gönderilir; Koçtaş mağazada açık değilse hata döner." },
  pttavm: { enabled: true, max: 9_999, note: 'PttAVM stoğu 0-9999 arası kabul eder. İskontolu ve varyantlı üründe gönderilmez.' },
};
export const canWriteStock = (store: Store) => STOCK_WRITE[marketplaceOf(store)].enabled;
export const maxStockOf = (store: Store): number => {
  const w = STOCK_WRITE[marketplaceOf(store)];
  return w.enabled ? w.max : 0;
};

/** Buybox (satış sırası) bilgisini veren pazaryerleri. */
export const BUYBOX_MARKETPLACES: readonly Marketplace[] = ['trendyol', 'hepsiburada'];
export const hasBuybox = (store: Store) => BUYBOX_MARKETPLACES.includes(marketplaceOf(store));

/** Liste (üstü çizili) fiyatı ayrı tutan pazaryerleri; diğerlerinde tek fiyat vardır. */
export const HAS_LIST_PRICE: Record<Marketplace, boolean> = {
  trendyol: true,
  hepsiburada: false,
  n11: true,
  idefix: true,
  pazarama: true,
  koctas: false,
  pttavm: false,
};

// ---- Para: kuruş tam sayı. Kayan nokta hatası fiyat karşılaştırmasını bozmasın. ----

export type Kurus = number;

/** API'den gelen TL değeri (sayı ya da "1.234,56" / "1234.56" metni) kuruşa çevirir. Geçersizse null. */
export function toKurus(value: unknown): Kurus | null {
  if (value === null || value === undefined || value === '') return null;
  let n: number;
  if (typeof value === 'number') n = value;
  else if (typeof value === 'string') {
    const s = value.trim();
    // Türkçe biçim: binlik nokta, ondalık virgül.
    n = /,\d{1,2}$/.test(s) ? Number(s.replace(/\./g, '').replace(',', '.')) : Number(s.replace(/,/g, ''));
  } else return null;
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

export const toTl = (kurus: Kurus): number => Math.round(kurus) / 100;

const tl = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatTl = (kurus: Kurus | null | undefined): string => (kurus === null || kurus === undefined ? '—' : `${tl.format(kurus / 100)} ₺`);

// ---- Stok kodu ----

/** Stok kodu anahtarı: baş/son boşluk atılır, iç boşluklar teke iner, büyük harfe çevrilir (sipariş paneliyle aynı kural). */
export const skuKey = (code: string): string => code.trim().replace(/\s+/g, ' ').toLocaleUpperCase('en');

/**
 * Ana stok kodu: sondaki "_1", "_2" gibi alt tireli sıra eki atılır (RMKM-1P-0086_1 → RMKM-1P-0086).
 * Kullanıcı kararı (2026-11-24): kodun geri kalanı tamamen aynıysa ekli kodlar aynı üründür.
 * Elle eşleme (sku_map) bundan önce gelir; "Ayır" ile ekli kod ayrı ürün olarak tutulabilir.
 */
export const baseSku = (code: string): string => {
  const k = skuKey(code);
  const base = k.replace(/_\d{1,3}$/, '');
  return base.length > 0 ? base : k;
};

export const PRODUCT_GROUPS = ['DEMIRHANE', 'MODULER', 'FASON', 'MOBLEN', 'DIGER'] as const;
export type ProductGroup = (typeof PRODUCT_GROUPS)[number];
export const GROUP_LABEL: Record<ProductGroup, string> = {
  DEMIRHANE: 'Demirhane',
  MODULER: 'Modüler',
  FASON: 'Fason',
  MOBLEN: 'Moblen',
  DIGER: 'Diğer',
};

/** Üretim grubu stok kodunun önekinden (sipariş panelindeki kuralın aynısı). */
export function productGroup(sku: string): ProductGroup {
  const s = skuKey(sku);
  if (/^RMK-?DEM/.test(s)) return 'DEMIRHANE';
  if (/^(RMKFSN|RMKFASON|RMK-FSN)/.test(s)) return 'FASON';
  if (s.includes('MOB')) return 'MOBLEN';
  if (/^RMK-?M/.test(s)) return 'MODULER';
  return 'DIGER';
}

// ---- Pazaryerinden okunan ilan ----

export interface Listing {
  store: Store;
  /** Mağaza içinde ilanı tekil tanımlayan değer (Trendyol/İdefix/PttAVM barkod, Hepsiburada HB SKU...). */
  key: string;
  /** Satıcının stok kodu; ürünleri pazaryerleri arasında bu birleştirir. */
  stockCode: string;
  barcode: string;
  title: string;
  imageUrl: string;
  productUrl: string;
  /** Müşterinin gördüğü satış fiyatı (KDV dahil). */
  salePrice: Kurus | null;
  /** Üstü çizili liste fiyatı; yoksa null. */
  listPrice: Kurus | null;
  quantity: number | null;
  onSale: boolean;
  /** Pazaryerinin durum açıklaması (kısa). */
  status: string;
  vatRate: number | null;
  commissionRate: number | null;
  locked: boolean;
  lockReason: string;
  /** Fiyat göndermek, buybox sormak için gereken pazaryeri kimlikleri ve bilgileri. */
  ref: Record<string, string | number | boolean | null>;
}

export interface BuyboxCompetitor {
  rank: number;
  merchant: string;
  price: Kurus | null;
  dispatchDays: number | null;
  rating: number | null;
  isUs: boolean;
}

export interface BuyboxInfo {
  key: string;
  /** Bizim satış sıramız (1 = buybox bizde). Bilinmiyorsa null. */
  rank: number | null;
  buyboxPrice: Kurus | null;
  sellerCount: number | null;
  hasMultipleSellers: boolean | null;
  competitors: BuyboxCompetitor[];
}

/** Gönderimdeki bir kalemin ilan kimlikleri (fiyat ve stok ortak). */
export interface ChangeBase {
  key: string;
  ref: Listing['ref'];
  stockCode: string;
  barcode: string;
}

/** Fiyat gönderiminde bir kalem. */
export interface PriceChange extends ChangeBase {
  newSale: Kurus;
  newList: Kurus | null;
}

/** Stok gönderiminde bir kalem. */
export interface StockChange extends ChangeBase {
  newQty: number;
  /** Stokla birlikte fiyat da isteyen pazaryeri için (İdefix) gönderim anındaki fiyat; yoksa null. */
  priceHint: { sale: Kurus; list: Kurus | null } | null;
}

export type ChangeKind = 'fiyat' | 'stok';

export interface ItemResult {
  key: string;
  ok: boolean;
  message: string;
}

export interface BatchStatus {
  /** Pazaryeri işlemeyi bitirdi mi. */
  done: boolean;
  results: ItemResult[];
}

export interface Adapter {
  store: Store;
  isConfigured(): boolean;
  testConnection(): Promise<void>;
  fetchListings(): Promise<Listing[]>;
  /** Buybox bilgisi; pazaryeri desteklemiyorsa tanımsız. */
  fetchBuybox?(listings: Listing[]): Promise<BuyboxInfo[]>;
  /** Fiyatları gönderir, pazaryerinin işlem numarasını döndürür. Tek deneme; tekrar gönderilmez. */
  submitPrices?(changes: PriceChange[]): Promise<{ batchId: string }>;
  /** Sonucu bu sürede gelmeyen gönderim "belirsiz" olur; verilmezse 2 saat. */
  resultTimeoutMs?: number;
  checkBatch?(batchId: string, changes: PriceChange[]): Promise<BatchStatus>;
  /** Stok adetlerini gönderir. Tek deneme; tekrar gönderilmez. */
  submitStock?(changes: StockChange[]): Promise<{ batchId: string }>;
  checkStockBatch?(batchId: string, changes: StockChange[]): Promise<BatchStatus>;
}

export const PANEL_PAGES = ['ozet', 'fiyatlar', 'rekabet', 'gecmis'] as const;
export type PanelPage = (typeof PANEL_PAGES)[number];
export const PAGE_LABEL: Record<PanelPage, string> = {
  ozet: 'Özet',
  fiyatlar: 'Fiyatlar',
  rekabet: 'Rekabet',
  gecmis: 'Güncellemeler',
};
