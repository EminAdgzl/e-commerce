import { and, asc, desc, eq, exists, gte, ilike, inArray, isNotNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { orderItems, orders } from "@/db/schema";

type OrderStatus = (typeof orders.$inferSelect)["status"];

export const ORDER_TABS: { key: string; label: string; statuses: OrderStatus[] }[] = [
  { key: "tum", label: "Tüm siparişler", statuses: ["paid", "preparing", "shipped", "delivered", "cancelled"] },
  { key: "yeni", label: "Yeni", statuses: ["paid"] },
  { key: "hazirlanan", label: "Hazırlananlar", statuses: ["preparing"] },
  { key: "kargoda", label: "Kargoda", statuses: ["shipped"] },
  { key: "teslim", label: "Teslim edilenler", statuses: ["delivered"] },
  { key: "iptal", label: "İptaller", statuses: ["cancelled"] },
  { key: "odenmeyen", label: "Ödenmeyenler", statuses: ["pending_payment", "payment_failed", "expired"] },
];

export const WAITING_STATUSES: OrderStatus[] = ["paid", "preparing"];

export type OrderSearch = Record<string, string | string[] | undefined>;

const text = (value: string | string[] | undefined, max = 100) =>
  (Array.isArray(value) ? value[0] : value)?.trim().slice(0, max) ?? "";

const like = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

/** Formdaki tarih Türkiye günüdür (UTC+3). */
function dayStart(value: string, endOfDay = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00"}+03:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function startOfIstanbulDay(date = new Date()) {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(date);
  return new Date(`${ymd}T00:00:00+03:00`);
}

export function parseOrderSearch(params: OrderSearch) {
  const tab = ORDER_TABS.find((t) => t.key === text(params.sekme)) ?? ORDER_TABS[1];
  const conditions: (SQL | undefined)[] = [inArray(orders.status, tab.statuses)];

  const customer = text(params.musteri);
  if (customer) conditions.push(or(ilike(orders.fullName, like(customer)), ilike(orders.email, like(customer)), ilike(orders.phone, like(customer))));
  const number = text(params.no);
  if (number) conditions.push(ilike(orders.number, like(number)));
  const tracking = text(params.takip);
  if (tracking) conditions.push(ilike(orders.trackingNumber, like(tracking)));

  const product = text(params.urun);
  if (product) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(orderItems)
          .where(
            and(
              eq(orderItems.orderId, orders.id),
              or(ilike(orderItems.productName, like(product)), ilike(orderItems.sku, like(product)), ilike(orderItems.barcode, like(product))),
            ),
          ),
      ),
    );
  }

  const from = dayStart(text(params.bas));
  if (from) conditions.push(gte(orders.createdAt, from));
  const to = dayStart(text(params.bit), true);
  if (to) conditions.push(lte(orders.createdAt, to));

  const now = new Date();
  const deadline = text(params.sure);
  if (deadline === "geciken") {
    conditions.push(inArray(orders.status, WAITING_STATUSES), isNotNull(orders.shipBy), lt(orders.shipBy, now));
  } else if (deadline === "bugun") {
    const tomorrow = new Date(startOfIstanbulDay(now).getTime() + 24 * 60 * 60 * 1000);
    conditions.push(inArray(orders.status, WAITING_STATUSES), gte(orders.shipBy, now), lt(orders.shipBy, tomorrow));
  }

  const sort = text(params.sirala);
  const orderBy =
    sort === "eski"
      ? [asc(orders.createdAt)]
      : sort === "son-tarih"
        ? [sql`${orders.shipBy} asc nulls last`, asc(orders.createdAt)]
        : [desc(orders.createdAt)];

  const size = Number.parseInt(text(params.adet), 10);
  return {
    tab,
    where: and(...conditions),
    orderBy,
    sort: sort || "yeni",
    perPage: [20, 50, 100].includes(size) ? size : 20,
    page: Math.max(Number.parseInt(text(params.sayfa), 10) || 1, 1),
  };
}

/** Bekleyen işler: gösterge ve sipariş ekranı aynı sayıları kullanır. */
export async function getOrderCounters() {
  const now = new Date();
  const tomorrow = new Date(startOfIstanbulDay(now).getTime() + 24 * 60 * 60 * 1000);
  const rows = await db.select({ status: orders.status, count: sql<number>`count(*)::int` }).from(orders).groupBy(orders.status);
  const byStatus = new Map<string, number>(rows.map((row) => [row.status, row.count]));
  const [deadlines] = await db
    .select({
      late: sql<number>`count(*) filter (where ${orders.shipBy} < ${now.toISOString()}::timestamptz)::int`,
      dueToday: sql<number>`count(*) filter (where ${orders.shipBy} >= ${now.toISOString()}::timestamptz and ${orders.shipBy} < ${tomorrow.toISOString()}::timestamptz)::int`,
    })
    .from(orders)
    .where(inArray(orders.status, WAITING_STATUSES));
  return { byStatus, late: deadlines.late, dueToday: deadlines.dueToday };
}
