import { test } from "node:test";
import assert from "node:assert/strict";
import { computeCost, evaluate, recommend, roundPrice, tariffPrice, itemQty } from "./pricing.ts";
import type { Koli, Marketplace, Material, Settings, Tariff, RecipeItem } from "./types.ts";

const S: Settings = {
  paketleme_orani: 0.2, iade_orani: 0.05, hedef_marj: 0.2, satis_kdv: 0.1, gider_kdv: 0.2,
  gider_kdv_indirilir: true, stopaj: 0.01, yuvarlama: "yok", bant_material_id: 2,
};
const mats = new Map<number, Material>([
  [1, { id: 1, name: "Suntalem", unit: "m2", price: 373.69, category: "", updated_at: "" }],
  [2, { id: 2, name: "Bant", unit: "m", price: 15, category: "", updated_at: "" }],
]);
const koli = new Map<string, Koli>([["1057", { code: "1057", name: "", dims_mm: null, desi: 12, price: 40.22 }]]);
const tariff: Tariff = { kdv_dahil: false, carriers: { Aras: { "0": 90, "1": 90, "5": 120, "10": 160, "12": 180 } }, desi_ustu: { Aras: 10 } };
const mp: Marketplace = {
  id: 1, code: "trendyol", name: "Trendyol", active: true, commission_default: 14.5, commission_vat_included: true,
  service_fee: 10.99, service_fee_pct: 0, carrier: "Aras", hedef_marj: null, notes: "",
  barem: [
    { min: 0, max: 199.99, mode: "sabit", amount: 38.74, max_desi: null, note: "" },
    { min: 200, max: 349.99, mode: "sabit", amount: 70.41, max_desi: null, note: "" },
  ],
};

const item = (p: Partial<RecipeItem>): RecipeItem => ({
  name: "x", type: "parca", material_id: null, unit: "adet", en: null, boy: null, miktar: null, adet: 1,
  unit_price: 0, bant_m: 0, koli_code: null, ...p,
});

test("sunta parçası: en×boy×adet m² ve bant", () => {
  const it = item({ unit: "m2", en: 67.1, boy: 29.8, adet: 5, material_id: 1, bant_m: 3.35 });
  assert.ok(Math.abs(itemQty(it) - 0.99979) < 1e-4);
});

test("maliyet = ara toplam × (1 + %20 paketleme + %5 iade), kâr dahil değil", () => {
  const c = computeCost({
    kind: "uretim", alis_fiyati: null, paketleme_orani: null, iade_orani: null,
    items: [
      item({ unit: "adet", adet: 1, unit_price: 500 }),
      item({ type: "hirdavat", unit_price: 50 }),
      item({ type: "koli", koli_code: "1057", unit_price: 0 }),
    ],
  }, mats, koli, S);
  assert.equal(c.ara_toplam, 590.22);
  assert.equal(c.maliyet, 737.78); // 590.22 × 1.25
  assert.deepEqual(c.eksikler, []);
});

test("modelde paketleme kalemi varsa oran 0 verilebilir", () => {
  const c = computeCost({ kind: "uretim", alis_fiyati: null, paketleme_orani: 0, iade_orani: 0,
    items: [item({ unit_price: 100 }), item({ type: "hirdavat", unit_price: 10 }), item({ type: "koli", unit_price: 5 })] },
  mats, koli, S);
  assert.equal(c.maliyet, 115);
});

test("tarife: desi yukarı yuvarlanır, tablo üstü desi_ustu ile uzar", () => {
  assert.equal(tariffPrice(tariff, "Aras", 4.2), 120);
  assert.equal(tariffPrice(tariff, "Aras", 14), 200);
  assert.equal(tariffPrice({ ...tariff, kdv_dahil: true }, "Aras", 1), 75);
});

test("önerilen fiyat hedef marjı tam sağlar", () => {
  const inp = { cost: 1000, commission: 14.5, packages: [10] };
  const r = recommend(inp, mp, tariff, S);
  assert.ok(r.fiyat);
  assert.ok(r.sonuc!.marj >= 0.2 - 1e-9 && r.sonuc!.marj < 0.201, String(r.sonuc!.marj));
  const e = evaluate(r.fiyat!, inp, mp, tariff, S);
  assert.ok(Math.abs(e.net_kar - 0.2 * e.net_satis) < 0.05);
});

test("ucuz üründe barem kargosu kullanılır", () => {
  const inp = { cost: 60, commission: 14.5, packages: [5] };
  const r = recommend(inp, mp, tariff, S);
  assert.ok(r.sonuc!.kargo_barem, "barem bekleniyordu");
  assert.ok(r.fiyat! <= 349.99);
  assert.ok(r.sonuc!.marj >= 0.2 - 1e-6);
});

test("çok paketli siparişe barem uygulanmaz", () => {
  const e = evaluate(150, { cost: 10, commission: 10, packages: [1, 1] }, mp, tariff, S);
  assert.equal(e.kargo_barem, false);
  assert.equal(e.kargo, 180);
});

test("yuvarlama", () => {
  assert.equal(roundPrice(1234.12, "990"), 1239.9);
  assert.equal(roundPrice(1239.95, "990"), 1249.9);
  assert.equal(roundPrice(1234.12, "90"), 1234.9);
  assert.equal(roundPrice(1234.95, "90"), 1235.9);
  assert.equal(roundPrice(1234.12, "tam"), 1235);
});

test("yuvarlama sonrası marj hedefin altına düşmez", () => {
  const r = recommend({ cost: 777, commission: 14.5, packages: [12] }, mp, tariff, { ...S, yuvarlama: "990" });
  assert.ok(r.sonuc!.marj >= 0.2 - 1e-6);
  assert.equal(Math.round((r.fiyat! % 10) * 100) / 100, 9.9);
});

test("gider KDV'si indirilemiyorsa giderler KDV dahil sayılır, fiyat yükselir", () => {
  const inp = { cost: 1000, commission: 14.5, packages: [10] };
  const a = recommend(inp, mp, tariff, S).fiyat!;
  const b = recommend(inp, mp, tariff, { ...S, gider_kdv_indirilir: false }).fiyat!;
  assert.ok(b > a);
});
