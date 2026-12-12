// Trendyol aktif ürün listesinden (gruplanmış JSON) ürün kartlarını oluşturur.
// Kullanım: node tools/trendyol_import.ts tools/out/trendyol_urunler.json [--uygula]
//  - Aynı adlı ürün zaten varsa yenisi açılmaz; yalnızca görseli ve Trendyol ilanları eklenir (reçete/fiyat korunur).
//  - --uygula verilmezse sadece ne yapılacağını yazar.
import fs from "node:fs";
import { db, tx, audit } from "../server/db.ts";

interface Variant { ad: string; renk: string; link: string; gorsel: string | null; kategori: string }
interface Product { name: string; category: string; image_url: string | null; variants: Variant[] }

const [file, flag] = process.argv.slice(2);
if (!file) { console.error("Kullanım: node tools/trendyol_import.ts <json> [--uygula]"); process.exit(1); }
const apply = flag === "--uygula";
const products = JSON.parse(fs.readFileSync(file, "utf8")) as Product[];

const key = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();
const existing = new Map((db.prepare("SELECT id, code, name, image_url FROM models").all() as { id: number; code: string; name: string; image_url: string | null }[])
  .map((m) => [key(m.name), m]));

let created = 0, updated = 0;
const run = () => {
  let last = (db.prepare("SELECT code FROM models WHERE code LIKE 'M%' ORDER BY code DESC LIMIT 1").get() as { code: string } | undefined)?.code;
  let n = last ? parseInt(last.slice(1)) || 0 : 0;
  const ins = db.prepare(`INSERT INTO models(code,name,category,kind,image_url,variants,source,updated_by) VALUES (?,?,?,'uretim',?,?,'Trendyol aktif ürünler','trendyol aktarımı')`);
  const upd = db.prepare(`UPDATE models SET image_url=COALESCE(image_url, ?), variants=? WHERE id=?`);
  for (const p of products) {
    const ex = existing.get(key(p.name));
    if (ex) {
      updated++;
      if (apply) upd.run(p.image_url, JSON.stringify(p.variants), ex.id);
      console.log(`= ${ex.code} ${p.name} (mevcut — görsel/ilan eklendi)`);
    } else {
      created++;
      const code = "M" + String(++n).padStart(4, "0");
      if (apply) ins.run(code, p.name, p.category, p.image_url, JSON.stringify(p.variants));
      existing.set(key(p.name), { id: 0, code, name: p.name, image_url: p.image_url });
    }
  }
  if (apply) audit(null, "içe aktardı", "model", null, { kaynak: "Trendyol aktif ürünler", yeni: created, guncellenen: updated });
};
if (apply) tx(run); else run();
console.log(`${apply ? "UYGULANDI" : "ÖN İZLEME"}: ${created} yeni ürün, ${updated} mevcut ürüne görsel eklendi.`);
