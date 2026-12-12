import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTlToKurus } from "../money";
import { normalizeCode } from "../text";
import { allocate, computeDiscounts, type EngineLine, type EnginePromotion } from "./engine";

const line = (key: number, unit: number, quantity = 1, extra: Partial<EngineLine> = {}): EngineLine => ({
  key,
  productId: key,
  categoryIds: [1],
  quantity,
  unitPriceKurus: unit,
  hasListDiscount: false,
  ...extra,
});

const promo = (extra: Partial<EnginePromotion>): EnginePromotion => ({
  id: 1,
  name: "Kampanya",
  discountType: "percent",
  value: 10,
  maxDiscountKurus: null,
  minCartKurus: 0,
  minQuantity: 0,
  buyQuantity: 0,
  getQuantity: 0,
  appliesTo: "all",
  categoryIds: [],
  productIds: [],
  excludeDiscounted: false,
  stackable: false,
  priority: 0,
  couponId: null,
  code: null,
  ...extra,
});

const coupon = (extra: Partial<EnginePromotion>) => promo({ id: 9, couponId: 9, code: "KOD", name: "Kupon", ...extra });

test("kupon kodu Türkçe karakter ve büyük-küçük harften etkilenmez", () => {
  for (const typed of ["hosgeldin", "HOSGELDİN", "hoşgeldin", " Hoş Geldin ", "HOSGELDIN"]) {
    assert.equal(normalizeCode(typed), "HOSGELDIN");
  }
});

test("fiyat girişi Türkçe yazımları anlar", () => {
  assert.equal(parseTlToKurus("1.000"), 1000_00);
  assert.equal(parseTlToKurus("12.500,50"), 12500_50);
  assert.equal(parseTlToKurus("12.500"), 12500_00);
  assert.equal(parseTlToKurus("12500,5"), 12500_50);
  assert.equal(parseTlToKurus("12.50"), 12_50);
  assert.equal(parseTlToKurus("250"), 250_00);
  assert.equal(parseTlToKurus("abc"), null);
  assert.equal(parseTlToKurus("1.2.3"), null);
});

test("bölüştürme kuruş kaybetmez", () => {
  const parts = allocate(100, [{ key: 1, weight: 1 }, { key: 2, weight: 1 }, { key: 3, weight: 1 }]);
  assert.equal([...parts.values()].reduce((a, b) => a + b, 0), 100);
});

test("yüzde indirim satırlara orantılı dağılır", () => {
  const r = computeDiscounts([line(1, 100_00), line(2, 300_00)], [promo({ value: 10 })], null, 0);
  assert.equal(r.discountKurus, 40_00);
  assert.equal(r.lineDiscounts.get(1), 10_00);
  assert.equal(r.lineDiscounts.get(2), 30_00);
});

test("azami indirim üst sınırı uygulanır", () => {
  const r = computeDiscounts([line(1, 1000_00)], [promo({ value: 50, maxDiscountKurus: 100_00 })], null, 0);
  assert.equal(r.discountKurus, 100_00);
});

test("sabit indirim sepet tutarını geçemez", () => {
  const r = computeDiscounts([line(1, 50_00)], [promo({ discountType: "fixed", value: 100_00 })], null, 0);
  assert.equal(r.discountKurus, 50_00);
});

test("alt limit sağlanmazsa kampanya uygulanmaz", () => {
  const r = computeDiscounts([line(1, 100_00)], [promo({ minCartKurus: 200_00 })], null, 0);
  assert.equal(r.discountKurus, 0);
  assert.equal(r.applied.length, 0);
});

test("3 al 2 öde en ucuz ürünü bedava yapar", () => {
  const p = promo({ discountType: "buy_x_get_y", value: 100, buyQuantity: 2, getQuantity: 1 });
  const r = computeDiscounts([line(1, 500_00), line(2, 200_00), line(3, 300_00)], [p], null, 0);
  assert.equal(r.discountKurus, 200_00);
  assert.equal(r.lineDiscounts.get(2), 200_00);
});

test("3 al 2 öde 7 üründe iki bedava verir", () => {
  const p = promo({ discountType: "buy_x_get_y", value: 100, buyQuantity: 2, getQuantity: 1 });
  const r = computeDiscounts([line(1, 100_00, 7)], [p], null, 0);
  assert.equal(r.discountKurus, 200_00);
});

test("kategori kapsamı dışındaki ürüne indirim uygulanmaz", () => {
  const p = promo({ appliesTo: "categories", categoryIds: [5], value: 50 });
  const r = computeDiscounts([line(1, 100_00, 1, { categoryIds: [5] }), line(2, 100_00)], [p], null, 0);
  assert.equal(r.discountKurus, 50_00);
  assert.equal(r.lineDiscounts.get(2), undefined);
});

test("indirimli ürün hariç tutulabilir", () => {
  const p = promo({ excludeDiscounted: true, value: 50 });
  const r = computeDiscounts([line(1, 100_00, 1, { hasListDiscount: true }), line(2, 100_00)], [p], null, 0);
  assert.equal(r.discountKurus, 50_00);
});

test("ücretsiz kargo yalnızca kargo tutarını düşürür", () => {
  const r = computeDiscounts([line(1, 100_00)], [promo({ discountType: "free_shipping" })], null, 80_00);
  assert.equal(r.discountKurus, 0);
  assert.equal(r.shippingDiscountKurus, 80_00);
});

test("birleşemeyen kampanyalardan en avantajlısı seçilir", () => {
  const r = computeDiscounts(
    [line(1, 100_00)],
    [promo({ id: 1, value: 10 }), promo({ id: 2, value: 30 })],
    null,
    0,
  );
  assert.equal(r.discountKurus, 30_00);
  assert.equal(r.applied[0].promotionId, 2);
});

test("birleşebilenler üst üste, kalan tutar üzerinden uygulanır", () => {
  const r = computeDiscounts(
    [line(1, 100_00)],
    [promo({ id: 1, value: 10, stackable: true, priority: 2 }), promo({ id: 2, value: 10, stackable: true, priority: 1 })],
    null,
    0,
  );
  assert.equal(r.discountKurus, 19_00);
});

test("toplam indirim satır tutarını asla geçmez", () => {
  const r = computeDiscounts(
    [line(1, 100_00)],
    [
      promo({ id: 1, discountType: "fixed", value: 90_00, stackable: true, priority: 2 }),
      promo({ id: 2, discountType: "fixed", value: 90_00, stackable: true, priority: 1 }),
    ],
    null,
    0,
  );
  assert.equal(r.discountKurus, 100_00);
});

test("birleşebilen kupon kampanyanın üstüne eklenir", () => {
  const r = computeDiscounts(
    [line(1, 100_00)],
    [promo({ value: 10, stackable: true })],
    coupon({ discountType: "fixed", value: 20_00, stackable: true }),
    0,
  );
  assert.equal(r.discountKurus, 30_00);
  assert.equal(r.couponProblem, null);
});

test("birleşemeyen kupon kampanyanın yerine geçer", () => {
  const r = computeDiscounts([line(1, 100_00)], [promo({ value: 10 })], coupon({ value: 25 }), 0);
  assert.equal(r.discountKurus, 25_00);
  assert.equal(r.applied.length, 1);
  assert.equal(r.applied[0].couponId, 9);
});

test("kampanya daha iyiyse birleşemeyen kupon kullanılmaz ve sebebi söylenir", () => {
  const r = computeDiscounts([line(1, 100_00)], [promo({ value: 40 })], coupon({ value: 25 }), 0);
  assert.equal(r.discountKurus, 40_00);
  assert.equal(r.applied[0].couponId, null);
  assert.ok(r.couponProblem);
});

test("koşulu sağlamayan kupon sebebiyle reddedilir", () => {
  const r = computeDiscounts([line(1, 100_00)], [], coupon({ minCartKurus: 500_00 }), 0);
  assert.equal(r.discountKurus, 0);
  assert.match(r.couponProblem ?? "", /500/);
});

test("kampanyasız sepette hata çıkmaz", () => {
  const r = computeDiscounts([line(1, 100_00)], [], null, 50_00);
  assert.equal(r.discountKurus, 0);
  assert.equal(r.shippingDiscountKurus, 0);
});

test("hediye kuponu fiyatı düşürmez, en iyi kampanyanın yanına eklenir", () => {
  const lines = [line(1, 2000_00)];
  const automatic = [promo({ id: 2, value: 10 })];
  const gift = coupon({ discountType: "gift", value: 0, name: "Hediye: sürpriz ürün" });
  const result = computeDiscounts(lines, automatic, gift, 0);
  assert.equal(result.couponProblem, null);
  assert.equal(result.discountKurus, 200_00);
  assert.deepEqual(result.applied.map((a) => [a.name, a.discountKurus]), [["Kampanya", 200_00], ["Hediye: sürpriz ürün", 0]]);
});

test("hediye kuponu en az sepet tutarı tutmazsa uygulanmaz", () => {
  const gift = coupon({ discountType: "gift", value: 0, minCartKurus: 1000_00 });
  const result = computeDiscounts([line(1, 500_00)], [], gift, 0);
  assert.ok(result.couponProblem);
  assert.equal(result.applied.length, 0);
});

test("takımı tamamla: setin hepsi gerekir, tamamlanan set kadar indirim", () => {
  const set = promo({ discountType: "bundle", value: 10, appliesTo: "products", productIds: [1, 2, 3], minQuantity: 0 });
  const line = (key: number, productId: number, quantity: number, price = 1000_00) => ({ key, productId, categoryIds: [], quantity, unitPriceKurus: price, hasListDiscount: false });
  // İki ürün varken set tamamlanmaz.
  const half = computeDiscounts([line(1, 1, 1), line(2, 2, 1)], [set], null, 0);
  assert.equal(half.discountKurus, 0);
  // Üçü de var: her birinin bir adedine %10.
  const full = computeDiscounts([line(1, 1, 2), line(2, 2, 1), line(3, 3, 1)], [set], null, 0);
  assert.equal(full.discountKurus, 300_00, "2 adet alınan üründe yalnızca 1 adet sete girer");
  // En az 2 farklı ürün yeter dersek: en çok alınan 2 ürünün azı kadar set.
  const two = promo({ discountType: "bundle", value: 10, appliesTo: "products", productIds: [1, 2, 3], minQuantity: 2 });
  const partial = computeDiscounts([line(1, 1, 2), line(2, 2, 2)], [two], null, 0);
  assert.equal(partial.discountKurus, 400_00);
});
