import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { categories, orderItems, orders, products, promotionRedemptions, returnRequests, variants } from "@/db/schema";
import { startOfIstanbulDay } from "@/lib/orders/admin-query";

const SOLD = ["paid", "preparing", "shipped", "delivered"] as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS = 366;
const ROW_LIMIT = 500;

const isoDay = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(date);
const dayStart = (value: string) => new Date(`${value}T00:00:00+03:00`);

/** Tarih aralığı: bitiş günü dahildir, hatalı girişte son 30 gün kullanılır. */
export function reportRange(rawFrom?: string, rawTo?: string) {
  const valid = (value?: string) => Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(dayStart(value).getTime()));
  const defaultEnd = new Date(startOfIstanbulDay().getTime() + DAY_MS);
  const to = valid(rawTo) ? new Date(dayStart(rawTo!).getTime() + DAY_MS) : defaultEnd;
  let from = valid(rawFrom) ? dayStart(rawFrom!) : new Date(to.getTime() - 30 * DAY_MS);
  if (from >= to) from = new Date(to.getTime() - DAY_MS);
  if (to.getTime() - from.getTime() > MAX_DAYS * DAY_MS) from = new Date(to.getTime() - MAX_DAYS * DAY_MS);
  return { from, to, fromText: isoDay(from), toText: isoDay(new Date(to.getTime() - 1)) };
}

type Range = { from: Date; to: Date };
const soldIn = ({ from, to }: Range) => and(inArray(orders.status, [...SOLD]), gte(orders.paidAt, from), lt(orders.paidAt, to));
const lineRevenue = sql<string>`sum(${orderItems.unitPriceKurus} * ${orderItems.quantity} - ${orderItems.discountKurus})`;

export async function salesSummary(range: Range) {
  const [totals] = await db
    .select({
      revenue: sql<string>`coalesce(sum(${orders.totalKurus}), 0)`,
      count: sql<number>`count(*)::int`,
      discount: sql<string>`coalesce(sum(${orders.discountKurus}), 0)`,
      shipping: sql<string>`coalesce(sum(${orders.shippingKurus}), 0)`,
    })
    .from(orders)
    .where(soldIn(range));
  const [refund] = await db
    .select({ total: sql<string>`coalesce(sum(${returnRequests.refundKurus}), 0)`, count: sql<number>`count(*)::int` })
    .from(returnRequests)
    .where(and(eq(returnRequests.status, "refunded"), gte(returnRequests.updatedAt, range.from), lt(returnRequests.updatedAt, range.to)));
  const [cancelled] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(orders)
    .where(and(eq(orders.status, "cancelled"), gte(orders.createdAt, range.from), lt(orders.createdAt, range.to)));
  const revenue = Number(totals.revenue);
  return {
    revenue,
    count: totals.count,
    discount: Number(totals.discount),
    shipping: Number(totals.shipping),
    refunded: Number(refund.total),
    refundCount: refund.count,
    cancelled: cancelled.count,
    average: totals.count ? Math.round(revenue / totals.count) : 0,
  };
}

export async function salesByDay(range: Range) {
  const day = sql<string>`to_char(${orders.paidAt} at time zone 'Europe/Istanbul', 'YYYY-MM-DD')`;
  const rows = await db
    .select({ day, revenue: sql<string>`sum(${orders.totalKurus})`, orders: sql<number>`count(*)::int` })
    .from(orders)
    .where(soldIn(range))
    .groupBy(day);
  const byDay = new Map(rows.map((row) => [row.day, row]));
  // Satışsız günler de grafikte yer alır: zaman ekseni kopmaz.
  const points: { date: string; revenueKurus: number; orders: number }[] = [];
  for (let time = range.from.getTime(); time < range.to.getTime(); time += DAY_MS) {
    const date = isoDay(new Date(time));
    const row = byDay.get(date);
    points.push({ date, revenueKurus: Number(row?.revenue ?? 0), orders: row?.orders ?? 0 });
  }
  return points;
}

export async function salesByProduct(range: Range, limit = ROW_LIMIT) {
  const rows = await db
    .select({
      name: orderItems.productName,
      sku: orderItems.sku,
      quantity: sql<number>`sum(${orderItems.quantity})::int`,
      revenue: lineRevenue,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(soldIn(range))
    .groupBy(orderItems.productName, orderItems.sku)
    .orderBy(desc(lineRevenue))
    .limit(limit);
  return rows.map((row) => ({ ...row, revenue: Number(row.revenue) }));
}

export async function salesByCategory(range: Range) {
  const rows = await db
    .select({
      name: sql<string>`coalesce(${categories.name}, 'Silinmiş ürünler')`,
      quantity: sql<number>`sum(${orderItems.quantity})::int`,
      revenue: lineRevenue,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .leftJoin(variants, eq(variants.id, orderItems.variantId))
    .leftJoin(products, eq(products.id, variants.productId))
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .where(soldIn(range))
    .groupBy(categories.name)
    .orderBy(desc(lineRevenue))
    .limit(ROW_LIMIT);
  return rows.map((row) => ({ ...row, revenue: Number(row.revenue) }));
}

export async function salesByCity(range: Range) {
  const rows = await db
    .select({ name: orders.city, orders: sql<number>`count(*)::int`, revenue: sql<string>`sum(${orders.totalKurus})` })
    .from(orders)
    .where(soldIn(range))
    .groupBy(orders.city)
    .orderBy(desc(sql`sum(${orders.totalKurus})`))
    .limit(ROW_LIMIT);
  return rows.map((row) => ({ ...row, revenue: Number(row.revenue) }));
}

export async function salesByPromotion(range: Range) {
  const rows = await db
    .select({
      name: promotionRedemptions.promotionName,
      code: promotionRedemptions.code,
      orders: sql<number>`count(*)::int`,
      discount: sql<string>`sum(${promotionRedemptions.discountKurus})`,
      revenue: sql<string>`sum(${orders.totalKurus})`,
    })
    .from(promotionRedemptions)
    .innerJoin(orders, eq(orders.id, promotionRedemptions.orderId))
    .where(soldIn(range))
    .groupBy(promotionRedemptions.promotionName, promotionRedemptions.code)
    .orderBy(desc(sql`sum(${promotionRedemptions.discountKurus})`))
    .limit(ROW_LIMIT);
  return rows.map((row) => ({ ...row, discount: Number(row.discount), revenue: Number(row.revenue) }));
}
