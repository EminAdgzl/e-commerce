"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { logAudit } from "@/lib/activity";
import { requireAdmin } from "@/lib/auth";
import { liveExitCoupon, saveStorefront, storefrontSchema } from "@/lib/storefront";
import { normalizeCode } from "@/lib/text";

export async function saveStorefrontAction(input: unknown): Promise<string | null> {
  const admin = await requireAdmin("settings");
  const parsed = storefrontSchema.safeParse(input);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Vitrin bilgileri geçersiz.";

  const value = parsed.data;
  value.exitOffer.couponCode = normalizeCode(value.exitOffer.couponCode);
  if (value.exitOffer.enabled) {
    if (!value.exitOffer.title) return "Çıkış teklifi için başlık yaz.";
    if (!(await liveExitCoupon(value.exitOffer.couponCode))) {
      return "Çıkış teklifindeki kupon bulunamadı. Kupon aktif ve herkese açık olmalı.";
    }
  }

  await saveStorefront(value);
  await logAudit(db, admin.name, "settings", null, "Vitrin güncellendi");
  revalidatePath("/", "layout");
  return null;
}
