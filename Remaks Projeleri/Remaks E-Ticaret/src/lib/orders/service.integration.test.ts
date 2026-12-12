// Ayrı test veritabanında (remaks_test) çalışır; sitenin verisine dokunmaz. Çalıştırma: npm run test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { coupons, orderItems, orders, payments, promotions, variants } from "@/db/schema";
import { buildQuote } from "@/lib/checkout/quote";
import { signTestPayment } from "@/lib/payments";
import { applyPaymentResult, changeOrderStatus, expireStaleOrders, handleProviderCallback, placeOrder } from "./service";

const details = (email = `test-${randomUUID()}@ornek.test`) => ({
  email,
  fullName: "Test Müşteri",
  phone: "05321234567",
  city: "İzmir",
  district: "Torbalı",
  addressLine: "Test mahallesi test sokak no 1",
  note: "",
});

async function anyVariant() {
  const [variant] = await db.select().from(variants).limit(1).offset(Math.floor(Math.random() * 100));
  return variant;
}

async function setStock(id: number, stock: number) {
  await db.update(variants).set({ stock }).where(eq(variants.id, id));
}

async function stockOf(id: number) {
  const [row] = await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, id));
  return row.stock;
}

async function place(variantId: number, quantity = 1, couponCode: string | null = null, email?: string) {
  const d = details(email);
  const quote = await buildQuote([{ variantId, quantity }], couponCode, { customerId: null, email: d.email });
  return placeOrder({
    checkoutKey: randomUUID(),
    cart: [{ variantId, quantity }],
    couponCode,
    expectedTotalKurus: quote.totalKurus,
    customerId: null,
    details: d,
  });
}

const referenceFrom = (url: string) => new URL(url, "http://x").searchParams.get("ref")!;

async function paymentOf(reference: string) {
  const [row] = await db.select().from(payments).where(eq(payments.reference, reference));
  return row;
}

async function orderOfPayment(reference: string) {
  const payment = await paymentOf(reference);
  const [order] = await db.select().from(orders).where(eq(orders.id, payment.orderId));
  return order;
}

async function pay(reference: string, success = true) {
  const payment = await paymentOf(reference);
  return applyPaymentResult("test", {
    reference,
    success,
    amountKurus: payment.amountKurus,
    failureReason: success ? null : "Reddedildi",
  });
}

async function createCoupon(usageLimit: number | null, perCustomerLimit: number | null = null) {
  const [promotion] = await db
    .insert(promotions)
    // Birleşebilir: sepetteki otomatik kampanyalardan etkilenmeden her zaman uygulanır.
    .values({ name: "Test kuponu", kind: "coupon", discountType: "fixed", value: 1_00, stackable: true })
    .returning();
  const code = `TEST${randomUUID().slice(0, 8).toUpperCase()}`;
  const [coupon] = await db.insert(coupons).values({ promotionId: promotion.id, code, usageLimit, perCustomerLimit }).returning();
  return coupon;
}

const usedCount = async (id: number) => (await db.select().from(coupons).where(eq(coupons.id, id)))[0].usedCount;

test("son ürünü aynı anda alan iki müşteriden biri stoktan, diğeri üretimden gider", async () => {
  const variant = await anyVariant();
  await setStock(variant.id, 1);
  const results = await Promise.all([place(variant.id), place(variant.id)]);
  assert.ok(results.every((r) => r.ok));
  assert.equal(await stockOf(variant.id), 0);
  const refs = results.map((r) => (r.ok ? referenceFrom(r.redirectUrl) : ""));
  const items = await db.execute(
    sql`select sum(from_stock)::int as stock, sum(to_produce)::int as produce from order_items where order_id in (select order_id from payments where reference in (${refs[0]}, ${refs[1]}))`,
  );
  assert.equal(items.rows[0].stock, 1);
  assert.equal(items.rows[0].produce, 1);
});

test("stok hiçbir durumda eksiye düşmez", async () => {
  const variant = await anyVariant();
  await setStock(variant.id, 3);
  await Promise.all(Array.from({ length: 8 }, () => place(variant.id, 2)));
  assert.equal(await stockOf(variant.id), 0);
});

test("aynı istek iki kez gelirse tek sipariş oluşur", async () => {
  const variant = await anyVariant();
  await setStock(variant.id, 10);
  const d = details();
  const quote = await buildQuote([{ variantId: variant.id, quantity: 1 }], null, { customerId: null, email: d.email });
  const input = {
    checkoutKey: randomUUID(),
    cart: [{ variantId: variant.id, quantity: 1 }],
    couponCode: null,
    expectedTotalKurus: quote.totalKurus,
    customerId: null,
    details: d,
  };
  const [first, second] = await Promise.all([placeOrder(input), placeOrder(input)]);
  assert.ok(first.ok && second.ok);
  const rows = await db.select().from(orders).where(eq(orders.checkoutKey, input.checkoutKey));
  assert.equal(rows.length, 1);
  assert.equal(await stockOf(variant.id), 9);
});

test("istemcinin gördüğü tutar değiştiyse sipariş oluşmaz", async () => {
  const variant = await anyVariant();
  const result = await placeOrder({
    checkoutKey: randomUUID(),
    cart: [{ variantId: variant.id, quantity: 1 }],
    couponCode: null,
    expectedTotalKurus: 1,
    customerId: null,
    details: details(),
  });
  assert.equal(result.ok, false);
  assert.ok(!result.ok && result.quoteChanged);
});

test("ödeme bildirimi iki kez gelse de sipariş bir kez ödenir", async () => {
  const variant = await anyVariant();
  await setStock(variant.id, 5);
  const result = await place(variant.id);
  assert.ok(result.ok);
  const reference = referenceFrom(result.redirectUrl);
  await Promise.all([pay(reference), pay(reference)]);
  assert.equal((await orderOfPayment(reference)).status, "paid");
  assert.equal(await stockOf(variant.id), 4);
});

test("başarısız ödeme stoğu ve kuponu geri verir, tekrar gelirse iki kez vermez", async () => {
  const variant = await anyVariant();
  await setStock(variant.id, 5);
  const coupon = await createCoupon(10);
  const result = await place(variant.id, 2, coupon.code);
  assert.ok(result.ok);
  assert.equal(await stockOf(variant.id), 3);
  assert.equal(await usedCount(coupon.id), 1);
  const reference = referenceFrom(result.redirectUrl);
  await pay(reference, false);
  await pay(reference, false);
  assert.equal(await stockOf(variant.id), 5);
  assert.equal(await usedCount(coupon.id), 0);
  assert.equal((await orderOfPayment(reference)).status, "payment_failed");
});

test("tek kullanımlık kuponu aynı anda 5 kişi deneyince yalnız biri kullanır", async () => {
  const variant = await anyVariant();
  await setStock(variant.id, 50);
  const coupon = await createCoupon(1);
  const results = await Promise.all(Array.from({ length: 5 }, () => place(variant.id, 1, coupon.code)));
  // Fiyat teklifi aşaması yarışa girebilir: başarılı sayısı asla 1'i geçmemeli.
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(await usedCount(coupon.id), 1);
});

test("müşteri başına limit e-postaya göre uygulanır", async () => {
  const variant = await anyVariant();
  await setStock(variant.id, 10);
  const coupon = await createCoupon(null, 1);
  const email = `limit-${randomUUID()}@ornek.test`;
  assert.ok((await place(variant.id, 1, coupon.code, email)).ok);
  const quote = await buildQuote([{ variantId: variant.id, quantity: 1 }], coupon.code, { customerId: null, email });
  assert.equal(quote.couponId, null);
  assert.match(quote.couponProblem ?? "", /kullanım hakkı/i);
});

test("süresi dolan sipariş stoğu geri verir, geç gelen ödeme kaybolmaz", async () => {
  const variant = await anyVariant();
  await setStock(variant.id, 5);
  const result = await place(variant.id);
  assert.ok(result.ok);
  const reference = referenceFrom(result.redirectUrl);
  const order = await orderOfPayment(reference);
  await db.update(orders).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(orders.id, order.id));
  await expireStaleOrders();
  assert.equal((await orderOfPayment(reference)).status, "expired");
  assert.equal(await stockOf(variant.id), 5);

  await pay(reference);
  assert.equal((await orderOfPayment(reference)).status, "paid");
  assert.equal(await stockOf(variant.id), 5, "stok geri verildi, ürün üretime alındı");
});

test("tutarı uyuşmayan ödeme kabul edilmez", async () => {
  const variant = await anyVariant();
  const result = await place(variant.id);
  assert.ok(result.ok);
  const reference = referenceFrom(result.redirectUrl);
  await applyPaymentResult("test", { reference, success: true, amountKurus: 1, failureReason: null });
  assert.equal((await orderOfPayment(reference)).status, "pending_payment");
});

test("imzası sahte test bildirimi reddedilir", async () => {
  const variant = await anyVariant();
  const result = await place(variant.id);
  assert.ok(result.ok);
  const reference = referenceFrom(result.redirectUrl);
  const payment = await paymentOf(reference);
  const form = new FormData();
  form.set("ref", reference);
  form.set("tutar", String(payment.amountKurus));
  form.set("sonuc", "basarili");
  form.set("imza", "sahte");
  assert.equal(await handleProviderCallback("test", form), null);
  assert.equal((await orderOfPayment(reference)).status, "pending_payment");

  form.set("imza", signTestPayment(reference, payment.amountKurus, "basarili"));
  assert.ok(await handleProviderCallback("test", form));
  assert.equal((await orderOfPayment(reference)).status, "paid");
});

test("sipariş iptali stoğu bir kez geri verir, geçersiz geçişi reddeder", async () => {
  const variant = await anyVariant();
  await setStock(variant.id, 5);
  const result = await place(variant.id);
  assert.ok(result.ok);
  const reference = referenceFrom(result.redirectUrl);
  await pay(reference);
  const order = await orderOfPayment(reference);

  assert.ok(await changeOrderStatus(order.id, "delivered", {}), "ödendi durumundan teslim edildi olamaz");
  assert.equal(await changeOrderStatus(order.id, "cancelled", {}), null);
  assert.ok(await changeOrderStatus(order.id, "cancelled", {}), "ikinci iptal reddedilir");
  assert.equal(await stockOf(variant.id), 5);
});

test("sağlayıcı yapılandırılmamışsa sipariş oluşmaz, stok düşmez", async () => {
  const variant = await anyVariant();
  await setStock(variant.id, 5);
  const before = process.env.PAYMENT_PROVIDER;
  process.env.PAYMENT_PROVIDER = "iyzico";
  delete process.env.IYZICO_API_KEY;
  try {
    const result = await place(variant.id);
    assert.equal(result.ok, false);
  } finally {
    process.env.PAYMENT_PROVIDER = before;
    if (before === undefined) delete process.env.PAYMENT_PROVIDER;
  }
  assert.equal(await stockOf(variant.id), 5);
});

test("beklemedeki sonuç siparişi değiştirmez, kesin sonuç sonra işlenir", async () => {
  const variant = await anyVariant();
  await setStock(variant.id, 5);
  const result = await place(variant.id);
  assert.ok(result.ok);
  const reference = referenceFrom(result.redirectUrl);
  const payment = await paymentOf(reference);
  const pending = { reference, success: false, amountKurus: null, failureReason: null, pending: { reason: "incelemede", holdForReview: true } };

  await applyPaymentResult("test", pending);
  await applyPaymentResult("test", pending);
  const held = await orderOfPayment(reference);
  assert.equal(held.status, "pending_payment");
  assert.ok(held.expiresAt.getTime() > Date.now() + 24 * 60 * 60 * 1000, "inceleme süresince stok geri verilmez");
  assert.equal(await stockOf(variant.id), 4);

  await expireStaleOrders();
  assert.equal((await orderOfPayment(reference)).status, "pending_payment");

  await applyPaymentResult("test", { reference, success: true, amountKurus: payment.amountKurus, failureReason: null });
  assert.equal((await orderOfPayment(reference)).status, "paid");
});

test("ödeme alınınca son kargo tarihi belirlenir, ürün bilgileri siparişe kopyalanır", async () => {
  const variant = await anyVariant();
  await setStock(variant.id, 5);
  const result = await place(variant.id);
  assert.ok(result.ok);
  const reference = referenceFrom(result.redirectUrl);
  assert.equal((await orderOfPayment(reference)).shipBy, null);
  await pay(reference);
  const order = await orderOfPayment(reference);
  assert.ok(order.shipBy && order.shipBy.getTime() >= order.paidAt!.getTime());
  const [item] = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
  assert.equal(item.sku, variant.sku);
  assert.equal(item.barcode, variant.barcode);
  assert.ok(item.shipDays > 0);
});

