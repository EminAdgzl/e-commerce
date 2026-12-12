// Maliyet ve fiyat hesap motoru — sunucu ve arayüz aynı kodu kullanır.
import type {
  BaremRule, CostBreakdown, Koli, Marketplace, Material, ModelCostInput, PriceInput, PriceResult,
  RecipeItem, Rounding, Settings, Tariff,
} from "./types.ts";

export const r2 = (n: number) => Math.round(n * 100) / 100;

// ---------------- MALİYET ----------------

export function itemQty(it: RecipeItem): number {
  const adet = it.adet || 0;
  if (it.unit === "m2") {
    if (it.en && it.boy) return (it.en * it.boy) / 10000 * adet;
    return (it.miktar ?? 0) * adet;
  }
  if (it.unit === "m") {
    if (it.boy) return (it.boy / 100) * adet;
    return (it.miktar ?? 0) * adet;
  }
  return adet;
}

export function itemUnitPrice(it: RecipeItem, materials: Map<number, Material>, koli: Map<string, Koli>): number {
  if (it.material_id != null) {
    const m = materials.get(it.material_id);
    if (m) return m.price;
  }
  if (it.type === "koli" && it.koli_code) {
    const k = koli.get(it.koli_code);
    if (k && k.price != null) return k.price;
  }
  return it.unit_price || 0;
}

export function itemTotal(it: RecipeItem, materials: Map<number, Material>, koli: Map<string, Koli>,
  bantPrice: number): number {
  return itemQty(it) * itemUnitPrice(it, materials, koli) + (it.bant_m || 0) * bantPrice;
}

export function computeCost(model: ModelCostInput, materials: Map<number, Material>, koli: Map<string, Koli>,
  s: Settings): CostBreakdown {
  const eksikler: string[] = [];
  const bant = s.bant_material_id != null ? materials.get(s.bant_material_id)?.price ?? 0 : 0;
  let malzeme = 0, hirdavat = 0, koliT = 0;
  if (model.kind === "fason") {
    if (model.alis_fiyati == null || model.alis_fiyati <= 0) eksikler.push("Fason alış fiyatı girilmedi");
    malzeme = model.alis_fiyati ?? 0;
  }
  for (const it of model.items) {
    const t = itemTotal(it, materials, koli, bant);
    if (it.type === "hirdavat") hirdavat += t;
    else if (it.type === "koli") koliT += t;
    else malzeme += t;
  }
  if (model.kind === "uretim") {
    if (model.items.length === 0) eksikler.push("Reçete boş");
    if (!model.items.some((i) => i.type === "hirdavat") || hirdavat === 0) eksikler.push("Hırdavat 0 TL");
    if (!model.items.some((i) => i.type === "koli") || koliT === 0) eksikler.push("Koli fiyatı yok");
  }
  const ara = malzeme + hirdavat + koliT;
  const pakO = model.paketleme_orani ?? (model.kind === "fason" ? 0 : s.paketleme_orani);
  const iadeO = model.iade_orani ?? s.iade_orani;
  const paketleme = ara * pakO;
  const iade = ara * iadeO;
  return {
    malzeme: r2(malzeme), hirdavat: r2(hirdavat), koli: r2(koliT), ara_toplam: r2(ara),
    paketleme: r2(paketleme), iade: r2(iade), maliyet: r2(ara + paketleme + iade), eksikler,
  };
}

/** "220*1740*95" (mm) → desi (cm³ / 3000) */
export function desiFromDims(dims: string | null | undefined): number | null {
  if (!dims) return null;
  const n = (dims.match(/\d+(?:[.,]\d+)?/g) ?? []).map((x) => parseFloat(x.replace(",", ".")));
  if (n.length !== 3) return null;
  return Math.round((n[0] * n[1] * n[2]) / 1000 / 3000 * 100) / 100;
}

// ---------------- KARGO ----------------

/** Tek paketin tarife fiyatı (KDV hariç). Tarife yoksa null. */
export function tariffPrice(t: Tariff | undefined, carrier: string, desi: number): number | null {
  if (!t) return null;
  const tab = t.carriers[carrier];
  if (!tab) return null;
  const key = Math.max(0, Math.ceil(desi - 1e-9));
  let p: number | undefined = tab[String(key)];
  if (p == null) {
    const keys = Object.keys(tab).map(Number).sort((a, b) => a - b);
    const max = keys[keys.length - 1];
    const ustu = t.desi_ustu[carrier];
    if (key > max && ustu != null) p = tab[String(max)] + (key - max) * ustu;
    else return null;
  }
  return t.kdv_dahil ? p / 1.2 : p;
}

export function baremFor(rules: BaremRule[], price: number, packages: number[]): BaremRule | null {
  if (packages.length !== 1) return null; // barem tek paketli siparişte uygulanır
  for (const r of rules) {
    if (price >= r.min && price <= r.max && (r.max_desi == null || packages[0] <= r.max_desi)) return r;
  }
  return null;
}

export function cargoCost(mp: Marketplace, t: Tariff | undefined, price: number, packages: number[]):
  { kargo: number | null; barem: BaremRule | null } {
  let total = 0;
  for (const d of packages) {
    const p = tariffPrice(t, mp.carrier, d);
    if (p == null) return { kargo: null, barem: null };
    total += p;
  }
  const b = baremFor(mp.barem, price, packages);
  if (b) total = b.mode === "sabit" ? b.amount : Math.max(0, total - b.amount);
  return { kargo: total, barem: b };
}

// ---------------- FİYAT ----------------

function gf(s: Settings) {
  return s.gider_kdv_indirilir ? 1 : 1 + s.gider_kdv;
}

function commRate(mp: Marketplace, commission: number, s: Settings) {
  const c = commission / 100;
  return mp.commission_vat_included ? c / (1 + s.gider_kdv) : c;
}

/** Verilen KDV dahil satış fiyatında kâr dökümü. */
export function evaluate(price: number, inp: PriceInput, mp: Marketplace, t: Tariff | undefined,
  s: Settings): PriceResult {
  const uyarilar: string[] = [];
  const net = price / (1 + s.satis_kdv);
  const g = gf(s);
  const { kargo, barem } = cargoCost(mp, t, price, inp.packages);
  if (kargo == null) uyarilar.push(`Kargo tarifesi bulunamadı (${mp.carrier}, ${inp.packages.join("+")} desi)`);
  if (inp.packages.length === 0) uyarilar.push("Desi girilmedi");
  const komisyon = price * commRate(mp, inp.commission, s) * g;
  const kargoE = (kargo ?? 0) * g;
  const hizmet = (mp.service_fee + price * mp.service_fee_pct / 100) * g;
  const stopaj = net * s.stopaj;
  const netKar = net - inp.cost - komisyon - kargoE - hizmet - stopaj;
  return {
    price: r2(price), net_satis: r2(net), satis_kdv: r2(price - net), komisyon: r2(komisyon), kargo: r2(kargoE),
    kargo_barem: !!barem, hizmet: r2(hizmet), stopaj: r2(stopaj), maliyet: r2(inp.cost), net_kar: r2(netKar),
    marj: net > 0 ? netKar / net : 0, uyarilar,
  };
}

/** Sabit kargo ile hedef marjı veren fiyat (kapalı form). */
function solve(cost: number, cargoHaric: number, inp: PriceInput, mp: Marketplace, s: Settings, m: number) {
  const g = gf(s);
  const A = (1 - s.stopaj - m) / (1 + s.satis_kdv) - g * (commRate(mp, inp.commission, s) + mp.service_fee_pct / 100);
  const B = cost + g * (cargoHaric + mp.service_fee);
  return A > 0 ? B / A : null;
}

export function roundPrice(p: number, mode: Rounding): number {
  if (mode === "yok") return Math.ceil(p * 100 - 1e-6) / 100;
  if (mode === "tam") return Math.ceil(p - 1e-9);
  if (mode === "90") { const b = Math.floor(p); return b + 0.9 >= p - 1e-9 ? b + 0.9 : b + 1.9; }
  // "990": ...9,90
  const base = Math.floor(p / 10) * 10 + 9.9;
  return r2(base >= p - 1e-9 ? base : base + 10);
}

export interface Recommendation {
  ham: number | null; // yuvarlamasız
  fiyat: number | null; // önerilen (yuvarlanmış)
  sonuc: PriceResult | null;
  barem_uyarisi: string | null;
  hedef: number;
}

/** Hedef marjı sağlayan en düşük satış fiyatı (barem kademeleri dahil). */
export function recommend(inp: PriceInput, mp: Marketplace, t: Tariff | undefined, s: Settings,
  target?: number): Recommendation {
  const m = target ?? mp.hedef_marj ?? s.hedef_marj;
  const candidates: number[] = [];
  // 1) tarife kargosu ile
  let tariffTotal = 0, ok = true;
  for (const d of inp.packages) {
    const p = tariffPrice(t, mp.carrier, d);
    if (p == null) { ok = false; break; }
    tariffTotal += p;
  }
  if (!ok) return { ham: null, fiyat: null, sonuc: null, barem_uyarisi: null, hedef: m };
  const s0 = solve(inp.cost, tariffTotal, inp, mp, s, m);
  if (s0 != null && !baremFor(mp.barem, s0, inp.packages)) candidates.push(s0);
  // 2) her barem kademesi için
  if (inp.packages.length === 1) {
    for (const r of mp.barem) {
      if (r.max_desi != null && inp.packages[0] > r.max_desi) continue;
      const k = r.mode === "sabit" ? r.amount : Math.max(0, tariffTotal - r.amount);
      const sr = solve(inp.cost, k, inp, mp, s, m);
      if (sr != null) {
        if (sr >= r.min && sr <= r.max) candidates.push(sr);
        else if (sr < r.min) candidates.push(r.min); // kademenin altında kalıyorsa alt sınırda zaten hedefi aşar
      }
    }
  }
  // tarife çözümü bir barem aralığına düştüyse ve o kademede çözüm yoksa, aralığın üstü de aday
  if (s0 != null) {
    const b = baremFor(mp.barem, s0, inp.packages);
    if (b) candidates.push(Math.max(s0, b.max + 0.01));
  }
  const valid = candidates
    .filter((c) => c > 0)
    .map((c) => ({ c, r: evaluate(c, inp, mp, t, s) }))
    .filter((x) => x.r.marj >= m - 1e-6)
    .sort((a, b) => a.c - b.c);
  if (!valid.length) return { ham: null, fiyat: null, sonuc: null, barem_uyarisi: null, hedef: m };
  const ham = valid[0].c;
  // yuvarlama: yukarı yuvarla; barem sınırını aşıyorsa sınırın altında kalan yuvarlamayı dene
  let fiyat = roundPrice(ham, s.yuvarlama);
  let sonuc = evaluate(fiyat, inp, mp, t, s);
  if (sonuc.marj < m - 1e-6) {
    // yuvarlama barem dışına taşıdı: tarife kargolu çözümü kullan
    const alt = valid.map((v) => roundPrice(v.c, s.yuvarlama)).map((f) => ({ f, r: evaluate(f, inp, mp, t, s) }))
      .filter((x) => x.r.marj >= m - 1e-6).sort((a, b) => a.f - b.f)[0];
    if (alt) { fiyat = alt.f; sonuc = alt.r; }
  }
  return { ham: r2(ham), fiyat, sonuc, barem_uyarisi: baremHint(fiyat, inp, mp, t, s), hedef: m };
}

/** Fiyat bir barem üst sınırının biraz üzerindeyse, sınırın altına çekmenin etkisini söyler. */
export function baremHint(price: number, inp: PriceInput, mp: Marketplace, t: Tariff | undefined,
  s: Settings): string | null {
  if (inp.packages.length !== 1) return null;
  for (const r of mp.barem) {
    if (price > r.max && price <= r.max * 1.15 && (r.max_desi == null || inp.packages[0] <= r.max_desi)) {
      const at = Math.floor(r.max * 100) / 100;
      const a = evaluate(price, inp, mp, t, s);
      const b = evaluate(at, inp, mp, t, s);
      const diff = r2(b.net_kar - a.net_kar);
      return `Fiyatı ${fmtTL(at)}'ye çekerseniz barem kargosu uygulanır; net kâr ${diff >= 0 ? "+" : ""}${fmtTL(diff)} değişir.`;
    }
  }
  return null;
}

export function fmtTL(n: number | null | undefined): string {
  if (n == null || !isFinite(n)) return "—";
  return n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ₺";
}

export function fmtPct(n: number | null | undefined, digits = 1): string {
  if (n == null || !isFinite(n)) return "—";
  return "%" + (n * 100).toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
