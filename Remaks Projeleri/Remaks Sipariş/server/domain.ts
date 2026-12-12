import type { Claim, ClaimActionInput, ClaimFetchResult, ClaimReason, ClaimRejectInput, ClaimRules } from './claims.ts';
import type { Question } from './questions.ts';

/**
 * Her mağaza ayrı kayıttır. Remaks kodları mevcut veriyle uyumlu kalsın diye eksizdir; Modaks her
 * pazaryerinde, Violet yalnızca Hepsiburada'da var.
 */
export const MARKETPLACES = [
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
export type Marketplace = (typeof MARKETPLACES)[number];
export type BaseMarketplace = Exclude<Marketplace, `${string}_modaks` | `${string}_violet`>;

export const STORES = ['remaks', 'modaks', 'violet'] as const;
export type Store = (typeof STORES)[number];

const STORE_SUFFIX = /_(modaks|violet)$/;

export const storeOf = (marketplace: Marketplace): Store =>
  (STORE_SUFFIX.exec(marketplace)?.[1] as Store | undefined) ?? 'remaks';

export const baseMarketplace = (marketplace: Marketplace): BaseMarketplace =>
  marketplace.replace(STORE_SUFFIX, '') as BaseMarketplace;

/** Pazaryerinin mağazaları, Remaks önce. */
export const storesOf = (base: BaseMarketplace): Marketplace[] => MARKETPLACES.filter((m) => baseMarketplace(m) === base);

/** Aynı pazaryerindeki diğer mağazalar. */
export const siblingStores = (marketplace: Marketplace): Marketplace[] =>
  storesOf(baseMarketplace(marketplace)).filter((m) => m !== marketplace);

export const PANEL_STATUSES = [
  'ONAY_BEKLIYOR',
  'ISLEMDE',
  'ODEME_BEKLIYOR',
  'KAPANDI',
  'PASIF',
  'LISTE_DISI',
  'BILINMIYOR',
] as const;
export type PanelStatus = (typeof PANEL_STATUSES)[number];

export type Urgency = 'GECIKMIS' | 'BUGUN' | 'YARIN' | 'SONRA' | 'TERMIN_YOK';

const TRENDYOL_STATUSES: Record<string, PanelStatus> = {
  created: 'ONAY_BEKLIYOR',
  // Dokümanda yok, canlı veride görüldü. Paket sayısı satıcı panelindeki "Yeni" sekmesini tutuyor.
  readytoship: 'ONAY_BEKLIYOR',
  picking: 'ISLEMDE',
  invoiced: 'ISLEMDE',
  awaiting: 'ODEME_BEKLIYOR',
  shipped: 'KAPANDI',
  atcollectionpoint: 'KAPANDI',
  delivered: 'KAPANDI',
  undelivered: 'KAPANDI',
  undeliveredandreturned: 'KAPANDI',
  reset: 'KAPANDI',
  returned: 'KAPANDI',
  cancelled: 'PASIF',
  unsupplied: 'PASIF',
  unpacked: 'PASIF',
};

/** Pazaryerinin statüsünü panel statüsüne çevirir. Anahtarlar küçük harf ve boşluksuz yazılır. */
const STATUS_MAP: Record<BaseMarketplace, Record<string, PanelStatus>> = {
  trendyol: TRENDYOL_STATUSES,
  hepsiburada: {
    open: 'ONAY_BEKLIYOR',
    unpacked: 'ONAY_BEKLIYOR',
    packaged: 'ISLEMDE',
    paymentawaiting: 'ODEME_BEKLIYOR',
  },
  n11: {
    created: 'ONAY_BEKLIYOR',
    picking: 'ISLEMDE',
    shipped: 'KAPANDI',
    delivered: 'KAPANDI',
    cancelled: 'PASIF',
    canceled: 'PASIF',
    unsupplied: 'PASIF',
    unpacked: 'PASIF',
  },
  idefix: {
    // created: doküman "henüz toplanmaya hazır değil" diyor; toplama listesine girmez.
    created: 'ODEME_BEKLIYOR',
    shipment_ready: 'ONAY_BEKLIYOR',
    shipment_picking: 'ISLEMDE',
    shipment_invoiced: 'ISLEMDE',
    shipment_in_cargo: 'KAPANDI',
    shipment_delivered: 'KAPANDI',
    shipment_undeliver: 'KAPANDI',
    shipment_approved: 'KAPANDI',
    shipment_cancelled: 'PASIF',
    shipment_unsupplied: 'PASIF',
    shipment_split: 'PASIF',
  },
  pazarama: {
    '3': 'ONAY_BEKLIYOR',
    '12': 'ISLEMDE',
    // Alıcı iptal istedi: karar netleşmeden toplanmamalı.
    '18': 'ODEME_BEKLIYOR',
    '5': 'KAPANDI',
    '16': 'KAPANDI',
    '19': 'KAPANDI',
    '11': 'KAPANDI',
    '14': 'KAPANDI',
    '7': 'KAPANDI',
    '8': 'KAPANDI',
    '9': 'KAPANDI',
    '10': 'KAPANDI',
    '6': 'PASIF',
    '13': 'PASIF',
  },
  koctas: {
    waiting_acceptance: 'ONAY_BEKLIYOR',
    shipping: 'ISLEMDE',
    staging: 'ODEME_BEKLIYOR',
    waiting_debit: 'ODEME_BEKLIYOR',
    waiting_debit_payment: 'ODEME_BEKLIYOR',
    shipped: 'KAPANDI',
    to_collect: 'KAPANDI',
    received: 'KAPANDI',
    closed: 'KAPANDI',
    refused: 'PASIF',
    canceled: 'PASIF',
    refunded: 'PASIF',
  },
  pttavm: {
    kargo_yapilmasi_bekleniyor: 'ONAY_BEKLIYOR',
    onay_surecinde: 'ONAY_BEKLIYOR',
    havale_onayi_bekleniyor: 'ODEME_BEKLIYOR',
    // Kargo barkodu oluşunca PttAVM statüyü hemen "gönderilmiş" yapıyor; satıcı panelindeki "Gönderime hazır"
    // siparişler de böyle geliyor ve kargo bilgisi servisi bile "dağıtımda" diyor (canlı, 2026-11-18).
    // Gerçekten kargoya verilenle ayırt edilemiyor (cargo-infos 23 siparişin hepsinde aynı, 2026-11-23). İşlemde sayınca
    // kargodakiler de listede kaldı (panel 43, satıcı paneli 20 + 6). Kullanıcı kararı (2026-11-23): gönderilmiş kapanmış
    // sayılır; satıcı panelindeki "Gönderime hazır" siparişler panelde görünmez.
    gonderilmis: 'KAPANDI',
    gonderilmiş: 'KAPANDI',
    tamamlandi: 'KAPANDI',
    gondericisine_teslim_edildi: 'KAPANDI',
    iade: 'KAPANDI',
    iptal: 'PASIF',
    odeme_gecersiz: 'PASIF',
  },
};

/** Tanınmayan statü gizlenmez, panelde görünür kalsın diye BILINMIYOR döner. */
export function toPanelStatus(marketplace: Marketplace, rawStatus: string): PanelStatus {
  return STATUS_MAP[baseMarketplace(marketplace)][rawStatus.trim().toLowerCase()] ?? 'BILINMIYOR';
}

export const PRODUCTION_GROUPS = ['DEMIRHANE', 'MODULER', 'FASON', 'MOBLEN', 'DIGER'] as const;
export type ProductionGroup = (typeof PRODUCTION_GROUPS)[number];

/**
 * Üretim grubu stok kodundan çıkar (kullanıcı kuralı, 2026-11-10):
 * - Kodun herhangi bir yerinde MOB geçiyorsa Moblen (plastik): RMOB-, RMKMOB, RMK-MOB. İlk bakılır; RMKMOB
 *   RMKM ile de başladığı için Modüler'e düşmemeli.
 * - RMKDEM / RMK-DEM Demirhane, RMKFSN / RMKFASON / RMK-FSN Fason, RMKM / RMK-M Modüler.
 * - Kalanlar (RMKSNTA, RMTY…) Diğer; kullanıcı bunları zamanla temizleyecek.
 */
export function productionGroup(sku: string): ProductionGroup {
  const code = sku.trim().toUpperCase();
  if (code.includes('MOB')) return 'MOBLEN';
  if (/^RMK-?DEM/.test(code)) return 'DEMIRHANE';
  if (/^RMK-?(FSN|FASON)/.test(code)) return 'FASON';
  if (/^RMK-?M/.test(code)) return 'MODULER';
  return 'DIGER';
}

/** Teslim edilemeyen ya da iade edilen kalemler; panel statüsü KAPANDI olsa da satış sayılmaz. */
const RETURN_STATUSES: Partial<Record<BaseMarketplace, string[]>> = {
  trendyol: ['returned', 'undeliveredandreturned', 'undelivered'],
  idefix: ['shipment_undeliver'],
  pttavm: ['iade'],
};

export type SaleKind = 'SATIS' | 'IPTAL' | 'IADE' | 'BEKLEMEDE';

/**
 * Rapordaki sayım. İptal edilen ve iade edilenler satıştan ayrı gösterilir; ödemesi beklenen sipariş
 * henüz satış değildir. Tanınmayan statü ve listeden çıkan kalem satış sayılır.
 */
export function saleKind(marketplace: Marketplace, rawStatus: string, panelStatus: PanelStatus): SaleKind {
  if (panelStatus === 'PASIF') return 'IPTAL';
  if (panelStatus === 'ODEME_BEKLIYOR') return 'BEKLEMEDE';
  const returns = RETURN_STATUSES[baseMarketplace(marketplace)];
  return returns?.includes(rawStatus.trim().toLowerCase()) ? 'IADE' : 'SATIS';
}

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const hourFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Istanbul',
  hour: '2-digit',
  hourCycle: 'h23',
});

const istanbulDay = (ms: number): string => dayFormat.format(ms);
const istanbulHour = (ms: number): number => Number(hourFormat.format(ms));

const DAY_MS = 86_400_000;

/**
 * Gecikme sınıfı. Yarın kesim saatinden önce biten sipariş bugün kargoya verilmek
 * zorunda olduğu için BUGUN sayılır. Tüm gün hesapları İstanbul saatine göredir.
 */
export function urgencyOf(deadlineMs: number | null, nowMs: number, cutoffHour: number): Urgency {
  if (deadlineMs === null) return 'TERMIN_YOK';
  if (deadlineMs < nowMs) return 'GECIKMIS';
  const day = istanbulDay(deadlineMs);
  if (day === istanbulDay(nowMs)) return 'BUGUN';
  if (day === istanbulDay(nowMs + DAY_MS)) {
    return istanbulHour(deadlineMs) < cutoffHour ? 'BUGUN' : 'YARIN';
  }
  return 'SONRA';
}

export const URGENCY_RANK: Record<Urgency, number> = {
  GECIKMIS: 0,
  BUGUN: 1,
  YARIN: 2,
  SONRA: 3,
  TERMIN_YOK: 4,
};

/** Pazaryerinden gelen kalemin ortak biçimi. Müşteriden yalnızca ad alınır; adres, telefon ve T.C. numarası alınmaz. */
export interface NormalizedLine {
  marketplace: Marketplace;
  packageId: string;
  lineId: string;
  orderNumber: string;
  rawStockCode: string;
  productName: string;
  /** Pazaryeri vermiyorsa boş kalır. */
  customerName: string;
  cargoCompany: string;
  /**
   * Gönderinin pazaryerindeki kargo kodu. Her pazaryerinde adı farklı: Trendyol ve n11 cargoTrackingNumber,
   * Hepsiburada paket barcode, İdefix cargoKey, Pazarama cargo.trackingNumber, Koçtaş shipping_tracking,
   * PttAVM kargoBarkod. Henüz atanmadıysa boş kalır.
   */
  cargoCode: string;
  quantity: number;
  /**
   * Kalemin satış tutarı (tüm adetler), kuruş. Müşterinin ödediği tutar: KDV dahil, indirimler düşülmüş,
   * kargo hariç. Pazaryeri vermiyorsa null kalır ve raporda "fiyatı bilinmeyen" sayılır.
   */
  amountKurus?: number | null;
  rawStatus: string;
  deadlineAt: number | null;
  extensionDeadlineAt: number | null;
  orderDate: number | null;
  sourceModifiedAt: number | null;
  /** Pazaryerinin bildirdiği kargoya verilme anı; vermiyorsa yok. Panel bu durumda kapanmayı gördüğü anı tutar. */
  shippedAt?: number | null;
  /** Pazaryerinin bildirdiği teslim anı. */
  deliveredAt?: number | null;
}

export interface FetchOptions {
  /** Yalnızca açık (toplanacak, ödemesi beklenen) statüler. */
  openOnly?: boolean;
}

export interface FetchResult {
  lines: NormalizedLine[];
  /** Eksik alan nedeniyle atlanan kalem sayısı; panelde gösterilir. */
  skipped: number;
  /** true ise liste tüm açık kalemleri kapsar; listede olmayan aktif kalem LISTE_DISI olur. */
  isSnapshot: boolean;
  /**
   * Kalemleri gelmeyen ama durumu bilinen paketler: İdefix bölünen gönderiyi "shipment_split" ile, kalem listesi
   * olmadan döndürüyor. Bu paketlerin kayıtlı kalemleri bu statüye çekilir.
   */
  closedPackages?: Array<{ packageId: string; rawStatus: string }>;
}

export interface AnswerLimits {
  min: number;
  max: number;
}

export interface QuestionFetchResult {
  questions: Question[];
  skipped: number;
  /** true ise liste tüm bekleyenleri kapsar; listede olmayan bekleyen soru artık cevap beklemiyor demektir. */
  waitingIsComplete?: boolean;
}

export interface Adapter {
  marketplace: Marketplace;
  isConfigured(): boolean;
  /** nowMs'ten geriye 28 günü getirir. */
  fetchLines(nowMs: number, options?: FetchOptions): Promise<FetchResult>;
  /**
   * true ise fetchLines({ openOnly: true }) yalnızca açık statüleri çeker ve sonucu anlık görüntü sayar.
   * Kapanmış siparişler değişmediği için her çekimde yeniden istenmez; tam çekim saatte bir yapılır.
   */
  supportsOpenOnly?: boolean;
  /**
   * true ise fetchLines geçmiş bir tarihle çağrılabilir ve o tarihten önceki 28 günü getirir; rapor için
   * eski siparişler bu yolla bir kez çekilir. Hepsiburada yalnızca açık siparişleri listelediği için yoktur.
   */
  supportsHistory?: boolean;
  /** Tek küçük okuma isteği yapar; bilgiler yanlışsa hata fırlatır. */
  testConnection(nowMs: number): Promise<void>;
  /** Soru-Cevap bağlanan pazaryerlerinde bulunur. */
  /** openOnly: yalnızca cevap bekleyenler (desteklemeyen pazaryeri yok sayar ve hepsini çeker). */
  fetchQuestions?(nowMs: number, options?: FetchOptions): Promise<QuestionFetchResult>;
  /** Cevabı pazaryerinde yayınlar. Yalnızca kullanıcı panelden gönderince çağrılır. */
  answerQuestion?(questionId: string, text: string): Promise<void>;
  /** Pazaryerinin kabul ettiği cevap uzunluğu; answerQuestion varsa zorunludur. */
  answerLimits?: AnswerLimits;

  /**
   * İade talepleri. openOnly: hızlı çekim (yalnızca son değişenler ya da açık talepler); tam çekim saatte bir.
   */
  fetchClaims?(nowMs: number, options?: FetchOptions): Promise<ClaimFetchResult>;
  /** Panelden onay/ret yapılabilen pazaryerlerinde bulunur. */
  claimRules?: ClaimRules;
  /** Pazaryerinin ret sebepleri. */
  claimReasons?(): Promise<ClaimReason[]>;
  /** İşlem yapılamıyorsa kullanıcıya gösterilecek sebep; yapılabiliyorsa null. */
  claimBlock?(claim: Claim): string | null;
  /** Geri alınamaz; yalnızca kullanıcı panelde onaylayınca, tek deneme ile çağrılır. */
  approveClaim?(input: ClaimActionInput): Promise<void>;
  rejectClaim?(input: ClaimRejectInput): Promise<void>;
  /** Paketin kargo firmasını değiştirir (yalnızca Trendyol). Tek deneme; kullanıcı panelden onaylayınca çağrılır. */
  changeCargo?(packageId: string, provider: string): Promise<void>;
  /**
   * Pakete seçilebilecek kargo firmaları (Hepsiburada pakete göre verir). Yoksa sabit liste (Trendyol) kullanılır.
   * packageId "kalem:{satır}" ise paketlenmemiş kalemdir.
   */
  cargoOptions?(packageId: string): Promise<CargoOption[]>;
  /**
   * Paketi böler (yalnızca Trendyol). plan[0] paketin kalanıdır; diğer gruplar yeni paket olur. Tek deneme;
   * kullanıcı panelden onaylayınca çağrılır. Yeni paketler pazaryerinde geç oluşur, sonraki çekimde gelir.
   */
  splitPackage?(packageId: string, plan: SplitGroup[]): Promise<void>;
  /**
   * Paketin kargo etiketi (Trendyol "ortak etiket", Hepsiburada "ortak barkod"). Pazaryeri etiketi ilk istekte
   * oluşturur; aynı paket için tekrar istenince aynı etiketi verir. Yanıt labels.ts'teki parseLabelPayload ile okunur.
   */
  fetchLabel?(input: LabelRequest): Promise<LabelResult>;
  /**
   * Paketi "toplanmaya başlandı" (Picking) statüsüne alır (yalnızca Trendyol). Geri alınamaz; tek deneme,
   * kullanıcı panelden isteyince çağrılır. lines: paketteki yeni kalemler ve adetleri.
   */
  markPicking?(packageId: string, lines: Array<{ lineId: string; quantity: number }>): Promise<void>;
  /**
   * Kalem iptalleri ayrı listeden gelen pazaryerlerinde (Hepsiburada): son 28 günde iptal edilen kalemler.
   * İptal edilen kalem açık listeden düşer; bu liste olmadan rapor onu satış sayardı.
   */
  fetchCancellations?(nowMs: number): Promise<LineCancellation[]>;
}

export interface LineCancellation {
  lineId: string;
  orderNumber: string;
  quantity: number;
  cancelledAt: number | null;
  reason: string;
}

export interface LabelRequest {
  packageId: string;
  /** Trendyol etiketi kargo takip numarasıyla istenir (cargoTrackingNumber). */
  cargoCode: string;
  /** Koli sayısı; Trendyol her koliye ayrı etiket verir. Yalnızca etiket ilk kez oluşturulurken kullanılır. */
  boxes: number;
}

/**
 * Pazaryerinden gelen bir etiket. ZPL termal yazıcı dilidir ve panelde resme çevrilir; PDF ve resimler base64 gelir.
 */
export type LabelFile = { kind: 'zpl'; data: string } | { kind: 'pdf' | 'png' | 'jpg'; base64: string };

export interface LabelResult {
  files: LabelFile[];
  /** Etiket geldi ama eksikse kullanıcıya gösterilecek uyarı (Hepsiburada: ortak kargo barkodu kapalı). */
  note: string | null;
}

/** Kargo etiketi panelden alınabilen pazaryerleri. */
export const LABEL_BASES: readonly BaseMarketplace[] = ['trendyol', 'hepsiburada', 'pttavm'];
/**
 * Etiket servisi olmayanlar (2026-11-26 dokümanlar tarandı): n11, İdefix ve Pazarama dokümanında etiket servisi yok;
 * Koçtaş (Mirakl) yalnızca teslimat belgesi (SYSTEM_DELIVERY_BILL, PDF) veriyor, kargo etiketi değil.
 */
export const LABEL_UNSUPPORTED_NOTE =
  "n11, İdefix, Pazarama ve Koçtaş'ın API'sinde kargo etiketi servisi yok; bu siparişlerin etiketi pazaryerinin kendi satıcı panelinden yazdırılır.";
export const LABEL_MARKETPLACES: readonly Marketplace[] = MARKETPLACES.filter((m) => LABEL_BASES.includes(baseMarketplace(m)));

/** Bölmede bir paketin içeriği: hangi kalemden kaç adet. */
export type SplitGroup = Array<{ lineId: string; quantity: number }>;

/** Kargo firması seçeneği: code pazaryerine gönderilen kısa ad, name ekranda görünen ad. */
export interface CargoOption {
  code: string;
  name: string;
}

/** Hepsiburada'da paketlenmemiş kalemin kargo değişikliği paket yerine kalem üzerinden yapılır. */
export const LINE_PACKAGE_PREFIX = 'kalem:';

export const BASE_LABEL: Record<BaseMarketplace, string> = {
  trendyol: 'Trendyol',
  hepsiburada: 'Hepsiburada',
  n11: 'n11',
  idefix: 'İdefix',
  pazarama: 'Pazarama',
  koctas: 'Koçtaş',
  pttavm: 'PttAVM',
};

/** Paket bölmenin pazaryerine göre kuralları; listede olmayan pazaryerinde API'de bölme yok. */
export interface SplitSupport {
  /** Bir kalemin adetleri farklı paketlere bölünebilir mi (İdefix yalnızca kalem bazlı böler). */
  quantity: boolean;
  /** Bölmeye izin verilen pazaryeri statüleri; yoksa açık paketlerin hepsi. */
  statuses?: string[];
  statusNote?: string;
  /** Kalem numarası sayı olmalı (gövdede sayı gider). */
  numericLineId: boolean;
}

export const SPLIT_SUPPORT: Partial<Record<BaseMarketplace, SplitSupport>> = {
  trendyol: { quantity: true, numericLineId: true },
  // Hepsiburada yalnızca paketlenmiş siparişi böler; paketlenmemiş kalemin paketi yoktur.
  hepsiburada: { quantity: true, numericLineId: false, statuses: ['Packaged'], statusNote: 'Hepsiburada yalnızca paketlenmiş siparişi böler.' },
  n11: { quantity: true, numericLineId: true, statuses: ['Picking'], statusNote: 'n11 yalnızca Toplanıyor (Picking) durumundaki paketi böler; önce siparişi onaylayın.' },
  idefix: { quantity: false, numericLineId: true },
};

/**
 * Toplamaya alınabilecek (Picking bildirimi gönderilebilecek) Trendyol paket statüleri. Canlıda yeni paketler
 * ReadyToShip geliyor (satıcı panelinde "Yeni" sekmesi); dokümandaki ad Created.
 */
export const TRENDYOL_PICKABLE: ReadonlySet<string> = new Set(['Created', 'ReadyToShip']);

/** Bölme olmayan pazaryerlerinde ekranda gösterilen sebep. */
export const SPLIT_UNSUPPORTED: Partial<Record<BaseMarketplace, string>> = {
  pazarama: 'Pazarama API dokümanında paket bölme servisi bulunamadı (doküman erişime kapalı).',
  koctas: 'Koçtaş (Mirakl) bölme yerine çoklu gönderi kullanıyor; Koçtaş\'ta açık olup olmadığı bilinmiyor.',
  pttavm: 'PttAVM sipariş ve kargo dokümanında paket bölme servisi yok.',
};

export const splitSupportOf = (marketplace: Marketplace): SplitSupport | null => SPLIT_SUPPORT[baseMarketplace(marketplace)] ?? null;

/**
 * Trendyol'un kargo değiştirme servisinin kabul ettiği firmalar (Trendyol öder anlaşması, "MP" kodlu).
 * Sözleşmede olmayan firmayı Trendyol reddeder; sebebi ekranda gösterilir.
 */
export const CARGO_PROVIDERS = [
  { code: 'TEXMP', name: 'Trendyol Express' },
  { code: 'ARASMP', name: 'Aras Kargo' },
  { code: 'YKMP', name: 'Yurtiçi Kargo' },
  { code: 'SURATMP', name: 'Sürat Kargo' },
  { code: 'DHLECOMMP', name: 'DHL eCommerce (MNG)' },
  { code: 'PTTMP', name: 'PTT Kargo' },
  { code: 'KOLAYGELSINMP', name: 'Kolay Gelsin' },
  { code: 'CEVAMP', name: 'Ceva Lojistik' },
  { code: 'HOROZMP', name: 'Horoz Lojistik' },
] as const;
export type CargoProviderCode = (typeof CARGO_PROVIDERS)[number]['code'];

/** Kargo değiştirilebilen pazaryerleri: Trendyol (sabit firma listesi) ve Hepsiburada (pakete göre liste). */
export const CARGO_CHANGE_BASES: readonly BaseMarketplace[] = ['trendyol', 'hepsiburada'];
export const CARGO_CHANGE_MARKETPLACES: readonly Marketplace[] = MARKETPLACES.filter((m) => CARGO_CHANGE_BASES.includes(baseMarketplace(m)));

/** Trendyol aynı pakete 5 dakikada bir değişiklik kabul ediyor; Hepsiburada'da kural yok, çift gönderim için kısa kilit. */
export const cargoRepeatMs = (marketplace: Marketplace): number => (baseMarketplace(marketplace) === 'trendyol' ? 5 * 60_000 : 2 * 60_000);

const CARGO_NAME_PATTERNS: Array<[RegExp, CargoProviderCode]> = [
  [/trendyol express|^tex/i, 'TEXMP'],
  [/aras/i, 'ARASMP'],
  [/yurt[iı]ç[iı]|yurtici/i, 'YKMP'],
  [/s[uü]rat/i, 'SURATMP'],
  [/dhl|mng/i, 'DHLECOMMP'],
  [/ptt/i, 'PTTMP'],
  [/kolay ?gelsin/i, 'KOLAYGELSINMP'],
  [/ceva/i, 'CEVAMP'],
  [/horoz/i, 'HOROZMP'],
];

/** Pazaryerinin verdiği kargo adından ("Aras Kargo Marketplace") firma kodunu bulur; bilinmiyorsa null. */
export function cargoProviderOf(companyName: string): CargoProviderCode | null {
  return CARGO_NAME_PATTERNS.find(([pattern]) => pattern.test(companyName))?.[1] ?? null;
}

export const cargoProviderName = (code: string): string => CARGO_PROVIDERS.find((p) => p.code === code)?.name ?? code;

/** Kullanıcıya tek tek açılıp kapatılabilen sayfalar, menü sırasıyla. Yönetici hepsini görür. */
export const PANEL_PAGES = ['siparisler', 'iadeler', 'sorular', 'raporlar', 'uretim'] as const;
export type PanelPage = (typeof PANEL_PAGES)[number];
export const PAGE_LABELS: Record<PanelPage, string> = {
  siparisler: 'Siparişler',
  iadeler: 'İadeler',
  sorular: 'Soru-Cevap',
  raporlar: 'Raporlar',
  uretim: 'Üretim planı',
};

/** Pazaryerinin kargo adı ile seçilen firma aynı mı: bilinen firmada logo eşlemesiyle, değilse ada göre. */
export function sameCarrier(currentCompany: string, provider: string, providerName: string): boolean {
  const current = cargoProviderOf(currentCompany);
  const target = CARGO_PROVIDERS.some((p) => p.code === provider) ? (provider as CargoProviderCode) : cargoProviderOf(providerName);
  if (current !== null && target !== null) return current === target;
  const norm = (s: string) =>
    s
      .toLocaleLowerCase('tr')
      .replace(/marketplace|kargo|lojistik/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  return norm(currentCompany) !== '' && norm(currentCompany) === norm(providerName);
}
