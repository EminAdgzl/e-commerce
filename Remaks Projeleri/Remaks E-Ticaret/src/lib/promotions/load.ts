import { and, asc, eq, gt, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { coupons, customerGroupMembers, orders, promotionCategories, promotionProducts, promotionRedemptions, promotions } from "@/db/schema";
import { normalizeCode } from "@/lib/text";
import type { EnginePromotion } from "./engine";

type Db = Pick<NodePgDatabase<typeof schema>, "select">;
type PromotionRow = typeof promotions.$inferSelect;

async function attachScopes(rows: PromotionRow[], conn: Db, coupon?: { id: number; code: string }) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  // Sıralı: işlem içindeyken tek bağlantı paylaşılır.
  const cats = await conn.select().from(promotionCategories).where(inArray(promotionCategories.promotionId, ids));
  const prods = await conn.select().from(promotionProducts).where(inArray(promotionProducts.promotionId, ids));
  return rows.map(
    (row): EnginePromotion => ({
      id: row.id,
      name: row.name,
      discountType: row.discountType,
      value: row.value,
      maxDiscountKurus: row.maxDiscountKurus,
      minCartKurus: row.minCartKurus,
      minQuantity: row.minQuantity,
      buyQuantity: row.buyQuantity,
      getQuantity: row.getQuantity,
      appliesTo: row.appliesTo,
      categoryIds: cats.filter((c) => c.promotionId === row.id).map((c) => c.categoryId),
      productIds: prods.filter((p) => p.promotionId === row.id).map((p) => p.productId),
      excludeDiscounted: row.excludeDiscounted,
      stackable: row.stackable,
      priority: row.priority,
      couponId: coupon?.id ?? null,
      code: coupon?.code ?? null,
    }),
  );
}

function liveNow() {
  const now = new Date();
  return and(
    eq(promotions.isActive, true),
    or(isNull(promotions.startsAt), lte(promotions.startsAt, now)),
    or(isNull(promotions.endsAt), gt(promotions.endsAt, now)),
  );
}

async function groupIdsOf(customerId: number | null, conn: Db) {
  if (!customerId) return [];
  const rows = await conn.select({ id: customerGroupMembers.groupId }).from(customerGroupMembers).where(eq(customerGroupMembers.customerId, customerId));
  return rows.map((row) => row.id);
}

/** Gruba özel kampanya yalnızca üyesine yüklenir; misafir görmez. */
export async function loadAutomaticPromotions(conn: Db = db, customerId: number | null = null) {
  const groupIds = await groupIdsOf(customerId, conn);
  const rows = await conn
    .select()
    .from(promotions)
    .where(
      and(
        eq(promotions.kind, "automatic"),
        liveNow(),
        groupIds.length ? or(isNull(promotions.customerGroupId), inArray(promotions.customerGroupId, groupIds)) : isNull(promotions.customerGroupId),
      ),
    )
    .orderBy(asc(promotions.id));
  return attachScopes(rows, conn);
}

export const COUPON_NOT_FOUND = "Bu kupon kodu geçerli değil.";

export type CouponContext = { customerId: number | null; email?: string | null };

// Sipariş kaydedilirken bu durumlardaki kullanımlar sayılır.
const COUNTED = ["pending_payment", "paid", "preparing", "shipped", "delivered"] as const;

/**
 * Kuponu ve müşteriye özel kurallarını denetler. Müşteri e-postası henüz bilinmiyorsa
 * e-postaya bağlı kurallar sipariş anında tekrar denetlenir.
 */
export async function resolveCoupon(
  rawCode: string,
  context: CouponContext,
  conn: Db = db,
): Promise<{ promotion: EnginePromotion | null; problem: string | null; couponId: number | null }> {
  const invalid = { promotion: null, couponId: null };
  const code = normalizeCode(rawCode);
  if (!code) return { ...invalid, problem: null };

  const [row] = await conn
    .select({ coupon: coupons, promotion: promotions })
    .from(coupons)
    .innerJoin(promotions, eq(promotions.id, coupons.promotionId))
    .where(and(eq(coupons.code, code), eq(coupons.isActive, true), eq(promotions.kind, "coupon"), liveNow()))
    .limit(1);
  if (!row) return { ...invalid, problem: COUPON_NOT_FOUND };

  const { coupon } = row;
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    return { ...invalid, problem: "Bu kuponun kullanım hakkı dolmuş." };
  }
  if (coupon.customerId !== null && coupon.customerId !== context.customerId) {
    return {
      ...invalid,
      problem: context.customerId ? "Bu kupon hesabına tanımlı değil." : "Bu kuponu kullanmak için giriş yap.",
    };
  }

  if (row.promotion.customerGroupId !== null) {
    if (!context.customerId) return { ...invalid, problem: "Bu kuponu kullanmak için giriş yap." };
    if (!(await groupIdsOf(context.customerId, conn)).includes(row.promotion.customerGroupId)) {
      return { ...invalid, problem: "Bu kupon hesabına tanımlı değil." };
    }
  }

  const email = context.email?.toLowerCase() ?? null;
  const who = [
    ...(context.customerId ? [eq(promotionRedemptions.customerId, context.customerId)] : []),
    ...(email ? [eq(promotionRedemptions.email, email)] : []),
  ];
  if (coupon.perCustomerLimit !== null && who.length > 0) {
    const [{ used }] = await conn
      .select({ used: sql<number>`count(*)::int` })
      .from(promotionRedemptions)
      .where(and(eq(promotionRedemptions.couponId, coupon.id), or(...who)));
    if (used >= coupon.perCustomerLimit) return { ...invalid, problem: "Bu kupon için kullanım hakkını doldurdun." };
  }

  if (coupon.firstOrderOnly) {
    const owner = [
      ...(context.customerId ? [eq(orders.customerId, context.customerId)] : []),
      ...(email ? [eq(orders.email, email)] : []),
    ];
    if (owner.length > 0) {
      const [{ count }] = await conn
        .select({ count: sql<number>`count(*)::int` })
        .from(orders)
        .where(and(or(...owner), inArray(orders.status, [...COUNTED])));
      if (count > 0) return { ...invalid, problem: "Bu kupon yalnızca ilk siparişte geçerli." };
    }
  }

  const [promotion] = await attachScopes([row.promotion], conn, { id: coupon.id, code: coupon.code });
  return { promotion, problem: null, couponId: coupon.id };
}

/** Müşteriye gösterilen, şu an geçerli kampanyalar. */
export async function listLivePromotions() {
  const now = new Date();
  return db
    .select()
    .from(promotions)
    .where(
      and(
        eq(promotions.isActive, true),
        eq(promotions.kind, "automatic"),
        // Gruba özel kampanyalar herkese açık listede görünmez.
        isNull(promotions.customerGroupId),
        or(isNull(promotions.startsAt), lte(promotions.startsAt, now)),
        or(isNull(promotions.endsAt), gte(promotions.endsAt, now)),
      ),
    )
    .orderBy(asc(promotions.priority));
}
