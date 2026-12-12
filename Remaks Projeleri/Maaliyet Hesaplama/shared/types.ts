// Ortak tipler (sunucu + arayüz)

export type Role = "superadmin" | "yonetici" | "personel";
export type Unit = "m2" | "m" | "adet";
export type ItemType = "parca" | "metal" | "hirdavat" | "koli" | "diger";
export type Rounding = "yok" | "tam" | "90" | "990";

export interface Material {
  id: number;
  name: string;
  unit: Unit;
  price: number; // KDV hariç birim fiyat
  category: string;
  updated_at: string;
}

export interface Koli {
  code: string;
  name: string | null;
  dims_mm: string | null;
  desi: number | null;
  price: number | null;
}

export interface RecipeItem {
  id?: number;
  name: string;
  type: ItemType;
  material_id: number | null; // bağlıysa fiyat hammaddeden gelir
  unit: Unit;
  en: number | null; // cm
  boy: number | null; // cm
  miktar: number | null; // ölçü yoksa parça başı miktar (m² / m)
  adet: number;
  unit_price: number; // hammadde bağlı değilse kullanılır
  bant_m: number; // toplam bant metresi
  koli_code: string | null; // koli ise Kutsal listesinden fiyat
  sort?: number;
}

export interface Settings {
  paketleme_orani: number; // 0.20
  iade_orani: number; // 0.05
  hedef_marj: number; // 0.20  (net kâr / KDV hariç satış)
  satis_kdv: number; // 0.10
  gider_kdv: number; // 0.20
  gider_kdv_indirilir: boolean;
  stopaj: number; // 0.01
  yuvarlama: Rounding;
  bant_material_id: number | null;
}

export interface BaremRule {
  min: number; // KDV dahil sepet tutarı
  max: number;
  mode: "sabit" | "indirim"; // sabit: kargo = tutar; indirim: kargo = tarife - tutar
  amount: number; // KDV hariç TL
  max_desi: number | null;
  note: string;
}

export interface Marketplace {
  id: number;
  code: string;
  name: string;
  active: boolean;
  commission_default: number; // %
  commission_vat_included: boolean; // komisyon tutarı KDV dahil mi
  service_fee: number; // sipariş başı sabit, KDV hariç TL
  service_fee_pct: number; // satış fiyatı üzerinden %, KDV hariç
  carrier: string;
  barem: BaremRule[];
  hedef_marj: number | null; // null → genel ayar
  notes: string;
}

export interface Tariff {
  kdv_dahil: boolean;
  carriers: Record<string, Record<string, number>>; // firma → desi → fiyat
  desi_ustu: Record<string, number>; // tablonun üstünde her desi için ek
  kaynak?: string;
}

export interface ModelCostInput {
  kind: "uretim" | "fason";
  alis_fiyati: number | null;
  paketleme_orani: number | null; // null → genel ayar
  iade_orani: number | null;
  items: RecipeItem[];
}

export interface CostBreakdown {
  malzeme: number; // parça + metal + diğer
  hirdavat: number;
  koli: number;
  ara_toplam: number;
  paketleme: number;
  iade: number;
  maliyet: number; // KDV hariç, kâr içermez
  eksikler: string[];
}

export interface PriceInput {
  cost: number; // KDV hariç maliyet
  commission: number; // %
  packages: number[]; // her paketin desisi
}

export interface PriceResult {
  price: number; // KDV dahil satış fiyatı
  net_satis: number; // KDV hariç
  satis_kdv: number;
  komisyon: number; // gider etkisi (KDV hariç ya da dahil, ayara göre)
  kargo: number;
  kargo_barem: boolean;
  hizmet: number;
  stopaj: number;
  maliyet: number;
  net_kar: number;
  marj: number; // net kâr / net satış
  uyarilar: string[];
}
