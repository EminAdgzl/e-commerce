// Aktarılan modellerin hesaplanan maliyetini Excel'deki kârsız maliyetle karşılaştırır
import { db, getMaterials, getKoli, getSettings, getItems } from "../server/db.ts";
import { computeCost } from "../shared/pricing.ts";
const mats = getMaterials(), koli = getKoli(), s = getSettings();
const rows = db.prepare("SELECT * FROM models WHERE kind='uretim'").all() as any[];
const diffs: number[] = []; let same = 0, up = 0, down = 0;
const ex: string[] = [];
for (const m of rows) {
  const c = computeCost({ kind: m.kind, alis_fiyati: m.alis_fiyati, paketleme_orani: m.paketleme_orani, iade_orani: m.iade_orani, items: getItems(m.id) }, mats, koli, s);
  if (!m.excel_karsiz) continue;
  const d = (c.maliyet - m.excel_karsiz) / m.excel_karsiz;
  diffs.push(d);
  if (Math.abs(d) < 0.02) same++; else if (d > 0) up++; else down++;
  if (Math.abs(d) > 0.5 && ex.length < 8) ex.push(`${m.name.slice(0, 35)} excel ${m.excel_karsiz.toFixed(0)} → ${c.maliyet.toFixed(0)} (${m.source.slice(0, 45)})`);
}
diffs.sort((a, b) => a - b);
console.log(`karşılaştırılan ${diffs.length}: ±%2 içinde ${same}, artan ${up}, azalan ${down}; medyan fark %${(diffs[diffs.length >> 1] * 100).toFixed(1)}`);
console.log(ex.join("\n"));
