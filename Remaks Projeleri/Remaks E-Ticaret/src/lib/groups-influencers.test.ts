// Ayrı test veritabanında (remaks_test) çalışır; sitenin verisine dokunmaz. Çalıştırma: npm run test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { coupons, customerGroupMembers, customerGroups, customers, influencers, orderItems, orders, products, promotionRedemptions, promotions, returnRequests, variants } from "@/db/schema";
import { buildQuote } from "@/lib/checkout/quote";
import { addMembersByEmail, deleteGroup } from "@/lib/customer-groups";
import { commissionLines, commissionOf, isConfirmed, newPortalToken, paidTotals, recordPayout, summarize } from "@/lib/influencers";
import { applyPaymentResult, changeOrderStatus, placeOrder } from "@/lib/orders/service";
import { couponAttemptsBlocked, noteCouponResult } from "@/lib/promotions/attempts";
import { COUPON_NOT_FOUND, listLivePromotions } from "@/lib/promotions/load";
import { changeReturn, createReturn } from "@/lib/returns/service";

async function customer() {
  const [row] = await db.insert(customers).values({ email: `test-${randomUUID()}@ornek.test`, passwordHash: "x", firstName: "Test", lastName: "Kişi" }).returning();
  return row;
}

async function variant() {
  const [row] = await db
    .select({ variant: variants })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.status, "active"), eq(variants.isActive, true)))
    .limit(1)
    .offset(Math.floor(Math.random() * 100));
  await db.update(variants).set({ stock: 10 }).where(eq(variants.id, row.variant.id));
  return row.variant;
}

const uniqueCode = () => `T${randomUUID().slice(0, 8).toUpperCase()}`;

test("gruba özel kampanya yalnızca üyeye uygulanır ve herkese açık listede görünmez", async () => {
  const [group] = await db.insert(customerGroups).values({ name: `Grup ${randomUUID()}` }).returning();
  const [promo] = await db.insert(promotions).values({ name: "Grup testi", kind: "automatic", discountType: "percent", value: 25, customerGroupId: group.id }).returning();
  try {
    const [member, stranger] = [await customer(), await customer()];
    const result = await addMembersByEmail(group.id, [member.email.toUpperCase(), " ", "yok@ornek.test", member.email]);
    assert.equal(result.added, 1);
    assert.deepEqual(result.missing, ["yok@ornek.test"]);
    assert.equal((await addMembersByEmail(group.id, [member.email])).added, 0);

    const row = await variant();
    const cart = [{ variantId: row.id, quantity: 1 }];
    const quoteOf = (id: number | null) => buildQuote(cart, null, { customerId: id, email: null });
    const applied = async (id: number | null) => (await quoteOf(id)).applied.some((a) => a.promotionId === promo.id);
    assert.equal(await applied(member.id), true);
    assert.equal(await applied(stranger.id), false);
    assert.equal(await applied(null), false);
    assert.ok(!(await listLivePromotions()).some((p) => p.id === promo.id));

    // Kampanyası olan grup silinemez: silinirse indirim herkese açılırdı.
    assert.match((await deleteGroup(group.id)) ?? "", /kampanyası/);
    await db.delete(customerGroupMembers).where(eq(customerGroupMembers.groupId, group.id));
    assert.equal(await applied(member.id), false);
  } finally {
    await db.delete(promotions).where(eq(promotions.id, promo.id));
    assert.equal(await deleteGroup(group.id), null);
  }
});

test("gruba özel kupon üye olmayana çalışmaz", async () => {
  const [group] = await db.insert(customerGroups).values({ name: `Grup ${randomUUID()}` }).returning();
  const [promo] = await db.insert(promotions).values({ name: "Grup kuponu", kind: "coupon", discountType: "percent", value: 10, customerGroupId: group.id }).returning();
  const code = uniqueCode();
  await db.insert(coupons).values({ promotionId: promo.id, code });
  const [member, stranger] = [await customer(), await customer()];
  await addMembersByEmail(group.id, [member.email]);
  const row = await variant();
  const cart = [{ variantId: row.id, quantity: 1 }];
  assert.equal((await buildQuote(cart, code, { customerId: member.id, email: null })).couponCode, code);
  assert.match((await buildQuote(cart, code, { customerId: stranger.id, email: null })).couponProblem ?? "", /tanımlı değil/);
  assert.match((await buildQuote(cart, code, { customerId: null, email: null })).couponProblem ?? "", /giriş yap/);
  await db.delete(promotions).where(eq(promotions.id, promo.id));
  await deleteGroup(group.id);
});

test("kupon denemesi: yanlış kod sınırı aşınca kilitlenir, başka adres etkilenmez", async () => {
  const ip = `test-${randomUUID()}`;
  for (let i = 0; i < 19; i++) await noteCouponResult(ip, COUPON_NOT_FOUND);
  assert.equal(await couponAttemptsBlocked(ip), false);
  // Dolmuş kupon sayılmaz.
  await noteCouponResult(ip, "Bu kuponun kullanım hakkı dolmuş.");
  assert.equal(await couponAttemptsBlocked(ip), false);
  await noteCouponResult(ip, COUPON_NOT_FOUND);
  assert.equal(await couponAttemptsBlocked(ip), true);
  assert.equal(await couponAttemptsBlocked(`test-${randomUUID()}`), false);
  assert.equal(await couponAttemptsBlocked(null), false);
});

test("komisyon: kargo ve iade düşülür, cayma süresi dolmadan kesinleşmez", () => {
  const base = { totalKurus: 1149_90, shippingKurus: 149_90, refundedKurus: 0, commissionBps: 750 };
  assert.deepEqual(commissionOf(base), { baseKurus: 1000_00, commissionKurus: 75_00 });
  assert.equal(commissionOf({ ...base, refundedKurus: 500_00 }).commissionKurus, 37_50);
  assert.equal(commissionOf({ ...base, refundedKurus: 5000_00 }).commissionKurus, 0);
  const now = Date.now();
  const day = 86_400_000;
  assert.equal(isConfirmed({ status: "delivered", deliveredAt: new Date(now - 13 * day) }, now), false);
  assert.equal(isConfirmed({ status: "delivered", deliveredAt: new Date(now - 15 * day) }, now), true);
  assert.equal(isConfirmed({ status: "shipped", deliveredAt: null }, now), false);
});

test("influencer: oran siparişte dondurulur, iptalde düşer, iade komisyonu azaltır, ödeme bakiyeyi aşamaz", async () => {
  const [partner] = await db.insert(influencers).values({ name: "Test", commissionBps: 1000, portalToken: newPortalToken() }).returning();
  const [promo] = await db.insert(promotions).values({ name: "Influencer testi", kind: "coupon", discountType: "percent", value: 10 }).returning();
  const code = uniqueCode();
  await db.insert(coupons).values({ promotionId: promo.id, code, influencerId: partner.id });

  const place = async () => {
    const row = await variant();
    const cart = [{ variantId: row.id, quantity: 1 }];
    const email = `test-${randomUUID()}@ornek.test`;
    const quote = await buildQuote(cart, code, { customerId: null, email });
    const result = await placeOrder({
      checkoutKey: randomUUID(), cart, couponCode: code, expectedTotalKurus: quote.totalKurus, customerId: null, paymentMethod: "card",
      details: { email, fullName: "Test Müşteri", phone: "05321234567", city: "İzmir", district: "Bornova", addressLine: "Örnek mahallesi 1", note: "" },
    });
    assert.ok(result.ok, result.ok ? "" : result.error);
    const [redemption] = await db.select().from(promotionRedemptions).where(and(eq(promotionRedemptions.influencerId, partner.id), eq(promotionRedemptions.email, email)));
    const [order] = await db.select().from(orders).where(eq(orders.id, redemption.orderId));
    const [payment] = await db.query.payments.findMany({ where: (t, { eq: is }) => is(t.orderId, order.id) });
    await applyPaymentResult(payment.provider, { reference: payment.reference, success: true, amountKurus: payment.amountKurus, failureReason: null });
    return order;
  };

  const kept = await place();
  const cancelled = await place();
  await db.update(influencers).set({ commissionBps: 5000 }).where(eq(influencers.id, partner.id));

  // Ödenen siparişler görünür, oran sipariş anındaki gibi.
  let lines = await commissionLines([partner.id]);
  assert.equal(lines.length, 2);
  assert.ok(lines.every((line) => line.commissionBps === 1000));

  await changeOrderStatus(cancelled.id, "cancelled", {});
  lines = await commissionLines([partner.id]);
  assert.deepEqual(lines.map((line) => line.orderId), [kept.id]);

  await changeOrderStatus(kept.id, "preparing", {});
  await changeOrderStatus(kept.id, "shipped", { carrier: "Aras Kargo", trackingNumber: "1" });
  await changeOrderStatus(kept.id, "delivered", {});
  const fresh = (await db.select().from(orders).where(eq(orders.id, kept.id)))[0];
  const full = commissionOf({ totalKurus: fresh.totalKurus, shippingKurus: fresh.shippingKurus, refundedKurus: 0, commissionBps: 1000 }).commissionKurus;

  // Yeni teslim: bekliyor, ödeme kaydedilemez.
  let summary = summarize(await commissionLines([partner.id]), 0);
  assert.equal(summary.pendingKurus, full);
  assert.equal(summary.confirmedKurus, 0);
  assert.match((await recordPayout(partner.id, 100, "", "Test")) ?? "", /Kesinleşen bakiye/);

  // İade: komisyon iade kadar düşer.
  const [item] = await db.select().from(orderItems).where(eq(orderItems.orderId, kept.id));
  const created = await createReturn({ orderId: kept.id, customerId: null, reason: "change_mind", note: "", items: [{ orderItemId: item.id, quantity: 1 }] });
  assert.ok("number" in created);
  const [request] = await db.select().from(returnRequests).where(eq(returnRequests.number, created.number));
  await changeReturn(request.id, { next: "approved", note: "" });
  await changeReturn(request.id, { next: "received", restock: false });
  const refund = Math.floor((fresh.totalKurus - fresh.shippingKurus) / 2);
  assert.equal(await changeReturn(request.id, { next: "refunded", refundKurus: refund }), null);
  const remaining = commissionOf({ totalKurus: fresh.totalKurus, shippingKurus: fresh.shippingKurus, refundedKurus: refund, commissionBps: 1000 }).commissionKurus;
  assert.equal(summarize(await commissionLines([partner.id]), 0).pendingKurus, remaining);

  // Cayma süresi geçince kesinleşir; ödeme bakiyeyi aşamaz.
  await db.update(orders).set({ deliveredAt: new Date(Date.now() - 20 * 86_400_000) }).where(eq(orders.id, kept.id));
  summary = summarize(await commissionLines([partner.id]), 0);
  assert.equal(summary.confirmedKurus, remaining);
  assert.match((await recordPayout(partner.id, remaining + 1, "", "Test")) ?? "", /Kesinleşen bakiye/);
  // Aynı anda iki kayıt bakiyeyi birlikte aşamaz: biri geçer, biri reddedilir.
  const results = await Promise.all([recordPayout(partner.id, remaining, "Havale", "Test"), recordPayout(partner.id, remaining, "Havale", "Test")]);
  assert.equal(results.filter((result) => result === null).length, 1);
  assert.equal((await paidTotals([partner.id])).get(partner.id), remaining);
  assert.match((await recordPayout(partner.id, 1, "", "Test")) ?? "", /Kesinleşen bakiye/);
  assert.equal(summarize(await commissionLines([partner.id]), remaining).balanceKurus, 0);
});
