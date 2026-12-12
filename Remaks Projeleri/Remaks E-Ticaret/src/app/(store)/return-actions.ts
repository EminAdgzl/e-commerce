"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { RETURN_REASONS, returnRequests } from "@/db/schema";
import { findAccessibleOrder } from "@/lib/orders/access";
import { changeReturn, createReturn } from "@/lib/returns/service";

const schema = z.object({
  orderNumber: z.string().max(40),
  token: z.string().max(100).nullable(),
  reason: z.enum(RETURN_REASONS),
  note: z.string().trim().max(1000),
  items: z.array(z.object({ orderItemId: z.number().int().positive(), quantity: z.number().int().min(0).max(1000) })).max(100),
});

export async function createReturnAction(input: unknown): Promise<string | null> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return "İade bilgilerini kontrol et.";
  const { orderNumber, token, reason, note, items } = parsed.data;
  const access = await findAccessibleOrder(orderNumber, token);
  if (!access) return "Sipariş bulunamadı.";
  if (reason === "other" && !note) return "Nedenini kısaca yaz.";
  const result = await createReturn({ orderId: access.order.id, customerId: access.customer?.id ?? null, reason, note, items });
  revalidatePath(`/siparis/${orderNumber}`);
  return "error" in result ? result.error : null;
}

/** Müşteri, onaylanmamış talebini geri çekebilir. */
export async function cancelReturnAction(orderNumber: string, token: string | null, returnId: number) {
  const access = await findAccessibleOrder(orderNumber, token);
  if (!access || !Number.isSafeInteger(returnId)) return "Talep bulunamadı.";
  const [request] = await db
    .select({ id: returnRequests.id })
    .from(returnRequests)
    .where(and(eq(returnRequests.id, returnId), eq(returnRequests.orderId, access.order.id)))
    .limit(1);
  if (!request) return "Talep bulunamadı.";
  const error = await changeReturn(request.id, { next: "cancelled" });
  revalidatePath(`/siparis/${orderNumber}`);
  return error;
}
