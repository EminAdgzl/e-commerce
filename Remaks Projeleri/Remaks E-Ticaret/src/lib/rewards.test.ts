// Ayrı test veritabanında (remaks_test) çalışır; sitenin verisine dokunmaz. Çalıştırma: npm run test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, emailOutbox, orders, pointsLedger, productReviews, products, walletGifts } from "@/db/schema";
import { moderateReview } from "./engagement";
import { changeOrderStatus } from "./orders/service";
import { attachReferral, cleanBirthDate, referralCodeOf, sendBirthdayGifts } from "./rewards";
import { DEFAULT_SETTINGS, saveSiteSettings } from "./settings";

before(async () => {
  await saveSiteSettings({ ...DEFAULT_SETTINGS, loyalty: { ...DEFAULT_SETTINGS.loyalty, enabled: true, signupPoints: 0, firstOrderPoints: 0, earnTiers: [], earnPercent: 0 } });
});

async function member(extra: Partial<typeof customers.$inferInsert> = {}) {
  const email = `odul-${randomUUID()}@ornek.test`;
  const [row] = await db.insert(customers).values({ email, passwordHash: "x", firstName: "Ödül", lastName: "Deneme", ...extra }).returning();
  return row;
}
const balance = async (id: number) => (await db.select().from(customers).where(eq(customers.id, id)))[0].pointsKurus;
async function cleanup(ids: number[]) {
  for (const id of ids) {
    const [row] = await db.select({ email: customers.email }).from(customers).where(eq(customers.id, id));
    if (row) await db.delete(emailOutbox).where(eq(emailOutbox.toAddress, row.email));
    await db.delete(pointsLedger).where(eq(pointsLedger.customerId, id));
    await db.delete(orders).where(eq(orders.customerId, id));
    await db.delete(customers).where(eq(customers.id, id));
  }
}

test("yorum onaylanınca bir kez RemiPara: fotoğraflıya ek", async () => {
  const customer = await member();
  const [product] = await db.select({ id: products.id }).from(products).limit(1);
  const [review] = await db
    .insert(productReviews)
    .values({ productId: product.id, customerId: customer.id, authorName: "Ödül D.", rating: 5, comment: "Güzel", images: ["a".repeat(32) + ".webp"] })
    .returning();
  try {
    assert.equal(await moderateReview(review.id, "approved"), null);
    assert.equal(await balance(customer.id), 50_00, "25 yorum + 25 fotoğraf");
    await moderateReview(review.id, "rejected");
    await moderateReview(review.id, "approved");
    assert.equal(await balance(customer.id), 50_00, "yeniden onay ikinci kez ödül vermez");
  } finally {
    await moderateReview(review.id, "rejected");
    await db.delete(productReviews).where(eq(productReviews.id, review.id));
    await cleanup([customer.id]);
  }
});

test("davet: kod üretilir, kendini davet edemez, ilk teslimde ikisine de yüklenir", async () => {
  const inviter = await member();
  const friend = await member();
  try {
    const code = await referralCodeOf(inviter.id);
    assert.match(code, /^REMI-[A-Z0-9]{6}$/);
    assert.equal(await referralCodeOf(inviter.id), code, "kod sabit kalır");
    assert.equal(await attachReferral(inviter.id, code), false);
    assert.equal(await attachReferral(friend.id, code.toLowerCase()), true);

    const key = randomUUID();
    const [order] = await db
      .insert(orders)
      .values({ number: `TEST-${key.slice(0, 10)}`, checkoutKey: key, accessToken: key, customerId: friend.id, email: friend.email, fullName: "Ödül", phone: "0500", city: "İzmir", district: "Bornova", addressLine: "Adres", status: "shipped", subtotalKurus: 1000_00, totalKurus: 1000_00, legalVersion: "test", expiresAt: new Date() })
      .returning();
    assert.equal(await changeOrderStatus(order.id, "delivered", {}), null);
    assert.equal(await balance(inviter.id), 50_00);
    assert.equal(await balance(friend.id), 50_00);
  } finally {
    await cleanup([friend.id, inviter.id]);
  }
});

test("doğum günü: o gün 7 gün geçerli hediye, yılda bir kez", async () => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const customer = await member({ birthDate: `1990-${today.slice(5)}` });
  try {
    assert.ok((await sendBirthdayGifts()) >= 1);
    await sendBirthdayGifts();
    assert.equal(await balance(customer.id), 50_00, "aynı yıl ikinci kez verilmez");
    const [gift] = await db.select().from(walletGifts).where(eq(walletGifts.customerId, customer.id));
    assert.equal(gift.remainingKurus, 50_00);
    assert.equal(cleanBirthDate("1990-02-30"), null);
    assert.equal(cleanBirthDate("2000-02-29"), "2000-02-29");
  } finally {
    await cleanup([customer.id]);
  }
});
