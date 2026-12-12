// Ayrı test veritabanında (remaks_test) çalışır; sitenin verisine dokunmaz. Çalıştırma: npm run test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, emailOutbox, favorites, orders, payments, pointsLedger, productReviews, products, refundLines, returnRequests, savedCarts, variants } from "@/db/schema";
import { buildQuote } from "@/lib/checkout/quote";
import { moderateReview, reviewAccess, submitReview, toggleFavorite } from "@/lib/engagement";
import { sendCartReminders, sendPriceAlerts } from "@/lib/jobs";
import { changeOrderStatus, placeOrder, resolveBankTransfer } from "@/lib/orders/service";
import type { PaymentProvider } from "@/lib/payments";
import { planRefund, refundThroughProvider } from "@/lib/returns/refund";
import { changeReturn, createReturn } from "@/lib/returns/service";
import { reportRange, salesByCategory, salesByCity, salesByDay, salesByProduct, salesByPromotion, salesSummary } from "@/lib/reports";
import { rememberCart } from "@/lib/saved-cart";
import { DEFAULT_SETTINGS, saveSiteSettings } from "@/lib/settings";
import { getSuggestions } from "@/lib/suggestions";
import { videoEmbedUrl } from "@/lib/video";

before(async () => {
  await saveSiteSettings({
    ...DEFAULT_SETTINGS,
    bankTransfer: { enabled: true, expiryHours: 48, accounts: [{ bank: "Banka", holder: "Remaks", iban: "TR00" }], discountPercent: 0 },
    loyalty: { ...DEFAULT_SETTINGS.loyalty, enabled: true, earnPercent: 2, signupPoints: 0, firstOrderPoints: 0, perOrderPoints: 0, earnTiers: [] },
  });
});

async function newCustomer(pointsKurus = 0, marketing = false) {
  const [customer] = await db
    .insert(customers)
    .values({
      email: `test-${randomUUID()}@ornek.test`,
      passwordHash: "x",
      firstName: "Test",
      lastName: "Kişi",
      pointsKurus,
      marketingConsentAt: marketing ? new Date() : null,
    })
    .returning();
  return customer;
}

async function stockedVariant(stock = 10) {
  const [variant] = await db
    .select()
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.status, "active"), eq(variants.isActive, true)))
    .limit(1)
    .offset(Math.floor(Math.random() * 100));
  await db.update(variants).set({ stock }).where(eq(variants.id, variant.variants.id));
  return variant.variants;
}

async function place(variantId: number, customer: { id: number; email: string } | null, options: { method?: "card" | "bank_transfer"; usePoints?: boolean } = {}) {
  const cart = [{ variantId, quantity: 1 }];
  const email = customer?.email ?? `test-${randomUUID()}@ornek.test`;
  const quote = await buildQuote(cart, null, { customerId: customer?.id ?? null, email, usePoints: options.usePoints });
  const result = await placeOrder({
    checkoutKey: randomUUID(),
    cart,
    couponCode: null,
    expectedTotalKurus: quote.totalKurus,
    customerId: customer?.id ?? null,
    paymentMethod: options.method ?? "bank_transfer",
    usePoints: options.usePoints,
    details: { email, fullName: "Test Müşteri", phone: "05321234567", city: "İzmir", district: "Bornova", addressLine: "Örnek mahallesi 1 numara", note: "" },
  });
  assert.ok(result.ok, result.ok ? "" : result.error);
  const number = new URL(result.redirectUrl, "http://x").pathname.split("/").pop()!;
  const [order] = await db.select().from(orders).where(eq(orders.number, number));
  return { order, quote };
}

const balance = async (id: number) => (await db.select().from(customers).where(eq(customers.id, id)))[0].pointsKurus;
const orderOf = async (id: number) => (await db.select().from(orders).where(eq(orders.id, id)))[0];

test("havale: sipariş ödeme bekler, onay bir kez işlenir", async () => {
  const variant = await stockedVariant();
  const { order } = await place(variant.id, null);
  assert.equal(order.status, "pending_payment");
  assert.equal(order.paymentMethod, "bank_transfer");
  assert.ok(order.expiresAt.getTime() > Date.now() + 47 * 3_600_000);
  assert.equal(await resolveBankTransfer(order.id, true), null);
  assert.equal((await orderOf(order.id)).status, "paid");
  assert.match((await resolveBankTransfer(order.id, true)) ?? "", /zaten/);
  assert.match((await resolveBankTransfer(order.id, false)) ?? "", /zaten/);
  assert.equal((await orderOf(order.id)).status, "paid");
});

test("havale gelmezse stok ve puan bir kez geri döner", async () => {
  const variant = await stockedVariant(5);
  const customer = await newCustomer(100_00);
  const { order, quote } = await place(variant.id, customer, { usePoints: true });
  assert.equal(quote.pointsUsedKurus, 100_00);
  assert.equal(await balance(customer.id), 0);
  assert.equal((await db.select().from(variants).where(eq(variants.id, variant.id)))[0].stock, 4);
  assert.equal(await resolveBankTransfer(order.id, false), null);
  assert.equal(await balance(customer.id), 100_00);
  assert.equal((await db.select().from(variants).where(eq(variants.id, variant.id)))[0].stock, 5);
});

test("ayarlardan kapatılan havale ile sipariş verilemez", async () => {
  await saveSiteSettings({ ...DEFAULT_SETTINGS, bankTransfer: { ...DEFAULT_SETTINGS.bankTransfer, enabled: false } });
  const variant = await stockedVariant();
  const cart = [{ variantId: variant.id, quantity: 1 }];
  const email = "kapali@ornek.test";
  const quote = await buildQuote(cart, null, { customerId: null, email });
  const result = await placeOrder({
    checkoutKey: randomUUID(), cart, couponCode: null, expectedTotalKurus: quote.totalKurus, customerId: null, paymentMethod: "bank_transfer",
    details: { email, fullName: "Test Müşteri", phone: "05321234567", city: "İzmir", district: "Bornova", addressLine: "Örnek mahallesi 1", note: "" },
  });
  assert.equal(result.ok, false);
  await saveSiteSettings({
    ...DEFAULT_SETTINGS,
    bankTransfer: { enabled: true, expiryHours: 48, accounts: [{ bank: "Banka", holder: "Remaks", iban: "TR00" }], discountPercent: 0 },
    loyalty: { ...DEFAULT_SETTINGS.loyalty, enabled: true, earnPercent: 2, signupPoints: 0, firstOrderPoints: 0, perOrderPoints: 0, earnTiers: [] },
  });
});

test("puan: toplamı sıfırlamaz, başkasının puanı kullanılamaz, oturumsuz puan düşmez", async () => {
  const variant = await stockedVariant();
  const rich = await newCustomer(100_000_00);
  const quote = await buildQuote([{ variantId: variant.id, quantity: 1 }], null, { customerId: rich.id, email: rich.email, usePoints: true });
  assert.ok(quote.pointsUsedKurus > 0);
  assert.ok(quote.subtotalKurus - quote.discountKurus - quote.pointsUsedKurus >= 100);
  const guest = await buildQuote([{ variantId: variant.id, quantity: 1 }], null, { customerId: null, email: "x@ornek.test", usePoints: true });
  assert.equal(guest.pointsUsedKurus, 0);
});

test("puan: teslimde kazanılır, iadede orantılı geri alınır, iki kez yazılmaz", async () => {
  const variant = await stockedVariant();
  const customer = await newCustomer();
  const { order } = await place(variant.id, customer);
  await resolveBankTransfer(order.id, true);
  await changeOrderStatus(order.id, "preparing", {});
  await changeOrderStatus(order.id, "shipped", { carrier: "Aras Kargo", trackingNumber: "1" });
  await changeOrderStatus(order.id, "delivered", {});
  const fresh = await orderOf(order.id);
  const earned = Math.floor(((fresh.totalKurus - fresh.shippingKurus) * 2) / 100);
  assert.equal(await balance(customer.id), earned);

  const [item] = await db.query.orderItems.findMany({ where: (t, { eq: is }) => is(t.orderId, order.id) });
  const created = await createReturn({ orderId: order.id, customerId: customer.id, reason: "change_mind", note: "", items: [{ orderItemId: item.id, quantity: 1 }] });
  assert.ok("number" in created);
  const [request] = await db.select().from(returnRequests).where(eq(returnRequests.number, created.number));
  await changeReturn(request.id, { next: "approved", note: "" });
  await changeReturn(request.id, { next: "received", restock: true });
  assert.equal(await changeReturn(request.id, { next: "refunded", refundKurus: fresh.totalKurus - fresh.shippingKurus }), null);
  assert.equal(await balance(customer.id), 0);
  const rows = await db.select().from(pointsLedger).where(eq(pointsLedger.customerId, customer.id));
  assert.equal(rows.reduce((sum, row) => sum + row.deltaKurus, 0), 0);
});

test("yorum: yalnızca teslim alan yazar, puan onayda bir kez sayılır", async () => {
  const variant = await stockedVariant();
  const customer = await newCustomer();
  assert.equal(await reviewAccess(customer.id, variant.productId), "not-bought");
  assert.match((await submitReview(customer, { productId: variant.productId, rating: 5, comment: "Harika ürün", images: [] })) ?? "", /teslim/);

  const { order } = await place(variant.id, customer);
  await resolveBankTransfer(order.id, true);
  await changeOrderStatus(order.id, "preparing", {});
  await changeOrderStatus(order.id, "shipped", { carrier: "Aras Kargo", trackingNumber: "1" });
  await changeOrderStatus(order.id, "delivered", {});
  assert.equal(await reviewAccess(customer.id, variant.productId), "ok");

  const product = async () => (await db.select().from(products).where(eq(products.id, variant.productId)))[0];
  const start = await product();
  assert.equal(await submitReview(customer, { productId: variant.productId, rating: 4, comment: "Güzel ürün", images: [] }), null);
  assert.equal(await reviewAccess(customer.id, variant.productId), "already");
  assert.equal((await product()).ratingCount, start.ratingCount);

  const [review] = await db.select().from(productReviews).where(and(eq(productReviews.customerId, customer.id), eq(productReviews.productId, variant.productId)));
  await moderateReview(review.id, "approved");
  await moderateReview(review.id, "approved", "Teşekkürler");
  assert.equal((await product()).ratingCount, start.ratingCount + 1);
  assert.equal((await product()).ratingSum, start.ratingSum + 4);
  await moderateReview(review.id, "rejected");
  await moderateReview(review.id, "rejected");
  assert.equal((await product()).ratingCount, start.ratingCount);
  assert.equal((await product()).ratingSum, start.ratingSum);
});

test("fiyat alarmı: fiyat düşünce bir kez, kapalıysa hiç", async () => {
  const variant = await stockedVariant();
  const [on, off] = [await newCustomer(), await newCustomer()];
  assert.equal(await toggleFavorite(on.id, variant.productId), true);
  assert.equal(await toggleFavorite(off.id, variant.productId), true);
  await db.update(favorites).set({ notifyPrice: false }).where(eq(favorites.customerId, off.id));
  await db.update(favorites).set({ priceAtAddKurus: 100_000_000 }).where(eq(favorites.customerId, on.id));
  await db.update(favorites).set({ priceAtAddKurus: 100_000_000 }).where(eq(favorites.customerId, off.id));

  assert.ok((await sendPriceAlerts()) >= 1);
  await sendPriceAlerts();
  const mails = async (to: string) => (await db.select().from(emailOutbox).where(eq(emailOutbox.toAddress, to))).length;
  assert.equal(await mails(on.email), 1);
  assert.equal(await mails(off.email), 0);
  assert.equal(await toggleFavorite(on.id, variant.productId), false);
});

test("terk edilen sepet: izinli müşteriye bir kez, sipariş sonrası hiç", async () => {
  const variant = await stockedVariant();
  const [allowed, refused, buyer] = [await newCustomer(0, true), await newCustomer(0, false), await newCustomer(0, true)];
  const cart = [{ variantId: variant.id, quantity: 1 }];
  for (const customer of [allowed, refused, buyer]) await rememberCart(customer.id, cart);
  await place(variant.id, buyer);
  const old = new Date(Date.now() - 30 * 3_600_000);
  await db.update(savedCarts).set({ updatedAt: old });

  await sendCartReminders();
  await sendCartReminders();
  const mails = async (to: string) => (await db.select().from(emailOutbox).where(and(eq(emailOutbox.toAddress, to)))).filter((m) => m.subject.includes("Sepetinde")).length;
  assert.equal(await mails(allowed.email), 1);
  assert.equal(await mails(refused.email), 0);
  assert.equal(await mails(buyer.email), 0);

  // Sepet değişmeden gelen çağrı süreyi başa almaz.
  await rememberCart(refused.id, cart);
  const [row] = await db.select().from(savedCarts).where(eq(savedCarts.customerId, refused.id));
  assert.equal(row.updatedAt.getTime(), old.getTime());
});

test("iade planı: önce iade edilen ürün, kalan tutarı aşamaz", () => {
  const transactions = [
    { paymentTransactionId: "a", itemId: "SKU-A", paidKurus: 1000 },
    { paymentTransactionId: "b", itemId: "SKU-B", paidKurus: 2000 },
  ];
  assert.deepEqual(planRefund(500, transactions, new Map(), ["SKU-B"]), [{ paymentTransactionId: "b", amountKurus: 500 }]);
  assert.deepEqual(planRefund(2500, transactions, new Map(), ["SKU-B"]), [
    { paymentTransactionId: "b", amountKurus: 2000 },
    { paymentTransactionId: "a", amountKurus: 500 },
  ]);
  assert.equal(planRefund(3100, transactions, new Map(), []), null);
  assert.equal(planRefund(1000, transactions, new Map([["a", 1000], ["b", 1500]]), []), null);
});

test("iyzico iadesi: sonuç bilinmezse ikinci deneme para göndermez", async () => {
  Object.assign(process.env, { IYZICO_API_KEY: "test", IYZICO_SECRET_KEY: "test", IYZICO_BASE_URL: "https://sandbox-api.iyzipay.com" });
  const variant = await stockedVariant();
  const prepared = async () => {
    const { order } = await place(variant.id, null);
    await resolveBankTransfer(order.id, true);
    await db
      .update(payments)
      .set({ provider: "iyzico", transactions: [{ paymentTransactionId: `tx-${randomUUID()}`, itemId: variant.sku, paidKurus: order.totalKurus }] })
      .where(eq(payments.orderId, order.id));
    await changeOrderStatus(order.id, "preparing", {});
    await changeOrderStatus(order.id, "shipped", { carrier: "Aras Kargo", trackingNumber: "1" });
    await changeOrderStatus(order.id, "delivered", {});
    const [item] = await db.query.orderItems.findMany({ where: (t, { eq: is }) => is(t.orderId, order.id) });
    const created = await createReturn({ orderId: order.id, customerId: null, reason: "change_mind", note: "", items: [{ orderItemId: item.id, quantity: 1 }] });
    assert.ok("number" in created);
    const [request] = await db.select().from(returnRequests).where(eq(returnRequests.number, created.number));
    await changeReturn(request.id, { next: "approved", note: "" });
    await changeReturn(request.id, { next: "received", restock: false });
    return { request, amount: request.proposedRefundKurus };
  };
  const provider = (result: "ok" | "unknown" | { error: string }) => {
    let calls = 0;
    const fake = { refund: async () => (calls++, result) } as unknown as PaymentProvider;
    return { fake, calls: () => calls };
  };

  const unknown = await prepared();
  const lost = provider("unknown");
  assert.match((await refundThroughProvider(unknown.request.id, unknown.amount, { provider: lost.fake })) ?? "", /yanıt alınamadı/);
  assert.match((await refundThroughProvider(unknown.request.id, unknown.amount, { provider: lost.fake })) ?? "", /bilinmiyor/);
  assert.equal(lost.calls(), 1);

  const refused = await prepared();
  const denied = provider({ error: "Reddedildi" });
  assert.match((await refundThroughProvider(refused.request.id, refused.amount, { provider: denied.fake })) ?? "", /reddetti/);
  const [line] = await db.select().from(refundLines).where(eq(refundLines.returnId, refused.request.id));
  assert.equal(line.status, "failed");

  const good = provider("ok");
  assert.equal(await refundThroughProvider(refused.request.id, refused.amount, { provider: good.fake }), null);
  const [done] = await db.select().from(returnRequests).where(eq(returnRequests.id, refused.request.id));
  assert.equal(done.status, "refunded");
  assert.match((await refundThroughProvider(refused.request.id, refused.amount, { provider: good.fake })) ?? "", /teslim alınmış/);
  assert.equal(good.calls(), 1);
});

test("raporlar ve öneriler çalışır, tarih aralığı bozulmaz", async () => {
  const range = reportRange("2026-01-10", "2026-01-12");
  assert.equal(range.fromText, "2026-01-10");
  assert.equal(range.toText, "2026-01-12");
  assert.equal((await salesByDay(range)).length, 3);
  const swapped = reportRange("2026-05-01", "2026-01-01");
  assert.ok(swapped.from < swapped.to);
  const wide = reportRange();
  const summary = await salesSummary(wide);
  assert.ok(summary.count > 0);
  assert.ok((await salesByProduct(wide)).length > 0);
  assert.ok((await salesByCategory(wide)).length > 0);
  assert.ok((await salesByCity(wide)).length > 0);
  await salesByPromotion(wide);
  assert.equal((await getSuggestions()).length, 4);
});

test("video bağlantısı yalnızca bilinen sitelerden gömülür", () => {
  assert.equal(videoEmbedUrl("https://www.youtube.com/watch?v=abcDEF12345"), "https://www.youtube-nocookie.com/embed/abcDEF12345");
  assert.equal(videoEmbedUrl("https://youtu.be/abcDEF12345"), "https://www.youtube-nocookie.com/embed/abcDEF12345");
  assert.equal(videoEmbedUrl("https://vimeo.com/123456789"), "https://player.vimeo.com/video/123456789");
  assert.equal(videoEmbedUrl("https://kotu.example/video"), null);
  assert.equal(videoEmbedUrl("http://youtube.com/watch?v=abcDEF12345"), null);
  assert.equal(videoEmbedUrl("javascript:alert(1)"), null);
});
