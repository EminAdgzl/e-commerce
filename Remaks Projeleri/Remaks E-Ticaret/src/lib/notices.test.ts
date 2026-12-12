// Ayrı test veritabanında (remaks_test) çalışır; sitenin verisine dokunmaz. Çalıştırma: npm run test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { coupons, customerNotices, customers, emailOutbox, pointsLedger, promotions, walletGifts } from "@/db/schema";
import { dueCampaignNotice, dueGiftNotice, markCampaignNoticeShown, markGiftNoticeShown } from "./notices";
import { giftWallet } from "./wallet";

async function member() {
  const email = `pencere-${randomUUID()}@ornek.test`;
  const [row] = await db.insert(customers).values({ email, passwordHash: "x", firstName: "Pen", lastName: "Cere" }).returning();
  return row;
}

test("hediye penceresi: ilk kez hemen, kapatınca 24 saat sonra yeniden; harcanınca çıkmaz", async () => {
  const customer = await member();
  try {
    assert.equal(await dueGiftNotice(customer.id), null);
    await giftWallet({ customerIds: [customer.id], amountKurus: 40_00, message: "", actor: "Test" });
    const first = await dueGiftNotice(customer.id);
    assert.ok(first && !first.reminder);

    // Pencere kapatılmadıysa (teknik aksilik) tekrar çıkar; kapatılınca 24 saat çıkmaz.
    assert.ok(await dueGiftNotice(customer.id));
    await markGiftNoticeShown(customer.id);
    assert.equal(await dueGiftNotice(customer.id), null);

    // 24 saat geçince hatırlatma olarak yeniden.
    await db.update(walletGifts).set({ seenAt: new Date(Date.now() - 25 * 3600_000) }).where(eq(walletGifts.customerId, customer.id));
    const again = await dueGiftNotice(customer.id);
    assert.ok(again && again.reminder);

    // Hediye tamamen harcandıysa hatırlatılmaz.
    await db.update(walletGifts).set({ remainingKurus: 0 }).where(eq(walletGifts.customerId, customer.id));
    assert.equal(await dueGiftNotice(customer.id), null);
  } finally {
    await db.delete(emailOutbox).where(eq(emailOutbox.toAddress, customer.email));
    await db.delete(pointsLedger).where(eq(pointsLedger.customerId, customer.id));
    await db.delete(customers).where(eq(customers.id, customer.id));
  }
});

test("kampanya penceresi: kişiye özel kupon gösterilir, kapatınca 24 saat beklenir, kullanılınca çıkmaz", async () => {
  const customer = await member();
  const [promotion] = await db
    .insert(promotions)
    .values({ name: "Sana özel %10", description: "Tüm sepette", kind: "coupon", discountType: "percent", value: 10, endsAt: new Date(Date.now() + 3 * 86_400_000) })
    .returning();
  const code = `OZEL-${randomUUID().slice(0, 6).toUpperCase()}`;
  const [coupon] = await db.insert(coupons).values({ promotionId: promotion.id, code, usageLimit: 1, customerId: customer.id }).returning();
  try {
    const first = await dueCampaignNotice(customer.id);
    assert.ok(first && !first.reminder);
    assert.equal(first.campaigns[0].code, code);
    await markCampaignNoticeShown(customer.id, first.campaigns.map((c) => c.key));
    assert.equal(await dueCampaignNotice(customer.id), null);
    await db.update(customerNotices).set({ lastShownAt: new Date(Date.now() - 25 * 3600_000) }).where(eq(customerNotices.customerId, customer.id));
    const again = await dueCampaignNotice(customer.id);
    assert.ok(again && again.reminder);
    await db.update(coupons).set({ usedCount: 1 }).where(eq(coupons.id, coupon.id));
    assert.equal(await dueCampaignNotice(customer.id), null);
  } finally {
    await db.delete(promotions).where(eq(promotions.id, promotion.id));
    await db.delete(customers).where(eq(customers.id, customer.id));
  }
});

test("hatırlatma aralığı bitişe yaklaştıkça sıklaşır", async () => {
  const { noticeEvery } = await import("./notices");
  const now = Date.now();
  const hour = 3600_000;
  assert.equal(noticeEvery("gift", new Date(now + 5 * 24 * hour), now), 6 * hour);
  assert.equal(noticeEvery("gift", new Date(now + 10 * hour), now), 2 * hour);
  assert.equal(noticeEvery("campaign", null, now), 8 * hour);
  assert.equal(noticeEvery("campaign", new Date(now + 5 * hour), now), 3 * hour);
});
