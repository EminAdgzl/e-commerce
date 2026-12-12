import assert from "node:assert/strict";
import { test } from "node:test";
import { discountOf, quoteExpired, quoteTotals, tierOf, wholesaleNumber } from "./wholesale";

test("teklif toplamı satırlar ve kargodan oluşur, kazanç liste fiyatına göre", () => {
  const totals = quoteTotals({
    shippingKurus: 50_000,
    lines: [
      { productId: 1, name: "Dolap", color: "", quantity: 10, unitPriceKurus: 200_000, listPriceKurus: 250_000 },
      { productId: null, name: "Özel raf", color: "", quantity: 5, unitPriceKurus: 10_000, listPriceKurus: null },
    ],
  });
  assert.equal(totals.productsKurus, 2_050_000);
  assert.equal(totals.totalKurus, 2_100_000);
  assert.equal(totals.savingKurus, 500_000);
  assert.equal(totals.quantity, 15);
});

test("liste fiyatının üstündeki teklif kazanç göstermez", () => {
  const totals = quoteTotals({ shippingKurus: 0, lines: [{ productId: 1, name: "A", color: "", quantity: 2, unitPriceKurus: 300, listPriceKurus: 200 }] });
  assert.equal(totals.savingKurus, 0);
  assert.equal(discountOf(200, 300), null);
  assert.equal(discountOf(1000, 850), 15);
});

test("numara ve geçerlilik", () => {
  assert.equal(wholesaleNumber(12), "TPT-00012");
  assert.equal(quoteExpired("2026-01-10", new Date("2026-01-10T20:00:00Z")), false);
  assert.equal(quoteExpired("2026-01-10", new Date("2026-01-11T09:00:00Z")), true);
});

test("kademe: 25 / 50 / 300", () => {
  assert.equal(tierOf(10).index, -1);
  assert.equal(tierOf(10).toNext, 15);
  assert.equal(tierOf(25).tier?.min, 25);
  assert.equal(tierOf(120).tier?.min, 50);
  assert.equal(tierOf(120).toNext, 180);
  assert.equal(tierOf(300).next, null);
});
