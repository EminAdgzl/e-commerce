// Excel: ürün + reçete içe/dışa aktarma (aynı şablon her iki yönde kullanılır)
import ExcelJS from "exceljs";
import { db, tx, audit, getItems, getMarketplaces } from "./db.ts";
import type { ModelSummary, ModelRow } from "./calc.ts";
import { loadCtx, summarize } from "./calc.ts";
import type { ItemType, Marketplace, RecipeItem, Unit } from "../shared/types.ts";
import { formatOlcu, inferType, parseOlcu } from "../shared/recipe.ts";

const MONEY = '#,##0.00 "₺"';
const HEAD_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF141414" } };
const CALC_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF6B7280" } };
const GOLD = "FFD6B658";

const TYPE_LABEL: Record<ItemType, string> = { parca: "Levha", metal: "Metal", hirdavat: "Hırdavat", koli: "Koli", diger: "Diğer" };

function productCols(mps: Marketplace[]) {
  return [
    { key: "kod", header: "Kod", width: 9 },
    { key: "ad", header: "Ürün adı *", width: 42 },
    { key: "kategori", header: "Kategori", width: 22 },
    { key: "tur", header: "Tür (Üretim/Fason)", width: 12 },
    { key: "alis", header: "Alış fiyatı (fason)", width: 13 },
    { key: "desi", header: "Desi (koliler + ile)", width: 14 },
    { key: "hedef", header: "Hedef marj %", width: 10 },
    { key: "paketleme", header: "Paketleme %", width: 10 },
    { key: "iade", header: "İade %", width: 8 },
    ...mps.flatMap((m) => [
      { key: `fiyat_${m.code}`, header: `${m.name} satış fiyatı`, width: 13 },
      { key: `kom_${m.code}`, header: `${m.name} komisyon %`, width: 11 },
    ]),
    { key: "notlar", header: "Notlar", width: 30 },
  ];
}
const H = {
  olcu: "Ölçü cm (67,1*29,8 / 114,5)",
  bant: "Bant m (parça başı)",
  tip: "Tip (boş = otomatik)",
  miktar: "Miktar (ölçü yoksa)",
};
const RECIPE_COLS = [
  { key: "kod", header: "Ürün kodu", width: 10 },
  { key: "urun", header: "Ürün adı", width: 34 },
  { key: "kalem", header: "Kalem *", width: 24 },
  { key: "olcu", header: H.olcu, width: 16 },
  { key: "adet", header: "Adet", width: 7 },
  { key: "hammadde", header: "Hammadde", width: 22 },
  { key: "fiyat", header: "Birim fiyat", width: 11 },
  { key: "bant", header: H.bant, width: 11 },
  { key: "koli", header: "Koli kodu", width: 10 },
  { key: "miktar", header: H.miktar, width: 11 },
  { key: "tip", header: H.tip, width: 14 },
];

function styleHead(ws: ExcelJS.Worksheet, calcFrom?: number) {
  const r = ws.getRow(1);
  r.height = 34;
  r.eachCell((c, i) => {
    c.font = { bold: true, color: { argb: calcFrom && i >= calcFrom ? "FFFFFFFF" : GOLD } };
    c.fill = calcFrom && i >= calcFrom ? CALC_FILL : HEAD_FILL;
    c.alignment = { vertical: "middle", wrapText: true };
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
}

export async function buildWorkbook(opts: { template: boolean }): Promise<Buffer> {
  const mps = getMarketplaces().filter((m) => m.active);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Remaks Maliyet Sistemi";

  // --- Açıklama
  const info = wb.addWorksheet("Açıklama");
  info.columns = [{ width: 110 }];
  const lines = [
    "REMAKS MALİYET — ÜRÜN YÜKLEME ŞABLONU",
    "",
    "1) 'Ürünler' sayfasına her ürün için bir satır girin. Sadece 'Ürün adı' zorunludur.",
    "   • Kod boşsa yeni ürün oluşturulur. Kod veya aynı ürün adı sistemde varsa o ürün GÜNCELLENİR.",
    "   • Desi: tek koli için 15, çok koli için 12+8 yazın.",
    "   • Yüzdeler 20 veya %20 biçiminde yazılabilir. Boş bırakılan oranlar genel ayardan gelir.",
    "   • Satış fiyatı: o pazaryerindeki mevcut satış fiyatınız (KDV dahil). Kâr/zarar raporları bununla hesaplanır.",
    "",
    "2) 'Reçete' sayfasına her kalem için bir satır girin. Ürünü 'Ürün kodu' veya 'Ürün adı' ile belirtin.",
    "   • Reçete sayfasında satırı olan ürünlerin reçetesi TAMAMEN yenisiyle değiştirilir; satırı olmayanlarınki aynen kalır.",
    "   • Maliyet Excel'inizdeki gibi: Ölçü 67,1*29,8 → m² (levha) · 114,5 → metre (profil) · boş → adet (hırdavat, koli).",
    "   • Bant: parça başına metre (Excel'deki BANT sütunu). Adet ile çarpılır.",
    "   • Hammadde: 'Hammaddeler' sayfasındaki adı yazın; fiyatı oradan gelir. Koli: 'Koliler' sayfasındaki kodu yazın.",
    "   • Tip boş bırakılırsa otomatik bulunur (HIRDAVAT, KOLİ adlı satırlar; ölçülüler levha/metal).",
    "   • Hammadde veya koli yazılan kalemin fiyatı listeden gelir (Birim fiyat boş bırakılabilir).",
    "",
    "3) Sistemde: Ürünler → Excel'den yükle → dosyayı seçin → önizlemeyi kontrol edin → Uygula.",
    "   Hatalı satır varsa hiçbir şey kaydedilmez; hatalar satır numarasıyla gösterilir.",
    "",
    "Gri başlıklı sütunlar (hesaplanan) sadece bilgi içindir, yüklemede dikkate alınmaz.",
  ];
  lines.forEach((l, i) => { const c = info.getCell(i + 1, 1); c.value = l; if (i === 0) c.font = { bold: true, size: 14 }; });

  // --- Ürünler
  const ws = wb.addWorksheet("Ürünler");
  const cols = productCols(mps);
  const calcCols = [{ key: "c_maliyet", header: "Maliyet (hesaplanan)", width: 13 },
    ...mps.map((m) => ({ key: `c_on_${m.code}`, header: `${m.name} önerilen (hesaplanan)`, width: 14 }))];
  ws.columns = opts.template ? cols : [...cols, ...calcCols];
  const pct = (v: number | null) => (v == null ? null : Math.round(v * 10000) / 100);

  const rs = wb.addWorksheet("Reçete");
  rs.columns = RECIPE_COLS;

  const mats = new Map((db.prepare("SELECT id, name FROM materials").all() as { id: number; name: string }[]).map((m) => [m.id, m.name]));

  if (opts.template) {
    ws.addRow({ ad: "Örnek 5 Raflı Kitaplık - Beyaz", kategori: "Kitaplık", tur: "Üretim", desi: "18", hedef: 20,
      [`fiyat_${mps[0]?.code}`]: 1499.9, notlar: "Bu örnek satırı silebilirsiniz" });
    const sunta = (db.prepare("SELECT name FROM materials WHERE name LIKE 'Suntalem%' LIMIT 1").get() as { name: string } | undefined)?.name ?? "";
    const koli = (db.prepare("SELECT code FROM koli ORDER BY code LIMIT 1").get() as { code: string } | undefined)?.code ?? "";
    for (const r of [
      { urun: "Örnek 5 Raflı Kitaplık - Beyaz", kalem: "YAN", olcu: "180*30", adet: 2, hammadde: sunta, bant: 1.8 },
      { urun: "Örnek 5 Raflı Kitaplık - Beyaz", kalem: "RAF", olcu: "76,4*29,8", adet: 5, hammadde: sunta, bant: 0.76 },
      { urun: "Örnek 5 Raflı Kitaplık - Beyaz", kalem: "HIRDAVAT", adet: 1, fiyat: 18.5 },
      { urun: "Örnek 5 Raflı Kitaplık - Beyaz", kalem: "KOLİ", adet: 1, koli },
    ]) rs.addRow(r);
  } else {
    const ctx = loadCtx();
    const models = db.prepare("SELECT * FROM models WHERE active=1 ORDER BY category, name").all() as unknown as ModelRow[];
    for (const m of models) {
      const items = getItems(m.id);
      const s: ModelSummary = summarize(ctx, { ...m }, items, []);
      const prices = JSON.parse(m.prices || "{}"), comms = JSON.parse(m.commissions || "{}");
      const row: Record<string, unknown> = {
        kod: m.code, ad: m.name, kategori: m.category, tur: m.kind === "fason" ? "Fason" : "Üretim", alis: m.alis_fiyati,
        desi: (JSON.parse(m.packages) as number[]).join("+"), hedef: pct(m.hedef_marj), paketleme: pct(m.paketleme_orani),
        iade: pct(m.iade_orani), notlar: m.notes, c_maliyet: s.maliyet.maliyet,
      };
      for (const mp of mps) {
        row[`fiyat_${mp.code}`] = prices[mp.code] ?? null;
        row[`kom_${mp.code}`] = comms[mp.code] ?? null;
        row[`c_on_${mp.code}`] = s.mp[mp.code]?.onerilen ?? null;
      }
      ws.addRow(row);
      for (const it of items) {
        rs.addRow({ kod: m.code, urun: m.name, kalem: it.name, olcu: formatOlcu(it) || null, adet: it.adet,
          hammadde: it.material_id ? mats.get(it.material_id) : null, fiyat: it.material_id || it.koli_code ? null : it.unit_price,
          bant: it.bant_m ? Math.round((it.adet ? it.bant_m / it.adet : it.bant_m) * 1e6) / 1e6 : null, koli: it.koli_code,
          miktar: !formatOlcu(it) && it.unit !== "adet" ? it.miktar : null, tip: TYPE_LABEL[it.type] });
      }
    }
  }
  styleHead(ws, opts.template ? undefined : cols.length + 1);
  styleHead(rs);
  ws.columns.forEach((c) => { if (String(c.key).startsWith("fiyat_") || c.key === "alis" || String(c.key).startsWith("c_")) c.numFmt = MONEY; });

  // --- referans sayfaları
  const ms = wb.addWorksheet("Hammaddeler");
  ms.columns = [{ header: "Hammadde (reçetede bu adı yazın)", key: "name", width: 36 }, { header: "Birim", key: "unit", width: 8 },
    { header: "Fiyat (KDV hariç)", key: "price", width: 14, style: { numFmt: MONEY } }, { header: "Kategori", key: "category", width: 16 }];
  for (const m of db.prepare("SELECT name, unit, price, category FROM materials ORDER BY category, name").all()) ms.addRow(m as Record<string, unknown>);
  styleHead(ms);
  const ks = wb.addWorksheet("Koliler");
  ks.columns = [{ header: "Koli kodu", key: "code", width: 10 }, { header: "Ad", key: "name", width: 36 }, { header: "Ölçü (mm)", key: "dims_mm", width: 18 },
    { header: "Desi", key: "desi", width: 8 }, { header: "Fiyat", key: "price", width: 12, style: { numFmt: MONEY } }];
  for (const k of db.prepare("SELECT code, name, dims_mm, desi, price FROM koli ORDER BY code").all()) ks.addRow(k as Record<string, unknown>);
  styleHead(ks);

  wb.views = [{ x: 0, y: 0, width: 10000, height: 20000, firstSheet: 0, activeTab: 1, visibility: "visible" }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ------------------------------------------------------------------ İÇE AKTARMA

export interface ImportIssue { sayfa: string; satir: number; mesaj: string }
export interface ImportResult {
  uygulandi: boolean;
  yeni: number;
  guncellenen: number;
  recete_urun: number;
  recete_kalem: number;
  hatalar: ImportIssue[];
  uyarilar: ImportIssue[];
  ornek: { satir: number; islem: "yeni" | "güncelle"; kod: string | null; ad: string; kategori: string; kalem: number | null }[];
}

function cellVal(v: ExcelJS.CellValue): unknown {
  if (v == null) return null;
  if (typeof v === "object") {
    if ("result" in v) return (v as ExcelJS.CellFormulaValue).result ?? null;
    if ("richText" in v) return (v as ExcelJS.CellRichTextValue).richText.map((t) => t.text).join("");
    if ("text" in v) return (v as ExcelJS.CellHyperlinkValue).text;
    if (v instanceof Date) return v.toISOString();
  }
  return v;
}
const norm = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/[*()%]/g, "").replace(/\s+/g, " ").trim();

function sheetRows(ws: ExcelJS.Worksheet): { headers: string[]; rows: { n: number; get: (h: string) => unknown }[] } {
  const headers: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (c, i) => { headers[i] = norm(String(cellVal(c.value) ?? "")); });
  const rows: { n: number; get: (h: string) => unknown }[] = [];
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (n === 1) return;
    const vals: unknown[] = [];
    row.eachCell({ includeEmpty: true }, (c, i) => { vals[i] = cellVal(c.value); });
    if (!vals.some((v) => v != null && String(v).trim() !== "")) return;
    rows.push({ n, get: (h: string) => { const i = headers.indexOf(norm(h)); return i >= 0 ? vals[i] ?? null : null; } });
  });
  return { headers, rows };
}

const text = (v: unknown) => (v == null ? "" : String(v).trim());
function numOrNull(v: unknown, issue: (m: string) => void, name: string): number | null {
  if (v == null || text(v) === "") return null;
  if (typeof v === "number") return v;
  const s = text(v).replace(/[₺%\s]/g, "");
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  if (!isFinite(n)) { issue(`${name} sayı değil: "${text(v)}"`); return null; }
  return n;
}
/** 20 → 0.20 ; 0.2 → 0.20 */
const ratio = (n: number | null) => (n == null ? null : n > 1 ? n / 100 : n);

const TYPE_MAP: Record<string, ItemType> = { levha: "parca", parca: "parca", parça: "parca", sunta: "parca", metal: "metal", profil: "metal",
  hırdavat: "hirdavat", hirdavat: "hirdavat", koli: "koli", diğer: "diger", diger: "diger", işçilik: "diger" };
const UNIT_MAP: Record<string, Unit> = { m2: "m2", "m²": "m2", metrekare: "m2", m: "m", metre: "m", mt: "m", adet: "adet", ad: "adet" };

export async function importWorkbook(buf: Buffer, apply: boolean, user: { id: number; username: string }): Promise<ImportResult> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw new Error("Dosya okunamadı. .xlsx biçiminde bir Excel dosyası seçin."); }
  const res: ImportResult = { uygulandi: false, yeni: 0, guncellenen: 0, recete_urun: 0, recete_kalem: 0, hatalar: [], uyarilar: [], ornek: [] };
  const ws = wb.getWorksheet("Ürünler");
  const rs = wb.getWorksheet("Reçete");
  if (!ws && !rs) throw new Error("'Ürünler' veya 'Reçete' sayfası bulunamadı. Sistemden indirdiğiniz şablonu kullanın.");

  const mps = getMarketplaces();
  const byCode = new Map((db.prepare("SELECT id, code, name FROM models").all() as { id: number; code: string; name: string }[]).map((m) => [m.code.toUpperCase(), m]));
  const byName = new Map([...byCode.values()].map((m) => [m.name.toLocaleLowerCase("tr-TR"), m]));
  const mats = new Map((db.prepare("SELECT id, name, unit FROM materials").all() as { id: number; name: string; unit: Unit }[]).map((m) => [m.name.toLocaleLowerCase("tr-TR"), m]));
  const kolis = new Set((db.prepare("SELECT code FROM koli").all() as { code: string }[]).map((k) => k.code));

  type P = { n: number; id: number | null; code: string | null; name: string; fields: Record<string, unknown> };
  const products: P[] = [];
  const seen = new Set<string>();

  for (const r of ws ? sheetRows(ws).rows : []) {
    const err = (m: string) => res.hatalar.push({ sayfa: "Ürünler", satir: r.n, mesaj: m });
    const name = text(r.get("Ürün adı"));
    if (!name) { err("Ürün adı boş"); continue; }
    if (name.length > 200) { err("Ürün adı çok uzun"); continue; }
    const code = text(r.get("Kod")).toUpperCase() || null;
    const key = (code ?? "") + "|" + name.toLocaleLowerCase("tr-TR");
    if (seen.has(key)) { err("Bu ürün dosyada iki kez var"); continue; }
    seen.add(key);
    const existing = (code && byCode.get(code)) || byName.get(name.toLocaleLowerCase("tr-TR")) || null;
    if (code && !byCode.get(code)) res.uyarilar.push({ sayfa: "Ürünler", satir: r.n, mesaj: `Kod ${code} sistemde yok; ${existing ? "ad ile eşleşti" : "yeni ürün olarak eklenecek (yeni kod verilir)"}` });
    const tur = text(r.get("Tür (Üretim/Fason)")).toLocaleLowerCase("tr-TR").includes("fason") ? "fason" : "uretim";
    const desiTxt = text(r.get("Desi (koliler + ile)"));
    const packages: number[] = [];
    if (desiTxt) for (const part of desiTxt.split(/[+;\/]/)) {
      const d = numOrNull(part, err, "Desi");
      if (d != null) { if (d <= 0 || d > 5000) err(`Desi geçersiz: ${part}`); else packages.push(d); }
    }
    const prices: Record<string, number> = {}, comms: Record<string, number> = {};
    for (const mp of mps) {
      const p = numOrNull(r.get(`${mp.name} satış fiyatı`), err, `${mp.name} satış fiyatı`);
      if (p != null && p > 0) prices[mp.code] = p;
      const c = numOrNull(r.get(`${mp.name} komisyon %`), err, `${mp.name} komisyon`);
      if (c != null && c > 0) comms[mp.code] = c < 1 ? c * 100 : c;
    }
    const alis = numOrNull(r.get("Alış fiyatı (fason)"), err, "Alış fiyatı");
    const fields = {
      category: text(r.get("Kategori")).slice(0, 80), kind: tur, alis_fiyati: alis,
      hedef_marj: ratio(numOrNull(r.get("Hedef marj %"), err, "Hedef marj")),
      paketleme_orani: ratio(numOrNull(r.get("Paketleme %"), err, "Paketleme")),
      iade_orani: ratio(numOrNull(r.get("İade %"), err, "İade")),
      packages, prices, comms, notes: text(r.get("Notlar")).slice(0, 2000),
    };
    products.push({ n: r.n, id: existing?.id ?? null, code: existing?.code ?? null, name, fields });
  }

  // reçete satırları: ürüne göre grupla
  const recipes = new Map<string, { items: RecipeItem[]; rows: number[] }>();
  const findProduct = (code: string, name: string) => {
    const p = products.find((x) => (code && x.code === code) || x.name.toLocaleLowerCase("tr-TR") === name.toLocaleLowerCase("tr-TR"));
    if (p) return "p:" + p.n;
    const m = (code && byCode.get(code)) || byName.get(name.toLocaleLowerCase("tr-TR"));
    return m ? "m:" + m.id : null;
  };
  const rsData = rs ? sheetRows(rs) : { headers: [] as string[], rows: [] };
  const newLayout = rsData.headers.includes(norm(H.olcu));
  for (const r of rsData.rows) {
    const err = (m: string) => res.hatalar.push({ sayfa: "Reçete", satir: r.n, mesaj: m });
    const code = text(r.get("Ürün kodu")).toUpperCase(), uname = text(r.get("Ürün adı"));
    if (!code && !uname) { err("Ürün kodu veya ürün adı yazılmalı"); continue; }
    const target = findProduct(code, uname);
    if (!target) { err(`Ürün bulunamadı: ${code || uname} (Ürünler sayfasında da yok)`); continue; }
    const kalem = text(r.get("Kalem"));
    if (!kalem) { err("Kalem adı boş"); continue; }
    const tipTxt = text(r.get(H.tip) ?? r.get("Tip (Levha/Metal/Hırdavat/Koli/Diğer)")).toLocaleLowerCase("tr-TR");
    const explicitType: ItemType | null = tipTxt ? (TYPE_MAP[tipTxt] ?? (err(`Tip anlaşılamadı: "${tipTxt}"`), null)) : null;
    const matName = text(r.get("Hammadde"));
    const mat = matName ? mats.get(matName.toLocaleLowerCase("tr-TR")) : undefined;
    if (matName && !mat) err(`Hammadde bulunamadı: "${matName}" (Hammaddeler sayfasındaki adı yazın)`);
    const koli = text(r.get("Koli kodu"));
    if (koli && !kolis.has(koli)) err(`Koli kodu bulunamadı: ${koli}`);
    const adet = numOrNull(r.get("Adet"), err, "Adet") ?? 1;
    let unit: Unit, en: number | null = null, boy: number | null = null, miktar: number | null = null, bant: number;
    if (newLayout) {
      const p = parseOlcu(text(r.get(H.olcu)));
      if (!p) err(`Ölçü anlaşılamadı: "${text(r.get(H.olcu))}" (ör. 67,1*29,8 veya 114,5)`);
      unit = p?.unit ?? "adet"; en = p?.en ?? null; boy = p?.boy ?? null;
      miktar = numOrNull(r.get(H.miktar), err, "Miktar");
      if (unit === "adet" && miktar && mat && mat.unit !== "adet") unit = mat.unit;
      bant = (numOrNull(r.get(H.bant), err, "Bant") ?? 0) * adet;
    } else {
      const birimTxt = text(r.get("Birim (m2/m/adet)")).toLocaleLowerCase("tr-TR");
      unit = UNIT_MAP[birimTxt] ?? mat?.unit ?? (explicitType === "metal" ? "m" : explicitType && explicitType !== "parca" ? "adet" : "m2");
      if (birimTxt && !UNIT_MAP[birimTxt]) err(`Birim anlaşılamadı: "${birimTxt}"`);
      en = numOrNull(r.get("En cm"), err, "En"); boy = numOrNull(r.get("Boy cm"), err, "Boy"); miktar = numOrNull(r.get("Miktar"), err, "Miktar");
      bant = numOrNull(r.get("Bant m"), err, "Bant") ?? 0;
    }
    if (mat && mat.unit !== unit) {
      if (unit === "adet") err(`"${kalem}": ${mat.name} ${mat.unit === "m2" ? "m²" : "metre"} ile hesaplanır, ölçü girilmeli`);
      else err(`"${kalem}": ölçü ${unit === "m2" ? "m²" : "metre"} ama ${mat.name} ${mat.unit === "m2" ? "m²" : mat.unit} birimli`);
    }
    const it: RecipeItem = {
      name: kalem.slice(0, 120), type: "parca", material_id: mat?.id ?? null, unit: koli && kolis.has(koli) ? "adet" : unit, en, boy, miktar,
      adet, unit_price: numOrNull(r.get("Birim fiyat"), err, "Birim fiyat") ?? 0,
      bant_m: Math.round(bant * 1e5) / 1e5, koli_code: koli && kolis.has(koli) ? koli : null,
    };
    it.type = explicitType ?? inferType(it);
    if (!it.material_id && !it.koli_code && !it.unit_price) res.uyarilar.push({ sayfa: "Reçete", satir: r.n, mesaj: `"${kalem}" için fiyat yok (0 TL)` });
    const g = recipes.get(target) ?? { items: [], rows: [] };
    g.items.push(it); g.rows.push(r.n);
    recipes.set(target, g);
  }

  for (const p of products) {
    res.ornek.push({ satir: p.n, islem: p.id ? "güncelle" : "yeni", kod: p.code, ad: p.name, kategori: String(p.fields.category ?? ""),
      kalem: recipes.get("p:" + p.n)?.items.length ?? (p.id ? recipes.get("m:" + p.id)?.items.length ?? null : null) });
    if (p.id) res.guncellenen++; else res.yeni++;
  }
  res.recete_urun = recipes.size;
  res.recete_kalem = [...recipes.values()].reduce((s, g) => s + g.items.length, 0);
  if (!apply || res.hatalar.length) return res;

  tx(() => {
    const idOf = new Map<number, number>(); // excel satırı → model id
    const insItem = db.prepare(`INSERT INTO recipe_items(model_id,sort,name,type,material_id,unit,en,boy,miktar,adet,unit_price,bant_m,koli_code)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const p of products) {
      const f = p.fields as { category: string; kind: string; alis_fiyati: number | null; hedef_marj: number | null; paketleme_orani: number | null;
        iade_orani: number | null; packages: number[]; prices: Record<string, number>; comms: Record<string, number>; notes: string };
      if (p.id) {
        db.prepare(`UPDATE models SET name=?,category=?,kind=?,alis_fiyati=?,hedef_marj=?,paketleme_orani=?,iade_orani=?,packages=?,prices=?,commissions=?,notes=?,
          active=1,updated_at=datetime('now','localtime'),updated_by=? WHERE id=?`).run(p.name, f.category, f.kind, f.alis_fiyati, f.hedef_marj,
          f.paketleme_orani, f.iade_orani, JSON.stringify(f.packages), JSON.stringify(f.prices), JSON.stringify(f.comms), f.notes, user.username, p.id);
        idOf.set(p.n, p.id);
      } else {
        const prefix = f.kind === "fason" ? "F" : "M";
        const last = db.prepare("SELECT code FROM models WHERE code LIKE ? ORDER BY code DESC LIMIT 1").get(prefix + "%") as { code: string } | undefined;
        const code = prefix + String((last ? parseInt(last.code.slice(1)) || 0 : 0) + 1).padStart(4, "0");
        const r = db.prepare(`INSERT INTO models(code,name,category,kind,alis_fiyati,hedef_marj,paketleme_orani,iade_orani,packages,prices,commissions,notes,source,updated_by)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'Excel yükleme',?)`).run(code, p.name, f.category, f.kind, f.alis_fiyati, f.hedef_marj, f.paketleme_orani,
          f.iade_orani, JSON.stringify(f.packages), JSON.stringify(f.prices), JSON.stringify(f.comms), f.notes, user.username);
        idOf.set(p.n, Number(r.lastInsertRowid));
      }
    }
    for (const [target, g] of recipes) {
      const mid = target.startsWith("p:") ? idOf.get(Number(target.slice(2)))! : Number(target.slice(2));
      db.prepare("DELETE FROM recipe_items WHERE model_id=?").run(mid);
      g.items.forEach((it, i) => insItem.run(mid, i, it.name, it.type, it.material_id, it.unit, it.en, it.boy, it.miktar, it.adet, it.unit_price, it.bant_m, it.koli_code));
    }
    // maliyet geçmişi
    const ctx = loadCtx();
    const touched = new Set<number>([...idOf.values(), ...[...recipes.keys()].filter((k) => k.startsWith("m:")).map((k) => Number(k.slice(2)))]);
    for (const id of touched) {
      const m = db.prepare("SELECT * FROM models WHERE id=?").get(id) as unknown as ModelRow;
      const c = summarize(ctx, { ...m }, getItems(id), []).maliyet.maliyet;
      db.prepare("INSERT INTO cost_history(model_id,maliyet,reason,username) VALUES (?,?,?,?)").run(id, c, "Excel yükleme", user.username);
    }
    audit(user, "Excel'den yükledi", "ürünler", null, { yeni: res.yeni, guncellenen: res.guncellenen, recete_urun: res.recete_urun, recete_kalem: res.recete_kalem });
  });
  res.uygulandi = true;
  return res;
}
