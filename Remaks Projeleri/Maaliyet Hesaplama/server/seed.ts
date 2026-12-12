// İlk veri yükleme: Faz 1 çıktıları + kargo tarifeleri → SQLite
// Kullanım: node server/seed.ts          (veritabanı boşsa doldurur)
//           node server/seed.ts --force  (mevcut veritabanını yedekler ve yeniden kurar)
import fs from "node:fs";
import path from "node:path";
import { DB_PATH, DATA_DIR, ROOT } from "./paths.ts";

const force = process.argv.includes("--force");
if (fs.existsSync(DB_PATH) && force) {
  const bak = path.join(DATA_DIR, `remaks-yedek-${new Date().toISOString().replace(/[:.]/g, "-")}.db`);
  // db.ts dosyayı açmadan önce taşınmalı → dinamik import'tan önce
  fs.renameSync(DB_PATH, bak);
  for (const ext of ["-wal", "-shm"]) if (fs.existsSync(DB_PATH + ext)) fs.rmSync(DB_PATH + ext);
  console.log("Eski veritabanı yedeklendi:", bak);
}

const { db, tx, setSetting, DEFAULT_SETTINGS } = await import("./db.ts");
const { hashPassword, randomPassword } = await import("./auth.ts");

const count = (db.prepare("SELECT COUNT(*) AS n FROM models").get() as { n: number }).n;
if (count > 0) {
  console.log("Veritabanı zaten dolu, yükleme atlandı. Yeniden kurmak için: node server/seed.ts --force");
  process.exit(0);
}

const OUT = path.join(ROOT, "tools", "out");
const clean = JSON.parse(fs.readFileSync(path.join(OUT, "faz1_clean.json"), "utf8"));
const kargo = JSON.parse(fs.readFileSync(path.join(OUT, "kargo.json"), "utf8"));

type Num = number | null | undefined;
const isNum = (v: unknown): v is number => typeof v === "number" && isFinite(v);
const fold = (s: string) => s.toLocaleUpperCase("tr-TR").normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/I/g, "I").replace(/[^A-Z0-9 *]/g, " ").replace(/\s+/g, " ").trim();

tx(() => {
  // ---------- ayarlar ----------
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) setSetting(k, v);

  // ---------- hammaddeler (en yeni dosya kazanır) ----------
  const mats = new Map<string, { name: string; unit: string; price: number; category: string }>();
  const skip = /(İADE|IADE|PAKETLEME|PKETLEME|PAKETLME|İŞÇİLİK|ISCILIK|KOLİ|KOLI|HIRDAVAT|KAAR|KAR |RAFLI|KİTAPLIK|PORTMANTO)/i;
  for (const [, list] of Object.entries(clean.hammadde as Record<string, { ad: string; fiyat: number }[]>)) {
    for (const h of list) {
      if (skip.test(h.ad) || !isNum(h.fiyat) || h.fiyat <= 0) continue;
      const u = fold(h.ad);
      let name = h.ad.trim().replace(/\s+/g, " ");
      let unit = "adet", category = "Diğer";
      if (u.includes("SUNTALEM")) { name = "Suntalem (18 mm)"; unit = "m2"; category = "Levha"; }
      else if (u.startsWith("BANT")) { name = "Kenar bandı"; unit = "m"; category = "Levha"; }
      else if (u.includes("ARKALIK")) { name = "Arkalık (MDF)"; unit = "m2"; category = "Levha"; }
      else if (/PROFIL|CAPRAZ|TEL\b|BORU/.test(u)) { unit = "m"; category = "Metal"; }
      else if (/AYNA/.test(u)) { category = "Ayna & Cam"; }
      else if (/MENTESE|AYAK|KULP|RAY|KANCA/.test(u)) { category = "Aksesuar"; }
      mats.set(fold(name), { name, unit, price: Math.round(h.fiyat * 100) / 100, category });
    }
  }
  const insMat = db.prepare("INSERT INTO materials(name,unit,price,category) VALUES(?,?,?,?)");
  for (const m of mats.values()) insMat.run(m.name, m.unit, m.price, m.category);
  const matRows = db.prepare("SELECT id,name,unit,price FROM materials").all() as
    { id: number; name: string; unit: string; price: number }[];
  const matId = (n: string) => matRows.find((m) => m.name === n)?.id ?? null;
  const SUNTA = matId("Suntalem (18 mm)"), BANT = matId("Kenar bandı"), ARKALIK = matId("Arkalık (MDF)");
  setSetting("bant_material_id", BANT);
  const metalMats = matRows.filter((m) => m.unit === "m").map((m) => ({ ...m, toks: fold(m.name).split(" ") }));

  // ---------- koli ----------
  const insKoli = db.prepare("INSERT INTO koli(code,name,dims_mm,desi,price) VALUES(?,?,?,?,?)");
  for (const k of Object.values(clean.koli as Record<string, Record<string, unknown>>)) {
    insKoli.run(k.kod as string, (k.ad as string) ?? null, (k.olcu_mm as string) ?? null, (k.desi as number) ?? null,
      (k.son_fiyat as number) ?? null);
  }
  const koliCodes = new Set(Object.keys(clean.koli));
  const koliDesi = (c: string) => (clean.koli[c]?.desi as number | null) ?? null;

  // ---------- pazaryerleri ----------
  const insMp = db.prepare(`INSERT INTO marketplaces(code,name,active,commission_default,commission_vat_included,
    service_fee,service_fee_pct,carrier,barem,notes,sort) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const mps = [
    ["trendyol", "Trendyol", 1, 14.5, 1, 10.99, 0, "Aras", [
      { min: 0, max: 199.99, mode: "sabit", amount: 38.74, max_desi: null, note: "Alt kademe (TEX 1 gün örneği)" },
      { min: 200, max: 349.99, mode: "sabit", amount: 70.41, max_desi: null, note: "Üst kademe" },
    ], "Komisyon ürün bazında girilebilir; girilmezse varsayılan kullanılır. Hizmet bedeli ≈13,19 TL KDV dahil. Barem tutarları ikincil kaynaktan — satıcı panelinden teyit edin."],
    ["hepsiburada", "Hepsiburada", 1, 18, 1, 20.49, 0, "Aras", [
      { min: 0, max: 199.99, mode: "sabit", amount: 43.99, max_desi: null, note: "HepsiJET/Sürat + 0-1 gün şartı" },
      { min: 200, max: 399.99, mode: "sabit", amount: 75.99, max_desi: null, note: "HepsiJET/Sürat + 0-1 gün şartı" },
    ], "Hizmet = işlem 7 + platform 2,50 + kargo hizmet 10,99 (KDV hariç). Komisyon %18 varsayılan — teyit edin. Barem Aras ile uygulanmayabilir."],
    ["n11", "N11", 1, 15, 1, 0, 1.67, "Aras", [],
      "Hizmet bedeli %1 pazarlama + %0,67 pazaryeri (+KDV). Şartlı kargo baremi (300 TL altı) tutarı panelden girilmeli. Tarife KDV durumu teyit edilmeli."],
    ["pttavm", "PttAVM", 1, 12, 1, 2.36, 0, "PTT", [],
      "Tarife KDV dahil (resimden aktarıldı, 0-95 desi). Komisyon %12 varsayılan — teyit edin."],
    ["idefix", "idefix", 1, 15, 1, 0, 0, "Aras", [
      { min: 0, max: 149.99, mode: "indirim", amount: 50, max_desi: null, note: "Platform Öder profili" },
      { min: 150, max: 299.99, mode: "indirim", amount: 20, max_desi: null, note: "Platform Öder profili" },
    ], "Ek hizmet bedeli yok. Lojistik firmalarında en az 30 desi ücretlendirilir. Komisyon %15 varsayılan — teyit edin."],
    ["koctas", "Koçtaş", 0, 15, 1, 0, 0, "Aras", [], "Pasif. Tarife gelince aktifleştirilecek."],
  ] as const;
  mps.forEach((m, i) => insMp.run(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], JSON.stringify(m[8]), m[9], i));

  const insTar = db.prepare("INSERT INTO tariffs(marketplace_code,data) VALUES(?,?)");
  for (const [code, t] of Object.entries(kargo as Record<string, Record<string, unknown>>)) {
    insTar.run(code, JSON.stringify({ kdv_dahil: t.kdv_dahil, carriers: t.firmalar, desi_ustu: t.desi_ustu, kaynak: t.kaynak }));
  }

  // ---------- modeller + reçeteler ----------
  const insModel = db.prepare(`INSERT INTO models(code,name,category,kind,alis_fiyati,paketleme_orani,iade_orani,
    packages,excel_toplam,excel_karsiz,source,import_notes,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'aktarım')`);
  const insItem = db.prepare(`INSERT INTO recipe_items(model_id,sort,name,type,material_id,unit,en,boy,miktar,adet,
    unit_price,bant_m,koli_code) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const modelIdByCode = new Map<string, number>();
  const koliPackages = new Map<number, number[]>();
  let fitted = 0, fixed = 0;

  const near = (a: number, b: number, tol = 0.02) => Math.abs(a - b) <= Math.max(0.5, Math.abs(b) * tol);
  const nearQ = (a: number, b: number, tol = 0.03) => Math.abs(a - b) <= Math.max(0.002, Math.abs(b) * tol);
  const parseDims = (o: unknown): [number, number] | null => {
    if (typeof o !== "string") return null;
    const m = o.match(/^\s*(\d+(?:[.,]\d+)?)\s*[*xX]\s*(\d+(?:[.,]\d+)?)\s*$/);
    return m ? [parseFloat(m[1].replace(",", ".")), parseFloat(m[2].replace(",", "."))] : null;
  };

  for (const m of clean.models as Record<string, any>[]) {
    const items = m.kalemler as Record<string, any>[];
    const hasPak = items.some((x) => x.tip === "iscilik" && isNum(x.tutar) && x.tutar > 0);
    const hasIade = items.some((x) => x.tip === "iade" && isNum(x.tutar) && x.tutar > 0);
    const notes: string[] = [...(m.uyarilar as string[])];
    const r = insModel.run(m.model_id, m.ad, m.kategori, "uretim", null, hasPak ? 0 : null, hasIade ? 0 : null, "[]",
      isNum(m.excel_toplam) ? m.excel_toplam : null, isNum(m.maliyet_karsiz) ? m.maliyet_karsiz : null,
      `${m.dosya} › ${m.sayfa} › ${m.hucre}`, JSON.stringify(notes));
    const mid = Number(r.lastInsertRowid);
    modelIdByCode.set(m.model_id, mid);
    const pk: number[] = [];
    let sort = 0;
    for (const it of items) {
      if (it.tip === "isletme_kari") continue; // kâr maliyete girmez
      const name = String(it.ad).trim();
      const t: Num = isNum(it.tutar) ? it.tutar : null;
      const a = isNum(it.adet) && it.adet > 0 ? it.adet : 1;
      if (it.tip === "koli") {
        const code = it.koli_kod && koliCodes.has(it.koli_kod) ? it.koli_kod : null;
        const price = isNum(it.birim_fiyat) ? it.birim_fiyat : (t ?? 0) / a;
        insItem.run(mid, sort++, name, "koli", null, "adet", null, null, null, a, price, 0, code);
        if (code && koliDesi(code)) for (let i = 0; i < a; i++) pk.push(koliDesi(code)!);
        continue;
      }
      if (it.tip === "hirdavat") {
        insItem.run(mid, sort++, name, "hirdavat", null, "adet", null, null, null, 1, t ?? (isNum(it.birim_fiyat) ? it.birim_fiyat : 0), 0, null);
        continue;
      }
      if (it.tip === "iscilik" || it.tip === "iade") {
        insItem.run(mid, sort++, name, "diger", null, "adet", null, null, null, 1, t ?? 0, 0, null);
        continue;
      }
      // parça / metal: Excel tutarını üreten miktar ve bant kombinasyonunu bul
      const p = isNum(it.birim_fiyat) ? it.birim_fiyat : 0;
      const bf = isNum(it.bant_fiyat) ? it.bant_fiyat : 0;
      const bm = isNum(it.bant_m) ? it.bant_m : 0;
      const qCands = [it.miktar, it.olcu2].filter(isNum) as number[];
      const d0 = parseDims(it.olcu);
      if (d0) qCands.push(d0[0] * d0[1] / 1e4);
      if (isNum(it.olcu)) qCands.push(it.olcu / 100);
      let found: { qty: number; bant: number } | null = null;
      if (t != null && p > 0) {
        const qs = qCands.flatMap((q) => [q, q * a]);
        const bs = bf > 0 ? [bm, bm * a, 0] : [0];
        outer: for (const qq of qs) for (const bb of bs) {
          if (near(qq * p + bb * bf, t, 0.01)) { found = { qty: qq, bant: bb }; break outer; }
        }
      }
      if (!found || t == null) {
        // ölçüden yeniden üretilemedi → sabit tutar olarak al
        const up = t != null ? t / a : 0;
        insItem.run(mid, sort++, name, it.tip === "metal" ? "metal" : "parca", null, "adet", null, null, null, a, up, 0, null);
        fixed++;
        continue;
      }
      fitted++;
      const dims = parseDims(it.olcu);
      let unit: "m2" | "m" = p >= 100 || (dims && nearQ(dims[0] * dims[1] / 1e4 * a, found.qty)) ? "m2" : "m";
      let en: number | null = null, boy: number | null = null, miktar: number | null = null;
      if (dims && nearQ(dims[0] * dims[1] / 1e4 * a, found.qty)) { unit = "m2"; en = dims[0]; boy = dims[1]; }
      else if (isNum(it.olcu) && nearQ(it.olcu / 100 * a, found.qty)) { unit = "m"; boy = it.olcu; }
      else miktar = found.qty / a;
      let material: number | null = null;
      const fu = fold(name);
      if (unit === "m2" && p >= 150 && p <= 450) material = SUNTA;
      else if (unit === "m2" && fu.includes("ARKALIK")) material = ARKALIK;
      else if (unit === "m") {
        const mm = metalMats.find((x) => Math.abs(x.price - p) < 0.01 && x.toks.every((tk) => fu.includes(tk)));
        if (mm) material = mm.id;
      }
      insItem.run(mid, sort++, name, it.tip === "metal" || unit === "m" ? "metal" : "parca", material, unit, en, boy,
        miktar, a, p, Math.round(found.bant * 1000) / 1000, null);
    }
    koliPackages.set(mid, pk);
  }

  // ---------- fason modeller ----------
  const fasonByStock = new Map<string, number>();
  let fsn = 0;
  for (const l of clean.matches as Record<string, any>[]) {
    if (l.tip !== "Fason" || fasonByStock.has(l.stok_kodu)) continue;
    const code = `F${String(++fsn).padStart(4, "0")}`;
    const r = insModel.run(code, String(l.ad).slice(0, 120), l.kategori ?? "", "fason", null, 0, null, "[]", null, null,
      `Trendyol ilanı (${l.stok_kodu})`, JSON.stringify(["Fason alış fiyatı girilmedi"]));
    fasonByStock.set(l.stok_kodu, Number(r.lastInsertRowid));
  }

  // ---------- ilanlar ----------
  const insL = db.prepare(`INSERT OR IGNORE INTO listings(marketplace_code,barcode,stock_code,name,category,brand,color,
    price,commission,desi,paket,model_id,match_status,match_score) VALUES ('trendyol',?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const listingDesi = new Map<number, { desi: number; paket: number }[]>();
  for (const l of clean.matches as Record<string, any>[]) {
    let model: number | null = null, status = "eslesmedi";
    if (l.tip === "Fason") { model = fasonByStock.get(l.stok_kodu) ?? null; status = "fason"; }
    else if (l.oneri) { model = modelIdByCode.get(l.oneri) ?? null; status = l.durum === "Güçlü öneri" ? "onerildi" : "zayif"; }
    insL.run(l.barkod, l.stok_kodu, l.ad, l.kategori, l.marka, l.renk, l.fiyat, l.komisyon,
      isNum(l.desi) ? l.desi : null, isNum(l.paket) ? l.paket : null, model, status, l.skor);
    if (model && isNum(l.desi) && l.desi > 0) {
      const arr = listingDesi.get(model) ?? [];
      arr.push({ desi: l.desi, paket: isNum(l.paket) ? l.paket : 1 });
      listingDesi.set(model, arr);
    }
  }

  // ---------- model paketleri (desi): önce Trendyol ilan desisi, yoksa koli ölçüsü ----------
  const updPk = db.prepare("UPDATE models SET packages=? WHERE id=?");
  for (const [mid] of [...modelIdByCode.values(), ...fasonByStock.values()].map((x) => [x])) {
    const ld = listingDesi.get(mid);
    let pk: number[] = [];
    if (ld?.length) {
      const { desi, paket } = ld[0];
      const n = Math.max(1, paket);
      pk = Array.from({ length: n }, () => Math.round((desi / n) * 100) / 100);
    } else pk = koliPackages.get(mid) ?? [];
    updPk.run(JSON.stringify(pk), mid);
  }

  console.log(`Hammadde ${mats.size}, koli ${koliCodes.size}, model ${modelIdByCode.size} + fason ${fasonByStock.size}`);
  console.log(`Reçete kalemi: ölçüden çözülen ${fitted}, sabit tutar ${fixed}`);
});

// ---------- kullanıcılar ----------
const users: [string, string, string][] = [
  ["admin", "Süper Yönetici", "superadmin"],
  ["patron1", "Patron 1", "yonetici"],
  ["patron2", "Patron 2", "yonetici"],
  ["personel1", "Personel 1", "personel"],
  ["personel2", "Personel 2", "personel"],
  ["personel3", "Personel 3", "personel"],
];
const lines = [
  "REMAKS MALİYET SİSTEMİ — İLK GİRİŞ BİLGİLERİ",
  `Oluşturma: ${new Date().toLocaleString("tr-TR")}`,
  "",
  "Her kullanıcı ilk girişte şifresini değiştirmek zorundadır.",
  "Kullanıcı adları ve isimler 'Kullanıcılar' ekranından (admin) değiştirilebilir.",
  "Bu dosyayı ilgili kişilere ilettikten sonra SİLİN.",
  "",
];
const insU = db.prepare("INSERT OR IGNORE INTO users(username,full_name,role,pass_hash,must_change) VALUES(?,?,?,?,1)");
for (const [u, n, r] of users) {
  const pw = randomPassword();
  const res = insU.run(u, n, r, hashPassword(pw));
  if (res.changes) lines.push(`${r.padEnd(11)} kullanıcı: ${u.padEnd(10)} şifre: ${pw}`);
}
fs.writeFileSync(path.join(ROOT, "ILK_GIRIS_BILGILERI.txt"), lines.join("\r\n") + "\r\n", "utf8");
console.log("Kullanıcılar oluşturuldu → ILK_GIRIS_BILGILERI.txt");
