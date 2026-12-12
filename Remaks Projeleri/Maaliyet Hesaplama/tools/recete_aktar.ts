// Eski maliyet Excel'lerinden eşleşen reçeteleri ürün kartlarına yazar.
// Kullanım: node tools/recete_aktar.ts [--uygula]
//  - Girdi: tools/out/recete_eslesme.json (tools/recete_eslestirme.py çıktısı)
//  - Yalnızca reçetesi BOŞ olan ürünlere yazar; elle girilmiş reçetelere dokunmaz.
//  - Levha kalemleri Sunta / Arkalık'a, profil ve teller metre hammaddelerine bağlanır → güncel fiyatla hesaplanır.
//  - Ölçüden yeniden üretilemeyen satırlar Excel'deki tutarla sabit kalem olur.
import fs from "node:fs";
import path from "node:path";
import { db, tx, audit, getMaterials, getKoli, getSettings, ROOT } from "../server/db.ts";
import { computeCost } from "../shared/pricing.ts";
import { matchMaterial } from "../shared/recipe.ts";
import type { RecipeItem } from "../shared/types.ts";

const apply = process.argv.includes("--uygula");
const eslesme = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "out", "recete_eslesme.json"), "utf8")) as Record<string, any>;
const mats = getMaterials(), koli = getKoli(), s = getSettings();
const matList = [...mats.values()];
const bantId = s.bant_material_id ?? null;
const fold = (x: string) => x.toLocaleUpperCase("tr-TR");
const isNum = (v: unknown): v is number => typeof v === "number" && isFinite(v);
const near = (a: number, b: number, tol = 0.02) => Math.abs(a - b) <= Math.max(0.5, Math.abs(b) * tol); // TL
const nearQ = (a: number, b: number, tol = 0.03) => Math.abs(a - b) <= Math.max(0.002, Math.abs(b) * tol); // miktar
const parseDims = (o: unknown): [number, number] | null => {
  if (typeof o !== "string") return null;
  const m = o.match(/^\s*(\d+(?:[.,]\d+)?)\s*[*xX×]\s*(\d+(?:[.,]\d+)?)\s*$/);
  return m ? [parseFloat(m[1].replace(",", ".")), parseFloat(m[2].replace(",", "."))] : null;
};
const sunta = matList.find((m) => m.unit === "m2" && fold(m.name).startsWith("SUNTA"));
const arkalik = matList.find((m) => m.unit === "m2" && fold(m.name).startsWith("ARKALIK"));

function convert(kalemler: any[]): { items: RecipeItem[]; sabit: number; olcuOnly: number; paket: boolean; iade: boolean; koliler: string[] } {
  const items: RecipeItem[] = [];
  let sabit = 0, olcuOnly = 0;
  const koliler: string[] = [];
  const paket = kalemler.some((x) => x.tip === "iscilik" && isNum(x.tutar) && x.tutar > 0);
  const iade = kalemler.some((x) => x.tip === "iade" && isNum(x.tutar) && x.tutar > 0);
  for (const it of kalemler) {
    if (it.tip === "isletme_kari") continue; // kâr maliyete girmez
    const name = String(it.ad).trim().slice(0, 120);
    const t = isNum(it.tutar) ? it.tutar : null;
    const a = isNum(it.adet) && it.adet > 0 ? it.adet : 1;
    const base = { name, material_id: null, en: null, boy: null, miktar: null, bant_m: 0, koli_code: null } as const;
    if (it.tip === "koli") {
      const code = it.koli_kod && koli.has(String(it.koli_kod)) ? String(it.koli_kod) : null;
      const price = isNum(it.birim_fiyat) ? it.birim_fiyat : (t ?? 0) / a;
      if (code) koliler.push(...Array(a).fill(code));
      items.push({ ...base, type: "koli", unit: "adet", adet: a, unit_price: price, koli_code: code });
      continue;
    }
    if (it.tip === "hirdavat") {
      items.push({ ...base, type: "hirdavat", unit: "adet", adet: 1, unit_price: t ?? (isNum(it.birim_fiyat) ? it.birim_fiyat : 0) });
      continue;
    }
    if (it.tip === "iscilik" || it.tip === "iade") {
      if (t && t > 0) items.push({ ...base, type: "diger", unit: "adet", adet: 1, unit_price: t });
      continue;
    }
    // parça / metal: Excel tutarını veren miktar + bant kombinasyonunu bul
    const p = isNum(it.birim_fiyat) ? it.birim_fiyat : 0;
    const bf = isNum(it.bant_fiyat) ? it.bant_fiyat : 0;
    const bm = isNum(it.bant_m) ? it.bant_m : 0;
    const qc = [it.miktar, it.olcu2].filter(isNum) as number[];
    const d0 = parseDims(it.olcu);
    if (d0) qc.push(d0[0] * d0[1] / 1e4);
    if (isNum(it.olcu)) qc.push(it.olcu / 100);
    let found: { qty: number; bant: number } | null = null;
    if (t != null && p > 0) {
      const qs = qc.flatMap((q) => [q, q * a]);
      const bs = bf > 0 ? [bm, bm * a, 0] : [0];
      outer: for (const qq of qs) for (const bb of bs) if (near(qq * p + bb * bf, t, 0.01)) { found = { qty: qq, bant: bb }; break outer; }
    }
    if (!found && (t == null || t <= 0) && d0 && (sunta || arkalik)) {
      // fiyatı/tutarı girilmemiş ama ölçüsü yazılmış parça: ölçüyü al, güncel levha fiyatıyla hesaplansın
      const mt = d0[0] < 5 && d0[1] < 5 ? 100 : 1; // 1,64*0,48 gibi metre yazılmış ölçü
      const lev = fold(name).includes("ARKALIK") && arkalik ? arkalik : sunta ?? arkalik!;
      items.push({ ...base, type: "parca", material_id: lev.id, unit: "m2", en: d0[0] * mt, boy: d0[1] * mt, adet: a, unit_price: lev.price });
      olcuOnly++;
      continue;
    }
    if (!found) {
      if (t == null || t <= 0) continue; // tutarı olmayan boş satır
      items.push({ ...base, type: it.tip === "metal" ? "metal" : "parca", unit: "adet", adet: a, unit_price: Math.round(t / a * 100) / 100 });
      sabit++;
      continue;
    }
    const dims = parseDims(it.olcu);
    let unit: "m2" | "m" = p >= 100 || (dims && nearQ(dims[0] * dims[1] / 1e4 * a, found.qty)) ? "m2" : "m";
    let en: number | null = null, boy: number | null = null, miktar: number | null = null;
    if (dims && nearQ(dims[0] * dims[1] / 1e4 * a, found.qty)) { unit = "m2"; en = dims[0]; boy = dims[1]; }
    else if (isNum(it.olcu) && nearQ(it.olcu / 100 * a, found.qty)) { unit = "m"; boy = it.olcu; }
    else miktar = found.qty / a;
    let material: number | null = null;
    const fu = fold(name);
    // levha: fiyatına göre bağla (Excel'de sunta fiyatıyla yazılmış ARKALIK satırları da suntadır)
    if (unit === "m2" && p >= 150 && p <= 600 && sunta) material = sunta.id;
    else if (unit === "m2" && fu.includes("ARKALIK") && arkalik) material = arkalik.id;
    else if (unit === "m") material = matchMaterial(name, "m", p, matList, bantId)?.id ?? null;
    items.push({ name, type: it.tip === "metal" || unit === "m" ? "metal" : "parca", material_id: material, unit, en, boy, miktar,
      adet: a, unit_price: p, bant_m: Math.round(found.bant * 1000) / 1000, koli_code: null });
  }
  return { items, sabit, olcuOnly, paket, iade, koliler };
}

const models = new Map((db.prepare("SELECT * FROM models").all() as any[]).map((m) => [m.name, m]));
const itemCount = (id: number) => (db.prepare("SELECT COUNT(*) AS n FROM recipe_items WHERE model_id=?").get(id) as { n: number }).n;
const ins = db.prepare(`INSERT INTO recipe_items(model_id,sort,name,type,material_id,unit,en,boy,miktar,adet,unit_price,bant_m,koli_code)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
const upd = db.prepare(`UPDATE models SET paketleme_orani=?, iade_orani=?, excel_toplam=?, excel_karsiz=?, source=?, import_notes=?,
  packages=CASE WHEN packages='[]' THEN ? ELSE packages END, updated_at=datetime('now','localtime'), updated_by='excel reçete aktarımı' WHERE id=?`);
const hist = db.prepare("INSERT INTO cost_history(model_id, maliyet, reason, username) VALUES (?,?,?,?)");

const rows: string[] = [];
let yazilan = 0, atlanan = 0;
const run = () => {
  for (const [urun, e] of Object.entries(eslesme)) {
    const m = models.get(urun);
    if (!m) { rows.push(`?  ${urun}: ürün kartı yok`); continue; }
    if (itemCount(m.id) > 0) { atlanan++; rows.push(`=  ${urun}: zaten reçetesi var, dokunulmadı`); continue; }
    const c = convert(e.kalemler);
    const pk = c.paket ? 0 : null, ia = c.iade ? 0 : null;
    const cost = computeCost({ kind: "uretim", alis_fiyati: null, paketleme_orani: pk, iade_orani: ia, items: c.items }, mats, koli, s);
    if (process.argv.includes("--detay") && process.argv.includes(urun)) console.log(urun, c, cost);
    const excel = isNum(e.maliyet_karsiz) ? e.maliyet_karsiz : null;
    const fark = excel ? (cost.maliyet - excel) / excel : null;
    const desi = c.koliler.map((k) => koli.get(k)?.desi).filter((d): d is number => isNum(d) && d > 0);
    // "⚠ " ile başlayan notlar, ürün elle kaydedilene kadar ürün kartında uyarı olarak görünür (server/calc.ts)
    const notes = [`Excel: ${e.dosya} › ${e.sayfa} › ${e.hucre} (${e.ad})`,
      ...(e.tahmini ? [`⚠ Tahmini reçete: Excel'de bu adla blok yok, en yakın blok "${String(e.ad).trim()}" kullanıldı — ölçü ve kalemleri kontrol edin`] : []),
      ...(c.olcuOnly ? [`⚠ Excel bloğunda fiyat yoktu: ${c.olcuOnly} parçanın yalnızca ölçüsü alındı; hırdavat, koli ve bant eksik olabilir`] : []),
      ...(!c.items.some((x) => x.type === "koli") && !c.olcuOnly ? ["⚠ Reçetede koli yok — koli ve desiyi ekleyin"] : []),
      ...(c.sabit ? [`${c.sabit} kalem ölçüden çözülemedi, Excel tutarıyla sabit`] : [])];
    rows.push(`${e.tahmini ? "≈" : "✓"}  ${urun}: ${c.items.length} kalem · sistem ${cost.maliyet.toFixed(2)} TL · Excel ${excel?.toFixed(2) ?? "-"} TL`
      + (fark != null ? ` (${fark >= 0 ? "+" : ""}${(fark * 100).toFixed(0)}%)` : "") + (c.sabit ? ` · ${c.sabit} sabit` : "") + (desi.length ? ` · desi ${desi.join("+")}` : ""));
    yazilan++;
    if (!apply) continue;
    c.items.forEach((it, i) => ins.run(m.id, i, it.name, it.type, it.material_id, it.unit, it.en, it.boy, it.miktar, it.adet, it.unit_price, it.bant_m, it.koli_code));
    upd.run(pk, ia, isNum(e.excel_toplam) ? e.excel_toplam : null, excel, `${e.dosya} › ${e.sayfa} › ${e.hucre}`, JSON.stringify(notes),
      JSON.stringify(desi), m.id);
    hist.run(m.id, cost.maliyet, "Excel reçetesi aktarıldı", "sistem");
  }
  if (apply) audit(null, "reçete aktardı", "model", null, { kaynak: "eski maliyet Excel'leri", yazilan, atlanan });
};
if (apply) tx(run); else run();
console.log(rows.join("\n"));
console.log(`${apply ? "UYGULANDI" : "ÖN İZLEME"}: ${yazilan} ürüne reçete, ${atlanan} ürün zaten doluydu.`);
