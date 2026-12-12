// Reçete satırı yardımcıları — Excel'deki "ölçü1" mantığı (sunucu + arayüz)
import type { ItemType, Material, RecipeItem, Unit } from "./types.ts";

const NUM = String.raw`\d+(?:[.,]\d+)?`;
const toNum = (s: string) => parseFloat(s.replace(/\./g, (m, i, all) => (all.includes(",") ? "" : m)).replace(",", "."));

/** "67,1*29,8" → m² (en, boy) · "114,5" → metre (boy) · "" → adet */
export function parseOlcu(text: string | null | undefined): { unit: Unit; en: number | null; boy: number | null } | null {
  const t = (text ?? "").trim().replace(/\s/g, "").replace(/[xX×]/g, "*");
  if (!t) return { unit: "adet", en: null, boy: null };
  let m = t.match(new RegExp(`^(${NUM})\\*(${NUM})$`));
  if (m) return { unit: "m2", en: toNum(m[1]), boy: toNum(m[2]) };
  m = t.match(new RegExp(`^(${NUM})$`));
  if (m) return { unit: "m", en: null, boy: toNum(m[1]) };
  return null;
}

const fmt = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 2, useGrouping: false });

export function formatOlcu(it: Pick<RecipeItem, "unit" | "en" | "boy">): string {
  if (it.unit === "m2" && it.en && it.boy) return `${fmt(it.en)}*${fmt(it.boy)}`;
  if (it.unit === "m" && it.boy) return fmt(it.boy);
  return "";
}

const fold = (s: string) => s.toLocaleUpperCase("tr-TR");

/** Ad, birim ve bağlantılardan kalem tipini çıkarır (hırdavat/koli/diğer korunur). */
export function inferType(it: Pick<RecipeItem, "name" | "unit" | "koli_code" | "type">): ItemType {
  const n = fold(it.name);
  if (it.koli_code || /KOL[İI]/.test(n)) return "koli";
  if (n.includes("HIRDAVAT")) return "hirdavat";
  if (/PAKETLEME|İŞÇİLİK|ISCILIK|İADE|IADE/.test(n)) return "diger";
  if (it.unit === "m2") return "parca";
  if (it.unit === "m") return "metal";
  return it.type === "parca" || it.type === "metal" ? "diger" : it.type;
}

const words = (s: string) => fold(s).split(/[\s()]+/).filter((w) => w.length >= 3);

/** Kalem adı + birim + Excel fiyatından hammadde bulur.
 *  1) aynı fiyat + ad eşleşmesi  2) tek aynı fiyatlı aday  3) ad eşleşmesi (fiyat güncellenmiş olabilir)
 *  4) m² levha ve adında arkalık yoksa → Suntalem */
export function matchMaterial(name: string, unit: RecipeItem["unit"], price: number | null, materials: Material[],
  bantMaterialId: number | null): Material | undefined {
  const pool = materials.filter((m) => m.unit === unit && m.id !== bantMaterialId);
  const nw = words(name);
  const nameHit = (m: Material) => words(m.name).some((w) => nw.includes(w));
  const same = price != null ? pool.filter((m) => Math.abs(m.price - price) < 0.011) : [];
  return same.find(nameHit)
    ?? (same.length === 1 ? same[0] : undefined)
    ?? pool.find(nameHit)
    ?? (unit === "m2" && !nw.some((w) => w.startsWith("ARKALIK")) ? pool.find((m) => fold(m.name).startsWith("SUNTA")) : undefined);
}

/** Excel'den kopyalanan TSV satırlarını reçete kalemlerine çevirir.
 *  Beklenen sütunlar (Remaks maliyet Excel'i): Kalem | ölçü1 | en | boy | m² | BANT | adet | fiyat | bant fiyatı | … | TOPLAM
 *  Daha kısa kopyalarda (ör. sadece Kalem | ölçü | adet | fiyat) da çalışır. */
export function parsePasted(text: string, materials: Material[], koliCodes: Set<string>, bantMaterialId: number | null):
  { items: RecipeItem[]; skipped: string[] } {
  const items: RecipeItem[] = [];
  const skipped: string[] = [];
  const num = (s: string | undefined): number | null => {
    if (s == null) return null;
    const c = s.replace(/TL|₺|%|\s/gi, "");
    if (!c || !/\d/.test(c)) return null;
    const n = Number(c.includes(",") ? c.replace(/\./g, "").replace(",", ".") : c);
    return isFinite(n) ? n : null;
  };
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const c = raw.split("\t").map((x) => x.trim());
    const name = c[0];
    if (!name || /^(TOPLAM|GENEL TOPLAM|ÖLÇÜ1|ölçü1|KALEM)$/i.test(name) || /^\d+%$/.test(name)) { skipped.push(raw.slice(0, 60)); continue; }
    if (/İŞLETME|KAAR|KARI/i.test(fold(name))) { skipped.push(`${name} (kâr satırı atlandı)`); continue; }
    const olcu = c[1] ?? "";
    let adet: number | null, price: number | null, bant: number | null, excelQty: number | null = null;
    if (c.length >= 8) { adet = num(c[6]); price = num(c[7]); bant = num(c[5]); excelQty = num(c[4]); }
    else { adet = num(c[2]); price = num(c[3]); bant = num(c[4]); }
    let p = parseOlcu(olcu);
    if (!p) p = { unit: "adet", en: null, boy: null };
    // metre kalemlerde Excel'in hesapladığı parça başı metreyi esas al (tel gibi mm girilen satırlar: 350 → 0,350 m)
    if (p.unit === "m" && excelQty != null && excelQty > 0 && p.boy != null && Math.abs(p.boy / 100 - excelQty) > 0.0005) {
      p = { unit: "m", en: null, boy: Math.round(excelQty * 100 * 1000) / 1000 };
    }
    // "1049- KOLİ" → tek koli kodu bağlanır; "1009-1010 - KOLİ" gibi çoklu kodda Excel'deki toplam fiyat kullanılır
    const codes = fold(name).match(/\d{3,5}/g) ?? [];
    const koli = /KOL[İI]/.test(fold(name)) && codes.length === 1 && koliCodes.has(codes[0]) ? codes[0] : null;
    const it: RecipeItem = {
      name: name.slice(0, 120), type: "parca", material_id: null, unit: koli ? "adet" : p.unit, en: p.en, boy: p.boy, miktar: null,
      adet: adet && adet > 0 ? adet : 1, unit_price: price ?? 0, bant_m: 0, koli_code: koli,
    };
    if (bant && bant > 0 && bantMaterialId != null) it.bant_m = Math.round(bant * it.adet * 1000) / 1000;
    it.type = inferType(it);
    if (!koli && it.unit !== "adet") {
      const m = matchMaterial(name, it.unit, price, materials, bantMaterialId);
      if (m) it.material_id = m.id;
    }
    items.push(it);
  }
  return { items, skipped };
}
