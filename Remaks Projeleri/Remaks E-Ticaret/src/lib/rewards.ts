// RemiPara ödülleri: onaylanan yorum, arkadaşını davet et ve doğum günü.
// Yorum ve davet ödülü "kazanılan" RemiPara'dır (süresi dolmaz); doğum günü 7 gün geçerli hediyedir.
import { randomInt } from "node:crypto";
import { and, eq, gte, inArray, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { customers, orderItems, orders, productReviews, products, variants } from "@/db/schema";
import { queueEmail } from "@/lib/mail";
import { formatPoints, grantPoints, KURUS_PER_POINT, WALLET_NAME } from "@/lib/points";
import { getSiteSettings } from "@/lib/settings";
import { siteUrl } from "@/lib/site-url";
import { giftWallet } from "@/lib/wallet";

type Tx = Pick<NodePgDatabase<typeof schema>, "select" | "insert" | "update">;

// ---------- Yorum ödülü ----------

/** Onaylanan yorum için ödül tutarı (kuruş): fotoğraflı yoruma ek. */
export function reviewRewardKurus(loyalty: { reviewPoints: number; reviewPhotoPoints: number }, hasPhotos: boolean) {
  return (loyalty.reviewPoints + (hasPhotos ? loyalty.reviewPhotoPoints : 0)) * KURUS_PER_POINT;
}

/**
 * Sitede yazılan yorum ilk kez onaylanınca müşteriye RemiPara yüklenir ve haber verilir.
 * Aynı yorum için bir kez (reddedilip yeniden onaylansa da).
 */
export async function rewardApprovedReview(tx: Tx, review: typeof productReviews.$inferSelect) {
  if (review.source !== "site" || !review.customerId) return;
  const site = await getSiteSettings(tx);
  if (!site.loyalty.enabled) return;
  const amount = reviewRewardKurus(site.loyalty, review.images.length > 0);
  if (amount <= 0) return;
  const [product] = await tx.select({ name: products.name, slug: products.slug }).from(products).where(eq(products.id, review.productId));
  const ok = await grantPoints(tx, { customerId: review.customerId, kurus: amount, reason: `Yorum ödülü: ${product?.name ?? "ürün"}`, dedupeKey: `review:${review.id}` });
  if (!ok) return;
  const [customer] = await tx.select({ email: customers.email, firstName: customers.firstName }).from(customers).where(eq(customers.id, review.customerId));
  if (customer) {
    await queueEmail(
      tx,
      `review-reward:${review.id}`,
      customer.email,
      `Yorumun yayında, ${formatPoints(amount)} senin!`,
      `Merhaba ${customer.firstName},\n\n${product?.name ?? "Ürün"} için yazdığın yorum yayına alındı, teşekkürler. Cüzdanına ${formatPoints(amount)} yükledik (1 ${WALLET_NAME} = 1 TL).\n\nCüzdanın: ${siteUrl()}/hesabim/puanlarim`,
    );
  }
}

/**
 * Teslimden 3 gün sonra (30 güne kadar) yorum isteği: henüz yorumlanmamış ürünleri ve ödülü söyler.
 * Sipariş başına bir kez gider.
 */
export async function sendReviewRequests(limit = 100) {
  const site = await getSiteSettings();
  const now = Date.now();
  const rows = await db
    .select({ id: orders.id, number: orders.number, email: orders.email, customerId: orders.customerId, fullName: orders.fullName })
    .from(orders)
    .where(and(eq(orders.status, "delivered"), isNotNull(orders.customerId), lte(orders.deliveredAt, new Date(now - 3 * 86_400_000)), gte(orders.deliveredAt, new Date(now - 30 * 86_400_000))))
    .limit(limit);
  let sent = 0;
  for (const order of rows) {
    const items = await db
      .select({ productId: variants.productId, name: products.name, slug: products.slug })
      .from(orderItems)
      .innerJoin(variants, eq(variants.id, orderItems.variantId))
      .innerJoin(products, eq(products.id, variants.productId))
      .where(eq(orderItems.orderId, order.id));
    if (!items.length || !order.customerId) continue;
    const reviewed = await db
      .select({ productId: productReviews.productId })
      .from(productReviews)
      .where(and(eq(productReviews.customerId, order.customerId), inArray(productReviews.productId, items.map((item) => item.productId))));
    const todo = items.filter((item) => !reviewed.some((row) => row.productId === item.productId));
    if (!todo.length) continue;
    const reward = site.loyalty.enabled && site.loyalty.reviewPoints > 0
      ? `Onaylanan her yoruma ${site.loyalty.reviewPoints} ${WALLET_NAME}${site.loyalty.reviewPhotoPoints > 0 ? `, fotoğraf eklersen ${site.loyalty.reviewPoints + site.loyalty.reviewPhotoPoints} ${WALLET_NAME}` : ""} hediye.`
      : "";
    await db.transaction((tx) =>
      queueEmail(
        tx,
        `review-ask:${order.id}`,
        order.email,
        reward ? `Ürününü nasıl buldun? Yorum yaz, ${site.loyalty.reviewPoints} ${WALLET_NAME} kazan` : "Ürününü nasıl buldun?",
        [
          `Merhaba ${order.fullName.split(" ")[0]},`,
          "",
          `${order.number} numaralı siparişin elinde. Birkaç cümleyle deneyimini yazar mısın? Diğer müşterilere çok yardımı oluyor.`,
          reward,
          "",
          ...todo.map((item) => `- ${item.name}: ${siteUrl()}/urun/${item.slug}#yorumlar`),
        ]
          .filter((line, index, all) => line !== "" || all[index - 1] !== "")
          .join("\n"),
      ),
    );
    sent += 1;
  }
  return sent;
}

// ---------- Arkadaşını davet et ----------

const CODE_ALPHABET = "ABCDEFGHJKLMNPRSTUVYZ23456789";

/** Müşterinin davet kodu: yoksa üretilir (REMI-XXXXXX). */
export async function referralCodeOf(customerId: number) {
  const [row] = await db.select({ code: customers.referralCode }).from(customers).where(eq(customers.id, customerId));
  if (row?.code) return row.code;
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = `REMI-${Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("")}`;
    const [updated] = await db
      .update(customers)
      .set({ referralCode: code })
      .where(and(eq(customers.id, customerId), isNull(customers.referralCode)))
      .returning({ code: customers.referralCode })
      .catch(() => [undefined]);
    if (updated?.code) return updated.code;
    const [again] = await db.select({ code: customers.referralCode }).from(customers).where(eq(customers.id, customerId));
    if (again?.code) return again.code;
  }
  throw new Error("Davet kodu üretilemedi");
}

/** Yeni üye bir davet koduyla geldiyse davet edeni kaydeder (kendini davet edemez). */
export async function attachReferral(newCustomerId: number, rawCode: string | undefined | null) {
  const code = (rawCode ?? "").trim().toUpperCase();
  if (!/^REMI-[A-Z0-9]{6}$/.test(code)) return false;
  const [inviter] = await db.select({ id: customers.id }).from(customers).where(eq(customers.referralCode, code));
  if (!inviter || inviter.id === newCustomerId) return false;
  const [updated] = await db
    .update(customers)
    .set({ referredBy: inviter.id })
    .where(and(eq(customers.id, newCustomerId), isNull(customers.referredBy)))
    .returning({ id: customers.id });
  return Boolean(updated);
}

/**
 * Davetle gelen müşterinin ilk siparişi teslim edilince iki tarafa da RemiPara yüklenir (bir kez).
 * Sipariş durumu "teslim edildi" yapılırken aynı işlemin içinde çağrılır.
 */
export async function rewardReferral(tx: Tx, customerId: number, orderId: number) {
  const [friend] = await tx.select({ referredBy: customers.referredBy, firstName: customers.firstName, email: customers.email }).from(customers).where(eq(customers.id, customerId));
  if (!friend?.referredBy) return;
  const [earlier] = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.customerId, customerId), eq(orders.status, "delivered"), ne(orders.id, orderId)))
    .limit(1);
  if (earlier) return;
  const site = await getSiteSettings(tx);
  if (!site.loyalty.enabled) return;
  const inviterKurus = site.loyalty.referralPoints * KURUS_PER_POINT;
  const friendKurus = site.loyalty.referralFriendPoints * KURUS_PER_POINT;
  const [inviter] = await tx.select({ email: customers.email, firstName: customers.firstName }).from(customers).where(eq(customers.id, friend.referredBy));
  if (inviterKurus > 0 && (await grantPoints(tx, { customerId: friend.referredBy, orderId, kurus: inviterKurus, reason: `Davet ödülü: ${friend.firstName} ilk alışverişini yaptı`, dedupeKey: `referral:${customerId}` })) && inviter) {
    await queueEmail(tx, `referral-reward:${customerId}`, inviter.email, `Davet ettiğin arkadaşın alışveriş yaptı: ${formatPoints(inviterKurus)} senin!`, `Merhaba ${inviter.firstName},\n\n${friend.firstName} davetinle üye oldu ve ilk siparişini teslim aldı. Cüzdanına ${formatPoints(inviterKurus)} yükledik.\n\nDaha çok davet et: ${siteUrl()}/hesabim/davet`);
  }
  if (friendKurus > 0) {
    await grantPoints(tx, { customerId, orderId, kurus: friendKurus, reason: "Davetle gelen hoş geldin ödülü", dedupeKey: `referral-friend:${customerId}` });
  }
}

/** Davet sayfası: davet ettiklerin ve durumları. */
export async function referralSummary(customerId: number) {
  const friends = await db
    .select({
      id: customers.id,
      firstName: customers.firstName,
      createdAt: customers.createdAt,
      delivered: sql<number>`(select count(*)::int from orders o where o.customer_id = ${customers.id} and o.status = 'delivered')`,
    })
    .from(customers)
    .where(eq(customers.referredBy, customerId))
    .orderBy(sql`${customers.createdAt} desc`)
    .limit(100);
  return friends;
}

// ---------- Doğum günü ----------

/** "AAAA-AA-GG" ya da boş. Yıl bilinmiyorsa 2000 yazılır; yalnızca ay-gün kullanılır. */
export function cleanBirthDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (y < 1900 || y > new Date().getFullYear()) return null;
  return value.trim();
}

/** Bugün doğum günü olan üyelere 7 gün geçerli hediye RemiPara (yılda bir kez). */
export async function sendBirthdayGifts(now = new Date()) {
  const site = await getSiteSettings();
  if (!site.loyalty.enabled || site.loyalty.birthdayPoints <= 0) return 0;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(now); // AAAA-AA-GG
  const year = today.slice(0, 4);
  const monthDay = today.slice(5);
  // 29 Şubat doğumlular artık olmayan yıllarda 28 Şubat'ta kutlanır.
  const leap = (Number(year) % 4 === 0 && Number(year) % 100 !== 0) || Number(year) % 400 === 0;
  const days = monthDay === "02-28" && !leap ? ["02-28", "02-29"] : [monthDay];
  const rows = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(isNotNull(customers.birthDate), inArray(sql`substring(${customers.birthDate} from 6 for 5)`, days)));
  let given = 0;
  for (const row of rows) {
    given += await giftWallet({
      customerIds: [row.id],
      amountKurus: site.loyalty.birthdayPoints * KURUS_PER_POINT,
      message: "Doğum günün kutlu olsun! Remi'den sana hediye.",
      actor: "Doğum günü",
      dedupeKey: (id) => `birthday:${id}:${year}`,
    });
  }
  return given;
}
