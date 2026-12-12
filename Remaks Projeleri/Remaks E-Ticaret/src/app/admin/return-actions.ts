"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { parseTlToKurus } from "@/lib/money";
import { refundThroughProvider } from "@/lib/returns/refund";
import { changeReturn, type ReturnAction } from "@/lib/returns/service";

export async function refundOnlineAction(returnId: number, refund: string): Promise<string | null> {
  await requireAdmin("returns");
  const refundKurus = parseTlToKurus(refund);
  if (!Number.isSafeInteger(returnId) || !refundKurus) return "İade tutarı geçersiz. Örnek: 2.769,90";
  const error = await refundThroughProvider(returnId, refundKurus);
  revalidatePath("/admin", "layout");
  return error;
}

export async function returnRowAction(
  returnId: number,
  next: string,
  fields: { note?: string; restock?: boolean; refund?: string },
): Promise<string | null> {
  await requireAdmin("returns");
  if (!Number.isSafeInteger(returnId) || returnId <= 0) return "İade talebi bulunamadı.";

  let action: ReturnAction;
  const note = (fields.note ?? "").trim().slice(0, 1000);
  if (next === "approved") action = { next, note };
  else if (next === "rejected") action = { next, note };
  else if (next === "received") action = { next, restock: Boolean(fields.restock) };
  else if (next === "refunded") {
    const refundKurus = parseTlToKurus(fields.refund ?? "");
    if (!refundKurus) return "İade tutarı geçersiz. Örnek: 2.769,90";
    action = { next, refundKurus };
  } else return "Bu işlem yapılamaz.";

  const error = await changeReturn(returnId, action);
  revalidatePath("/admin", "layout");
  return error;
}
