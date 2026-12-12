// Eski Excel'lerde hiç bloğu olmayan ürünlere, en benzer ürünün reçetesini TAHMİNİ olarak kopyalar.
// Kullanım: node tools/recete_tahmini.ts [--uygula]
//  - Yalnızca reçetesi BOŞ ürünlere yazar (önce tools/recete_aktar.ts çalışmış olmalı).
//  - Raf/kat sayısı farklıysa kaynak reçetedeki RAF satırlarının adedi orantılanır.
//  - Ürün kartında "⚠ Tahmini reçete …" uyarısı çıkar; ürün elle kaydedilince uyarı kalkar.
//  - Ürünler & Fiyat ekranında "Tahmini reçete" filtresiyle listelenir.
import fs from "node:fs";
import path from "node:path";
import { db, tx, audit, getMaterials, getKoli, getSettings, ROOT } from "../server/db.ts";
import { computeCost } from "../shared/pricing.ts";
import type { RecipeItem } from "../shared/types.ts";

const apply = process.argv.includes("--uygula");

// N katlı / raflı modüler raflar için kaynak: aynı raf sayılı metal kitaplık (2 → 3'ten, 6 → 5'ten orantılanır)
const metal = (n: number): Kaynak => ({ src: [`${Math.min(5, Math.max(3, n))} Raflı Metal Kitaplık`], kat: n });
type Kaynak = { src: string[]; kat?: number; carpan?: number } | { yeni: Partial<RecipeItem>[]; aciklama: string };
const k = (...src: string[]): Kaynak => ({ src });
const ucanRaf = (en: number, boy: number, n: number): Kaynak => ({
  aciklama: `${n} adet ${en}×${boy} sunta raf`,
  yeni: [{ name: `RAF ${en}*${boy}`, type: "parca", unit: "m2", en, boy, adet: n, bant_m: Math.round((en * 2 + boy * 2) / 100 * 100) / 100 },
    { name: "HIRDAVAT (raf taşıyıcı)", type: "hirdavat", unit: "adet", adet: 1, unit_price: 0 },
    { name: "KOLİ", type: "koli", unit: "adet", adet: 1, unit_price: 0 }],
});

const TAHMIN: Record<string, Kaynak> = {
  // askılık / portmanto / ayakkabılık
  "Portmanto Raf": k("Rose Vestiyer Duvar Askısı"),
  "3 Raflı Metal Ayakkabılık": k("3 Raflı Metal Kitaplık"),
  "5 Raflı Metal Ayakkabılık": k("5 Raflı Metal Kitaplık"),
  "Bohem 2 Kapaklı Ayakkabılık": k("Basic 2 Kapaklı 2 Bölmeli Ayakkabılık"),
  "Süper Basic 2 Kapaklı Ayakkabılık": k("Basic 2 Kapaklı 2 Bölmeli Ayakkabılık"),
  "Şelale 3 Bölmeli Dolap": k("2 Kapaklı 3 Bölmeli Ayakkabılık"),
  // banyo rafları / düzenleyiciler
  "DecoLine 3 Katlı Banyo Rafı": metal(3), "DecoLine 4 Katlı Banyo Rafı": metal(4),
  "DecoLine 5 Katlı Banyo Rafı": metal(5), "DecoLine 6 Katlı Banyo Rafı": metal(6),
  "Ravina 4 Katlı Banyo Düzenleyici": metal(4), "Ravina 5 Katlı Banyo Düzenleyici": metal(5),
  "Terada 3 Katlı Banyo Düzenleyici": metal(3), "Terada 4 Katlı Banyo Düzenleyici": metal(4), "Terada 5 Katlı Banyo Düzenleyici": metal(5),
  "Viva 3 Katlı Banyo Rafı": metal(3), "Viva 4 Katlı Banyo Rafı": metal(4), "Viva 5 Katlı Banyo Rafı": metal(5),
  "Soft 3 Katlı Raf": metal(3), "Soft 4 Katlı Raf": metal(4), "Soft 5 Katlı Raf": metal(5),
  "Lilly Çok Amaçlı Dolap": k("Lilly 6 Raflı Kitaplık"),
  "Scarlet 5 Raflı Mutfak Rafı (154 cm)": k("5 Raflı Metal Kitaplık"),
  "Step 5 Raflı Banyo Rafı": k("5 Raflı Kitaplık"),
  // duvar rafları
  "Petek Üstü Raf Dresuar (90 cm)": k("Terek Dekoratif Duvar Rafı"),
  "3 Raflı Mutfak Duvar Rafı": k("3'lü Duvar Rafı"),
  "3'lü Üçgen Köşe Duvar Raf": k("3'lü Duvar Rafı"),
  "Dekoratif Köşe Rafı": k("3'lü Duvar Rafı"),
  "Kalimera Duvar Dolabı": k("Terek Dekoratif Duvar Rafı"),
  "Sema Yatay Dekoratif Raf": k("Terek Dekoratif Duvar Rafı"),
  "45x16 4'lü Uçan Raf": ucanRaf(45, 16, 4), "45x16 6'lı Uçan Raf": ucanRaf(45, 16, 6),
  "60x16 4'lü Uçan Raf": ucanRaf(60, 16, 4), "60x16 6'lı Uçan Raf": ucanRaf(60, 16, 6),
  "60x20 4'lü Uçan Raf": ucanRaf(60, 20, 4), "60x20 6'lı Uçan Raf": ucanRaf(60, 20, 6),
  "Ölçüye Göre Kesim Suntalam Raf": ucanRaf(100, 30, 1),
  // kitaplıklar
  "Aura 4 Raflı Kitaplık": metal(4), "Aura 5 Raflı Kitaplık": metal(5), "Aura 6 Raflı Kitaplık": metal(6),
  "Mirada 3 Katlı Modern Kitaplık": metal(3), "Mirada 4 Katlı Modern Kitaplık": metal(4), "Mirada 5 Katlı Modern Kitaplık": metal(5),
  "Venora 4 Katlı Modern Kitaplık": metal(4), "Venora 5 Katlı Modern Kitaplık": metal(5),
  "Pırada 3 Raflı Kitaplık": metal(3), "Pırada 4 Raflı Kitaplık": metal(4), "Pırada 5 Raflı Kitaplık": metal(5),
  "Erdek 5 Raflı Plastik Kitaplık": k("5 Raflı Kitaplık"),
  "Mora Köşe Metalli Kitaplık": k("5 Raflı Metal Kitaplık"),
  "New Modern 150'lik Kitaplık": k("5 Raflı Metal Kitaplık 160 cm"),
  "Optimus 5 Raflı Metal Kitaplık (150 cm)": k("5 Raflı Metal Kitaplık"),
  "Rosa 5 Raflı Metal Kitaplık": k("5 Raflı Metal Kitaplık"),
  "Zer 5 Raflı Metal Kitaplık": k("5 Raflı Metal Kitaplık"),
  "Orno 5 Raflı Kitaplık": k("5 Raflı Kitaplık"),
  "Sahra 5 Raflı Modern Kitaplık": k("5 Raflı Kitaplık"),
  "Uludağ 5 Raflı Kitaplık": k("5 Raflı Kitaplık"),
  "Vera 5 Raflı Kitaplık": k("5 Raflı Kitaplık"),
  "Yale 5 Raflı Kitaplık": k("5 Raflı Kitaplık"),
  "Yaren 5 Raflı Kitaplık": k("5 Raflı Kitaplık"),
  "Scala 2 Raflı Raf": { src: ["3 Raflı Kitaplık"], kat: 2 },
  "Scala 3 Raflı Raf": k("3 Raflı Kitaplık"),
  "Scala 4 Raflı Raf": { src: ["5 Raflı Kitaplık"], kat: 4 },
  "Scala 5 Raflı Raf": k("5 Raflı Kitaplık"),
  "Orna 5 Raflı Mutfak Dolabı": k("5 Raflı Kitaplık"),
  // mutfak rafları
  "Ayben Metalli Mutfak Rafı": metal(4),
  "Granda 5 Katlı Mutfak Rafı": metal(5), "Serena 5 Katlı Mutfak Rafı": metal(5),
  "Gusto 2 Katlı Mutfak Rafı": metal(2), "Gusto 3 Katlı Mutfak Rafı": metal(3), "Gusto 4 Katlı Mutfak Rafı": metal(4),
  "Gusto 5 Katlı Mutfak Rafı": metal(5), "Gusto 6 Katlı Mutfak Rafı": metal(6),
  "Omega 5 Raflı Metal Mutfak Rafı (150 cm)": k("5 Raflı Metal Kitaplık"),
  "Sude 4 Raflı Metal Köşe Mutfak Rafı": k("Datça 4 Raflı Metal Köşe Raf"),
  // saksılıklar
  "Modern Çok Katlı Metal Ayaklı Saksılık": metal(4),
  "Form 6 Raflı Metal Köşe Saksılık (180 cm)": k("Datça 6 Raflı Metal Köşe Raf (180 cm)"),
  "Flora 2 Raflı Saksılık": metal(2), "Flora 3 Raflı Saksılık": metal(3), "Flora 4 Raflı Saksılık": metal(4),
  "Flora 5 Raflı Saksılık": metal(5), "Flora 6 Raflı Saksılık": metal(6),
  "Vena 2 Katlı Dekoratif Saksılık": metal(2), "Vena 3 Katlı Dekoratif Saksılık": metal(3),
  "Vena 4 Katlı Dekoratif Saksılık": metal(4), "Vena 5 Katlı Dekoratif Saksılık": metal(5),
  "Lorena 5 Katlı Saksılık": metal(5), "Norada 5 Katlı Saksılık": metal(5),
  "Liva 3 Katlı Basamak Saksılık": metal(3), "Arvo 4 Katlı Basamak Saksılık": metal(4), "Nova 5 Katlı Basamak Saksılık": metal(5),
  // ofis dolapları
  "Alin 5 Raf 4 Kapaklı Ofis Dolabı": k("Moli 5 Raf 4 Kapaklı Kitaplık"),
  "Mera 5 Raflı 2 Kapaklı Ofis Dolabı": k("Lina 5 Raf 2 Kapaklı Kitaplık"),
  "More 5 Raflı 2 Kapaklı Ofis Dolabı": k("Deniz 5 Raf 2 Kapaklı Kitaplık"),
  "Meri 5 Raf 3 Kapaklı Ofis Dolabı": k("Segara 5 Raf 3 Kapaklı Kitaplık"),
  "Bole 90 cm Ofis Evrak Dolabı": k("110 cm 2 Kapaklı Çok Amaçlı Dolap"),
  "Merano Ofis Evrak Dolabı": k("110 cm 2 Kapaklı Çok Amaçlı Dolap"),
  "Nora Ofis Evrak Dolabı": k("110 cm 2 Kapaklı Çok Amaçlı Dolap"),
  "Opi 90 cm Ofis Evrak Dolabı": k("110 cm 2 Kapaklı Çok Amaçlı Dolap"),
  "Çok Amaçlı Ofis Evrak Dolabı": k("110 cm 2 Kapaklı Çok Amaçlı Dolap"),
  // masa / sehpa / tv
  "Demre Çekmeceli Aynalı Makyaj Masası": k("Arzu Çalışma Masası"),
  "Arven Çok Raflı Çalışma Masası": k("Tower Bilgisayar Masası"),
  "Toren Çok Raflı Çalışma Masası": k("Tower Bilgisayar Masası"),
  "Vorden Çok Raflı Çalışma Masası": k("Tower Bilgisayar Masası"),
  "Soft Oval Çalışma Masası": k("Ram Bilgisayar Masası"),
  "Arzu Çalışma Masası + 5 Raflı Kitaplık Seti": k("Arzu Çalışma Masası", "5 Raflı Kitaplık"),
  "Dolunay Ahşap Ayaklı Orta Sehpa": k("Roma Orta Sehpa"),
  "Loren Kapaklı Orta Sehpa": k("Paris Orta Sehpa"),
  "Tekerlekli C Sehpa": k("Barcelona Fiskos Yan Sehpa"),
  "İkili Tekerlekli C Sehpa Seti": { src: ["Barcelona Fiskos Yan Sehpa"], carpan: 2 },
  "Irona Metal Ayaklı 3'lü Zigon Sehpa": k("Kare Metal Ayaklı 3'lü Zigon Sehpa"),
  "Lotus 3'lü Zigon Sehpa": k("Elit 3'lü Yuvarlak Zigon Sehpa"),
  "Aramis Metalli TV Sehpası": k("Jolie 120 cm Metal TV Sehpası"),
  "Jattebo 160 cm TV Ünitesi Seti": k("Jolie 120 cm Metal TV Sehpası"),
  "Onebo 200 cm TV Ünitesi Seti": k("Jolie 120 cm Metal TV Sehpası"),
  "Neoline 120 cm Çok Raflı TV Ünitesi": k("Meryem TV Sehpası"),
  "Neoline 150 cm TV Ünitesi": k("Meryem TV Sehpası"),
  "Neoline 150 cm Çok Raflı TV Ünitesi": k("Jolie 120 cm Metal TV Sehpası"),
  "Wiko Duvara Asılı TV Ünitesi": k("Retro TV Sehpası"),
  // çocuk
  "Kity Montessori Çocuk Masa Sandalye Seti": k("Bambi Çocuk Aktivite Masası (2 Sandalyeli)"),
  "Swety Montessori Çocuk Masa Sandalye Seti": k("Bambi Çocuk Aktivite Masası (2 Sandalyeli)"),
  "Belek Oyuncak Dolabı": k("6 Sepetli Oyuncak Dolabı"),
  "Lisano 10 Sepetli Oyuncak Dolabı": k("Feline 10 Sepetli Oyuncak Dolabı"),
  "Lisano 5 Sepetli Oyuncak Dolabı": k("Feline 5 Sepetli Oyuncak Dolabı"),
  // çamaşır makinesi / çok amaçlı dolaplar
  "Flowo Çamaşır Makinesi Dolabı": k("Makina Üstü Kapaklı Banyo Dolabı"),
  "Lyon Çamaşır Makinesi Dolabı": k("Makina Üstü Kapaklı Banyo Dolabı"),
  "Riva Çamaşır Makinesi Dolabı": k("Makina Üstü Kapaklı Banyo Dolabı"),
  "Solévo Çamaşır Makinesi Dolabı": k("Makina Üstü Kapaklı Banyo Dolabı"),
  "Stone Çamaşır Makinesi Dolabı Takımı": k("Esila Makina Üstü Banyo Dolabı"),
  "3 Bölmeli Çok Amaçlı Dolap": k("2 Kapaklı 3 Bölmeli Ayakkabılık"),
  "4 Bölmeli Çok Amaçlı Dolap": k("2 Kapaklı 4 Raflı Ayakkabılık"),
  "Kayra 2 Kapak 8 Raflı Çok Amaçlı Dolap": k("Efes 8 Raflı 2 Kapaklı Çok Amaçlı Dolap"),
};
// "Çok Katlı Basamak Saksılık" serisi (Ares, Artemis, … Zeus): kat sayısı adında yok → 4 katlı kabul edildi
const BASAMAK = /^\S+ Çok Katlı Basamak Saksılık$/;

const mats = getMaterials(), koli = getKoli(), s = getSettings();
const fold = (x: string) => x.toLocaleUpperCase("tr-TR");
const RAF = /(^|[\s-])RAF(LAR|LARI)?(\s|$)/;
const katOf = (name: string) => Number(name.match(/(\d+)\s*(Raflı|Katlı)/i)?.[1] ?? NaN);

const models = new Map((db.prepare("SELECT * FROM models").all() as any[]).map((m) => [m.name, m]));
const itemsOf = (id: number) => db.prepare(`SELECT name,type,material_id,unit,en,boy,miktar,adet,unit_price,bant_m,koli_code
  FROM recipe_items WHERE model_id=? ORDER BY sort`).all(id) as unknown as RecipeItem[];
const ins = db.prepare(`INSERT INTO recipe_items(model_id,sort,name,type,material_id,unit,en,boy,miktar,adet,unit_price,bant_m,koli_code)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
const upd = db.prepare(`UPDATE models SET paketleme_orani=?, iade_orani=?, source=?, import_notes=?,
  packages=CASE WHEN packages='[]' THEN ? ELSE packages END, updated_at=datetime('now','localtime'), updated_by='tahmini reçete' WHERE id=?`);
const hist = db.prepare("INSERT INTO cost_history(model_id, maliyet, reason, username) VALUES (?,?,?,?)");
const sunta = [...mats.values()].find((m) => m.unit === "m2" && fold(m.name).startsWith("SUNTA"));

const rows: string[] = [];
let yazilan = 0;
const bos = [...models.values()].filter((m) => !itemsOf(m.id).length).map((m) => m.name as string);
const run = () => {
  for (const urun of bos.sort((a, b) => a.localeCompare(b, "tr"))) {
    const m = models.get(urun);
    const kay: Kaynak | undefined = TAHMIN[urun] ?? (BASAMAK.test(urun) ? metal(4) : undefined);
    if (!kay) { rows.push(`–  ${urun}: benzer ürün tanımlanmadı, boş bırakıldı`); continue; }
    let items: RecipeItem[] = [], packages: number[] = [], pk: number | null = null, ia: number | null = null, aciklama: string;
    if ("yeni" in kay) {
      items = kay.yeni.map((x) => ({ name: "", type: "parca", material_id: x.unit === "m2" ? sunta?.id ?? null : null, unit: "adet",
        en: null, boy: null, miktar: null, adet: 1, unit_price: x.unit === "m2" ? sunta?.price ?? 0 : 0, bant_m: 0, koli_code: null, ...x } as RecipeItem));
      aciklama = `${kay.aciklama} olarak kuruldu`;
    } else {
      const srcs = kay.src.map((n) => models.get(n));
      const eksik = kay.src.filter((_, i) => !srcs[i] || !itemsOf(srcs[i].id).length);
      if (eksik.length) { rows.push(`!  ${urun}: kaynak ürünün reçetesi yok (${eksik.join(", ")})`); continue; }
      for (const sm of srcs) {
        let its = itemsOf(sm.id);
        const sk = katOf(sm.name);
        if (kay.kat && sk && kay.kat !== sk) {
          its = its.map((it) => RAF.test(fold(it.name)) ? { ...it, adet: Math.max(1, Math.round(it.adet * kay.kat! / sk)) } : it);
        }
        if (kay.carpan) its = its.map((it) => ({ ...it, adet: it.adet * kay.carpan! }));
        items.push(...its);
        const p = JSON.parse(sm.packages || "[]") as number[];
        for (let i = 0; i < (kay.carpan ?? 1); i++) packages.push(...p);
        if (sm === srcs[0]) { pk = sm.paketleme_orani; ia = sm.iade_orani; }
      }
      aciklama = `"${kay.src.join('" + "')}" reçetesi kopyalandı`
        + (kay.kat && katOf(kay.src[0]) !== kay.kat ? ` (raf adedi ${kay.kat}${({ 2: "'ye", 6: "'ya" } as Record<number, string>)[kay.kat] ?? "'e"} uyarlandı)` : "")
        + (kay.carpan ? ` (×${kay.carpan})` : "");
    }
    const cost = computeCost({ kind: "uretim", alis_fiyati: null, paketleme_orani: pk, iade_orani: ia, items }, mats, koli, s);
    const notes = [`⚠ Tahmini reçete: eski Excel'lerde bu ürün yok; ${aciklama} — kendi ölçü ve kalemleriyle düzeltin`,
      ...(packages.length ? ["⚠ Desi benzer üründen alındı — kontrol edin"] : [])];
    rows.push(`≈  ${urun}: ${aciklama} · ${items.length} kalem · ${cost.maliyet.toFixed(2)} TL` + (packages.length ? ` · desi ${packages.join("+")}` : ""));
    yazilan++;
    if (!apply) continue;
    items.forEach((it, i) => ins.run(m.id, i, it.name, it.type, it.material_id, it.unit, it.en, it.boy, it.miktar, it.adet, it.unit_price, it.bant_m, it.koli_code));
    upd.run(pk, ia, `Tahmini — ${"yeni" in kay ? kay.aciklama : kay.src.join(" + ")}`, JSON.stringify(notes), JSON.stringify(packages), m.id);
    hist.run(m.id, cost.maliyet, "Tahmini reçete (benzer üründen)", "sistem");
  }
  if (apply) audit(null, "tahmini reçete girdi", "model", null, { yazilan });
};
if (apply) tx(run); else run();
const txt = rows.join("\n");
console.log(txt);
console.log(`${apply ? "UYGULANDI" : "ÖN İZLEME"}: ${yazilan} ürüne tahmini reçete.`);
if (apply) fs.writeFileSync(path.join(ROOT, "RECETE_TAHMINI_LISTESI.txt"),
  "Eski Excel'lerde bulunmayan ürünlere benzer üründen kopyalanan TAHMİNİ reçeteler (19.11.2026)\n"
  + "Ürün kartında ⚠ uyarısıyla görünür; reçeteyi düzeltip kaydedince uyarı kalkar. Ürünler ekranında \"Tahmini reçete\" filtresi.\n\n" + txt + "\n");
