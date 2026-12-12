"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { changeOrderStatus, resolveBankTransfer, setOrderInvoice } from "@/lib/orders/service";

export type OrderFormState = { error: string | null };

export async function updateOrderStatus(_: OrderFormState, form: FormData): Promise<OrderFormState> {
  await requireAdmin("orders");
  const orderId = Number(form.get("orderId"));
  const next = String(form.get("next") ?? "");
  if (!Number.isSafeInteger(orderId) || orderId <= 0) return { error: "Sipariş bulunamadı." };
  const error = await changeOrderStatus(orderId, next, {
    carrier: String(form.get("carrier") ?? "").trim().slice(0, 60),
    trackingNumber: String(form.get("trackingNumber") ?? "").trim().slice(0, 60),
  });
  revalidatePath("/admin/siparisler");
  return { error };
}

/** Satırdan tek sipariş işlemi. */
export async function orderRowAction(orderId: number, next: string, carrier?: string, trackingNumber?: string) {
  await requireAdmin("orders");
  if (!Number.isSafeInteger(orderId) || orderId <= 0) return "Sipariş bulunamadı.";
  const error = await changeOrderStatus(orderId, next, {
    carrier: carrier?.trim().slice(0, 60),
    trackingNumber: trackingNumber?.trim().slice(0, 60),
  });
  revalidatePath("/admin", "layout");
  return error;
}

/** Havale hesaba düştü veya gelmedi. */
export async function bankTransferAction(orderId: number, received: boolean) {
  await requireAdmin("orders");
  if (!Number.isSafeInteger(orderId) || orderId <= 0) return "Sipariş bulunamadı.";
  const error = await resolveBankTransfer(orderId, received);
  revalidatePath("/admin", "layout");
  return error;
}

export async function invoiceAction(orderId: number, invoiceNumber: string) {
  await requireAdmin("orders");
  if (!Number.isSafeInteger(orderId) || orderId <= 0) return "Sipariş bulunamadı.";
  await setOrderInvoice(orderId, invoiceNumber.trim().slice(0, 40) || null);
  revalidatePath("/admin", "layout");
  return null;
}

const bulkSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(200),
  // Kargoya verme toplu yapılmaz: her siparişin takip numarası ayrıdır.
  next: z.enum(["preparing", "delivered"]),
});

/** Her sipariş kendi işleminde ilerler: biri uygun değilse diğerleri etkilenmez. */
export async function bulkOrderAction(ids: number[], next: string) {
  await requireAdmin("orders");
  const parsed = bulkSchema.safeParse({ ids, next });
  if (!parsed.success) return { done: 0, failed: ids.length };
  let done = 0;
  for (const id of parsed.data.ids) {
    if ((await changeOrderStatus(id, parsed.data.next, {})) === null) done++;
  }
  revalidatePath("/admin", "layout");
  return { done, failed: parsed.data.ids.length - done };
}
