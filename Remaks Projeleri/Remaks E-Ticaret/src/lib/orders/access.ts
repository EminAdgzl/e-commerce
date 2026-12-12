import { eq } from "drizzle-orm";
import { createHash, timingSafeEqual } from "node:crypto";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { getCurrentCustomer } from "@/lib/customer-auth";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Sipariş numarası tek başına yetmez: erişim anahtarı veya hesap sahipliği gerekir. */
export async function findAccessibleOrder(number: string, token: string | null | undefined) {
  const [order] = await db.select().from(orders).where(eq(orders.number, number)).limit(1);
  if (!order) return null;
  const customer = await getCurrentCustomer();
  const tokenValid = typeof token === "string" && timingSafeEqual(digest(token), digest(order.accessToken));
  const isOwner = customer !== null && order.customerId === customer.id;
  return tokenValid || isOwner ? { order, customer } : null;
}
