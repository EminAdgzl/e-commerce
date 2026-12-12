import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { favorites, orderItems, orders, productQuestions, productReviews, products, variants } from "@/db/schema";
import { rewardApprovedReview } from "@/lib/rewards";
import { notifyAdmins } from "@/lib/activity";

const MAX_OPEN_QUESTIONS = 5;

/** Herkese açık yerlerde soyad kısaltılır. */
export const publicName = (firstName: string, lastName: string) => `${firstName} ${lastName.charAt(0)}.`;

// ---------- Sorular ----------

export async function askQuestion(customer: { id: number; firstName: string; lastName: string }, productId: number, question: string) {
  return db.transaction(async (tx): Promise<string | null> => {
    const [product] = await tx.select({ name: products.name }).from(products).where(and(eq(products.id, productId), eq(products.status, "active"))).limit(1);
    if (!product) return "Ürün bulunamadı.";
    const [{ open }] = await tx
      .select({ open: sql<number>`count(*)::int` })
      .from(productQuestions)
      .where(and(eq(productQuestions.customerId, customer.id), eq(productQuestions.status, "pending")));
    if (open >= MAX_OPEN_QUESTIONS) return "Cevap bekleyen çok sorun var. Cevaplandıktan sonra tekrar sorabilirsin.";
    await tx.insert(productQuestions).values({ productId, customerId: customer.id, authorName: publicName(customer.firstName, customer.lastName), question });
    await notifyAdmins(tx, "question", `Yeni soru: ${product.name}`, "/admin/soru-yorum");
    return null;
  });
}

/** Cevap sitede görünür: ürünün soru-cevap bölümünde ve müşterinin Hesabım > Sorularım sayfasında. E-posta gönderilmez. */
export async function answerQuestion(id: number, answer: string): Promise<string | null> {
  const [row] = await db
    .update(productQuestions)
    .set({ answer, status: "answered", answeredAt: new Date() })
    .where(eq(productQuestions.id, id))
    .returning({ id: productQuestions.id });
  return row ? null : "Soru bulunamadı.";
}

/** Müşterinin kendi soruları (cevap bekleyenler dahil), en yeniden eskiye. */
export async function customerQuestions(customerId: number, productId?: number) {
  return db
    .select({
      id: productQuestions.id,
      question: productQuestions.question,
      answer: productQuestions.answer,
      status: productQuestions.status,
      createdAt: productQuestions.createdAt,
      answeredAt: productQuestions.answeredAt,
      productName: products.name,
      productSlug: products.slug,
    })
    .from(productQuestions)
    .innerJoin(products, eq(products.id, productQuestions.productId))
    .where(and(eq(productQuestions.customerId, customerId), productId ? eq(productQuestions.productId, productId) : undefined))
    .orderBy(desc(productQuestions.id))
    .limit(50);
}

export async function rejectQuestion(id: number) {
  await db.update(productQuestions).set({ status: "rejected" }).where(eq(productQuestions.id, id));
}

export function listPublicQuestions(productId: number) {
  return db
    .select()
    .from(productQuestions)
    .where(and(eq(productQuestions.productId, productId), eq(productQuestions.status, "answered")))
    .orderBy(desc(productQuestions.answeredAt))
    .limit(30);
}

// ---------- Yorumlar ----------

export type ReviewAccess = "ok" | "not-bought" | "already";

/** Yalnızca teslim almış müşteri yorumlar; bir ürüne bir yorum. */
export async function reviewAccess(customerId: number, productId: number): Promise<ReviewAccess> {
  const [existing] = await db
    .select({ id: productReviews.id })
    .from(productReviews)
    .where(and(eq(productReviews.customerId, customerId), eq(productReviews.productId, productId)))
    .limit(1);
  if (existing) return "already";
  const [bought] = await db
    .select({ id: orderItems.id })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .innerJoin(variants, eq(variants.id, orderItems.variantId))
    .where(and(eq(orders.customerId, customerId), eq(orders.status, "delivered"), eq(variants.productId, productId)))
    .limit(1);
  return bought ? "ok" : "not-bought";
}

export async function submitReview(
  customer: { id: number; firstName: string; lastName: string },
  input: { productId: number; rating: number; comment: string; images: string[] },
): Promise<string | null> {
  const access = await reviewAccess(customer.id, input.productId);
  if (access === "already") return "Bu ürünü zaten değerlendirdin.";
  if (access === "not-bought") return "Yalnızca teslim aldığın ürünleri değerlendirebilirsin.";
  return db.transaction(async (tx) => {
    const created = await tx
      .insert(productReviews)
      .values({ ...input, customerId: customer.id, authorName: publicName(customer.firstName, customer.lastName) })
      .onConflictDoNothing()
      .returning({ id: productReviews.id });
    if (created.length === 0) return "Bu ürünü zaten değerlendirdin.";
    const [product] = await tx.select({ name: products.name }).from(products).where(eq(products.id, input.productId));
    await notifyAdmins(tx, "review", `Yeni yorum (${input.rating}/5): ${product?.name ?? ""}`, "/admin/soru-yorum?sekme=yorum");
    return null;
  });
}

/** Ürünün puanı yalnızca onay durumu değişince oynar: iki kez sayılmaz. */
export async function moderateReview(id: number, next: "approved" | "rejected", reply?: string | null): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [review] = await tx.select().from(productReviews).where(eq(productReviews.id, id)).for("update");
    if (!review) return "Yorum bulunamadı.";
    const wasApproved = review.status === "approved";
    const sign = next === "approved" && !wasApproved ? 1 : next === "rejected" && wasApproved ? -1 : 0;
    await tx.update(productReviews).set({ status: next, reply: reply === undefined ? review.reply : reply }).where(eq(productReviews.id, id));
    if (sign !== 0) {
      await tx
        .update(products)
        .set({ ratingSum: sql`${products.ratingSum} + ${sign * review.rating}`, ratingCount: sql`${products.ratingCount} + ${sign}` })
        .where(eq(products.id, review.productId));
    }
    // Sitede yazılan yorum onaylanınca yazana RemiPara (bir kez).
    if (next === "approved") await rewardApprovedReview(tx, review);
    return null;
  });
}

/**
 * Yalnızca bu sitede yazılmış onaylı değerlendirmelerin puanı. Arama motoruna (yapısal veri) bu verilir:
 * başka sitelerden aktarılan puanlar Google'ın kurallarına göre yıldız olarak gösterilemez.
 */
export async function siteRating(productId: number) {
  const [row] = await db
    .select({ sum: sql<number>`coalesce(sum(${productReviews.rating}), 0)::int`, count: sql<number>`count(*)::int` })
    .from(productReviews)
    .where(and(eq(productReviews.productId, productId), eq(productReviews.status, "approved"), eq(productReviews.source, "site")));
  return row ?? { sum: 0, count: 0 };
}

// ---------- Favoriler ----------

async function lowestPrice(productId: number) {
  const [row] = await db
    .select({ price: sql<number | null>`min(${variants.priceKurus})` })
    .from(variants)
    .where(and(eq(variants.productId, productId), eq(variants.isActive, true)));
  return row?.price ?? null;
}

export async function toggleFavorite(customerId: number, productId: number): Promise<boolean | null> {
  const removed = await db
    .delete(favorites)
    .where(and(eq(favorites.customerId, customerId), eq(favorites.productId, productId)))
    .returning({ productId: favorites.productId });
  if (removed.length) return false;
  const price = await lowestPrice(productId);
  if (price === null) return null;
  await db.insert(favorites).values({ customerId, productId, priceAtAddKurus: price }).onConflictDoNothing();
  return true;
}

export async function favoriteIds(customerId: number) {
  const rows = await db.select({ id: favorites.productId }).from(favorites).where(eq(favorites.customerId, customerId));
  return rows.map((row) => row.id);
}

export function listFavorites(customerId: number) {
  return db.select().from(favorites).where(eq(favorites.customerId, customerId)).orderBy(desc(favorites.createdAt)).limit(200);
}

// ---------- Birlikte alınanlar ----------

/** Aynı siparişte en sık geçen diğer ürünler. */
export async function boughtTogetherIds(productId: number, limit = 4) {
  const own = db
    .select({ orderId: orderItems.orderId })
    .from(orderItems)
    .innerJoin(variants, eq(variants.id, orderItems.variantId))
    .where(eq(variants.productId, productId));
  const rows = await db
    .select({ id: variants.productId, times: sql<number>`count(distinct ${orderItems.orderId})::int` })
    .from(orderItems)
    .innerJoin(variants, eq(variants.id, orderItems.variantId))
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .innerJoin(products, eq(products.id, variants.productId))
    .where(
      and(
        inArray(orderItems.orderId, own),
        sql`${variants.productId} <> ${productId}`,
        eq(products.status, "active"),
        notInArray(orders.status, ["pending_payment", "payment_failed", "expired", "cancelled"]),
      ),
    )
    .groupBy(variants.productId)
    .orderBy(desc(sql`count(distinct ${orderItems.orderId})`), asc(variants.productId))
    .limit(limit);
  return rows.map((row) => row.id);
}
