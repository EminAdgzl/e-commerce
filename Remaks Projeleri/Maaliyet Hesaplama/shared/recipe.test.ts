// Kullanıcının maliyet Excel'inden kopyalanan bloklar → Excel'deki toplamlarla birebir aynı sonuç
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOlcu, formatOlcu, parsePasted } from "./recipe.ts";
import { itemTotal } from "./pricing.ts";
import type { Koli, Material } from "./types.ts";

const M = (id: number, name: string, unit: Material["unit"], price: number): Material => ({ id, name, unit, price, category: "", updated_at: "" });
const mats = [M(1, "Suntalem (18 mm)", "m2", 373.69), M(2, "Kenar bandı", "m", 15), M(3, "Arkalık (MDF)", "m2", 89),
  M(4, "20*20 PROFİL", "m", 15), M(5, "ARKA ÇAPRAZ", "m", 10), M(6, "TEL", "m", 35)];
const matMap = new Map(mats.map((m) => [m.id, m]));
const koli = new Map<string, Koli>([["1049", { code: "1049", name: "", dims_mm: null, desi: null, price: 39.78 }]]);
const total = (text: string) => {
  const r = parsePasted(text, mats, new Set(koli.keys()), 2);
  return { r, sum: Math.round(r.items.reduce((s, it) => s + itemTotal(it, matMap, koli, 15), 0) * 100) / 100 };
};
const row = (...c: string[]) => c.join("\t");

test("ölçü çözümleme", () => {
  assert.deepEqual(parseOlcu("67,1*29,8"), { unit: "m2", en: 67.1, boy: 29.8 });
  assert.deepEqual(parseOlcu("114,5"), { unit: "m", en: null, boy: 114.5 });
  assert.deepEqual(parseOlcu(""), { unit: "adet", en: null, boy: null });
  assert.deepEqual(parseOlcu("52,5 x 8"), { unit: "m2", en: 52.5, boy: 8 });
  assert.equal(parseOlcu("abc"), null);
  assert.equal(formatOlcu({ unit: "m2", en: 67.1, boy: 29.8 }), "67,1*29,8");
});

test("4 RAFLI METAL KİTAPLIK bloğu = 512,82 TL", () => {
  const text = [
    row("RAF", "67,1*29,8", "67,1", "29,8", "0,800", "0,67", "4", "373,69", "15,00", "", "40,20", "TL 339,09"),
    row("UZUN PROFİL 20*20", "114,5", "", "", "1,145", "", "4", "15,00", "15,00", "", "0,00", "TL 68,70"),
    row("YAN ARA PROFİL 20*20", "30", "", "", "0,300", "", "8", "15,00", "", "", "", "TL 36,00"),
    row("ARKA ÇAPRAZ", "85", "", "", "0,850", "", "2", "10,00", "", "", "", "TL 17,00"),
    row("YAN TEL", "350", "", "", "0,350", "", "1", "35,00", "", "", "", "TL 12,25"),
    row("HIRDAVAT", "", "", "", "", "", "1", "0,00", "", "", "", "TL 0,00"),
    row("1049- KOLİ", "", "", "", "", "", "1", "39,78", "", "", "", "TL 39,78"),
    row("", "", "", "", "", "", "", "", "", "", "TOPLAM", "TL 512,82"),
  ].join("\n");
  const { r, sum } = total(text);
  assert.equal(r.items.length, 7);
  assert.equal(sum, 512.82);
  assert.equal(r.items[0].material_id, 1); // suntalem bağlandı
  assert.equal(r.items[1].material_id, 4); // 20*20 profil
  assert.equal(r.items[1].type, "metal");
  assert.equal(r.items[4].boy, 35); // YAN TEL 350 mm → 35 cm
  assert.equal(r.items[5].type, "hirdavat");
  assert.equal(r.items[6].koli_code, "1049");
});

test("10 RAFLI KİTAPLIK geniş = 743,66 TL, dar = 721,09 TL", () => {
  const genis = [
    row("GENİŞ YAN", "169*20", "169", "20", "0,676", "1,69", "2", "373,69", "15,00", "", "50,70", "TL 303,32"),
    row("GENİŞ RAF", "52,5*20", "52,5", "20", "0,630", "0,52", "6", "373,69", "15,00", "", "46,80", "TL 282,23"),
    row("GENİŞ BAZA", "52,5*8", "52,5", "8", "0,042", "", "1", "373,69", "15,00", "", "0,00", "TL 15,70"),
    row("GENİŞ ARKALIK", "169*18", "169", "18", "0,913", "", "3", "89,00", "15,00", "", "0,00", "TL 81,22"),
    row("HIRDAVAT", "", "", "", "", "", "1", "2,50", "", "", "", "TL 2,50"),
    row("1009-1010 - KOLİ", "", "", "", "", "", "1", "58,70", "", "", "", "TL 58,70"),
    row("", "", "", "", "", "", "", "", "", "", "20%", "TL 148,73"),
  ].join("\n");
  const g = total(genis);
  assert.equal(g.sum, 743.66);
  assert.equal(g.r.items[3].material_id, 3); // arkalık 89 TL
  assert.equal(g.r.items[5].koli_code, null); // iki kodlu koli → Excel fiyatı
  const dar = [
    row("DAR YAN", "169*20", "169", "20", "0,676", "1,69", "2", "373,69", "15,00", "", "50,70", "TL 303,32"),
    row("DAR RAF", "33,6*20", "33,6", "20", "0,403", "0,33", "6", "373,69", "15,00", "", "29,70", "TL 180,37"),
    row("DAR BAZA", "33,6*8", "33,6", "8", "0,027", "0", "1", "373,69", "15,00", "", "0,00", "TL 10,04"),
    row("DAR ARKALIK", "169*18", "169", "18", "0,608", "0", "2", "373,69", "15,00", "", "0,00", "TL 227,35"),
  ].join("\n");
  assert.ok(Math.abs(total(dar).sum - 721.09) <= 0.011); // Excel: 721,09 (satır yuvarlaması 1 kuruş)
});
