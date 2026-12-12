"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { wholesaleRequests, type WholesaleQuote } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { quoteSchema, sendWholesaleQuote, setWholesaleStatus } from "@/lib/wholesale-service";

const idSchema = z.number().int().positive().max(2_147_483_647);
const statusSchema = z.enum(["new", "quoted", "accepted", "won", "lost"]);

export async function sendWholesaleQuoteAction(id: number, quote: WholesaleQuote): Promise<string | null> {
  const admin = await requireAdmin("orders");
  if (!idSchema.safeParse(id).success) return "Talep bulunamadı.";
  const parsed = quoteSchema.safeParse(quote);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Teklifi kontrol et.";
  const error = await sendWholesaleQuote(id, parsed.data, admin.name);
  if (!error) revalidatePath("/admin/toptan", "layout");
  return error;
}

export async function setWholesaleStatusAction(id: number, status: string): Promise<string | null> {
  const admin = await requireAdmin("orders");
  const parsed = statusSchema.safeParse(status);
  if (!idSchema.safeParse(id).success || !parsed.success) return "Geçersiz istek.";
  await setWholesaleStatus(id, parsed.data, admin.name);
  revalidatePath("/admin/toptan", "layout");
  return null;
}

export async function saveWholesaleNoteAction(id: number, note: string): Promise<string | null> {
  await requireAdmin("orders");
  if (!idSchema.safeParse(id).success || typeof note !== "string") return "Geçersiz istek.";
  await db.update(wholesaleRequests).set({ adminNote: note.slice(0, 4000), updatedAt: new Date() }).where(eq(wholesaleRequests.id, id));
  revalidatePath(`/admin/toptan/${id}`);
  return null;
}
