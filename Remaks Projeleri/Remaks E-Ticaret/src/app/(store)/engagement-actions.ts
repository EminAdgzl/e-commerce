"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { favorites } from "@/db/schema";
import { getCurrentCustomer, requireCustomer } from "@/lib/customer-auth";
import { askQuestion, toggleFavorite } from "@/lib/engagement";

const id = z.number().int().positive().max(2_147_483_647);

export async function askQuestionAction(productId: number, question: string): Promise<{ error: string | null; login?: boolean }> {
  const customer = await getCurrentCustomer();
  if (!customer) return { error: "Soru sormak için giriş yap.", login: true };
  const parsed = z.string().trim().min(5, "Sorunu biraz daha açık yaz.").max(1000).safeParse(question);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!id.safeParse(productId).success) return { error: "Ürün bulunamadı." };
  return { error: await askQuestion(customer, productId, parsed.data) };
}

export async function toggleFavoriteAction(productId: number): Promise<{ favorite: boolean } | { login: true } | { error: string }> {
  const customer = await getCurrentCustomer();
  if (!customer) return { login: true };
  if (!id.safeParse(productId).success) return { error: "Ürün bulunamadı." };
  const favorite = await toggleFavorite(customer.id, productId);
  if (favorite === null) return { error: "Ürün bulunamadı." };
  revalidatePath("/hesabim/favorilerim");
  return { favorite };
}

export async function setPriceAlertAction(form: FormData) {
  const customer = await requireCustomer("/hesabim/favorilerim");
  const productId = Number(form.get("productId"));
  if (!id.safeParse(productId).success) return;
  await db
    .update(favorites)
    .set({ notifyPrice: form.get("on") === "1" })
    .where(and(eq(favorites.customerId, customer.id), eq(favorites.productId, productId)));
  revalidatePath("/hesabim/favorilerim");
}

/** Hediye penceresi kapatıldı: birkaç saat sonra (hediye sürüyorsa) yeniden hatırlatılır. */
export async function markGiftsSeenAction() {
  const customer = await getCurrentCustomer();
  if (!customer) return;
  const { markGiftNoticeShown } = await import("@/lib/notices");
  await markGiftNoticeShown(customer.id);
}

/** Kampanya penceresi kapatıldı: aynı kampanya birkaç saat yeniden gösterilmez. */
export async function markCampaignsSeenAction(keys: string[]) {
  const customer = await getCurrentCustomer();
  if (!customer || !Array.isArray(keys)) return;
  const { markCampaignNoticeShown } = await import("@/lib/notices");
  await markCampaignNoticeShown(customer.id, keys.filter((key): key is string => typeof key === "string"));
}
