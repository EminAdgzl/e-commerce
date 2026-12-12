"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { db } from "@/db";
import { registries } from "@/db/schema";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { GIFT_CARD_MAX, GIFT_CARD_MIN, redeemGiftCard, startGiftCardPurchase } from "@/lib/gift-cards";
import { formatTry } from "@/lib/money";
import { clientIp } from "@/lib/promotions/attempts";
import { takeToken } from "@/lib/rate-limit";
import { getSiteSettings } from "@/lib/settings";

const schema = z.object({
  // self: kendi cüzdanına yükleme (alıcı yok, ödeme alınınca hemen yüklenir); gift: birine hediye.
  mode: z.enum(["self", "gift"]).default("gift"),
  amountTl: z.coerce.number().int("Tutarı tam lira olarak yaz.").min(GIFT_CARD_MIN / 100, `En az ${formatTry(GIFT_CARD_MIN)}.`).max(GIFT_CARD_MAX / 100, `En fazla ${formatTry(GIFT_CARD_MAX)}.`),
  buyerName: z.string().trim().min(2, "Adını yaz.").max(80),
  buyerPhone: z.string().trim().regex(/^[+\d][\d\s()-]{9,19}$/, "Geçerli bir telefon gir. Örnek: 0532 123 45 67"),
  buyerCity: z.string().trim().min(2, "Şehrini yaz.").max(40),
  recipientName: z.string().trim().max(80),
  recipientEmail: z.string().trim().max(200),
  message: z.string().trim().max(240, "Mesaj en fazla 240 karakter olabilir."),
  registryToken: z.string().trim().max(64),
});

export async function buyGiftCardAction(input: unknown): Promise<{ error: string } | { redirectUrl: string }> {
  const customer = await getCurrentCustomer();
  if (!customer) return { error: "Hediye kartı almak için giriş yap." };
  const site = await getSiteSettings();
  if (!site.loyalty.enabled) return { error: "Hediye kartı şu an satışta değil." };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Bilgileri kontrol et." };
  const data = parsed.data;
  if (!takeToken(`hediye-karti-al:${customer.id}`, 6, 60 * 60 * 1000)) return { error: "Kısa sürede çok fazla deneme yaptın. Biraz sonra tekrar dene." };

  let registryId: number | null = null;
  let recipientName = data.recipientName;
  let recipientEmail: string | null = null;
  if (data.registryToken) {
    const [registry] = await db.select({ id: registries.id, customerId: registries.customerId, title: registries.title, isPublic: registries.isPublic }).from(registries).where(eq(registries.token, data.registryToken)).limit(1);
    if (!registry || !registry.isPublic) return { error: "Bu ev listesi artık açık değil." };
    if (registry.customerId === customer.id) return { error: "Kendi listene hediye kartı gönderemezsin." };
    registryId = registry.id;
    recipientName = registry.title;
  } else if (data.mode === "self") {
    recipientName = data.buyerName;
  } else {
    if (recipientName.length < 2) return { error: "Kime gönderiyorsun? Adını yaz." };
    const email = z.string().email().safeParse(data.recipientEmail);
    if (!email.success) return { error: "Alıcının e-posta adresini doğru yaz." };
    recipientEmail = email.data.toLowerCase();
  }

  const result = await startGiftCardPurchase({
    customerId: customer.id,
    amountKurus: data.amountTl * 100,
    buyerName: data.buyerName,
    buyerEmail: customer.email,
    buyerPhone: data.buyerPhone,
    buyerCity: data.buyerCity,
    recipientName,
    recipientEmail,
    registryId,
    message: data.mode === "self" && !registryId ? "" : data.message,
    clientIp: clientIp(await headers()),
  });
  return result.ok ? { redirectUrl: result.redirectUrl } : { error: result.error };
}

export type RedeemState = { error: string | null; amountKurus?: number; bonusKurus?: number };

export async function redeemGiftCardAction(_: RedeemState, form: FormData): Promise<RedeemState> {
  const customer = await getCurrentCustomer();
  if (!customer) return { error: "Kodu kullanmak için giriş yap." };
  const result = await redeemGiftCard(customer.id, String(form.get("kod") ?? ""));
  if (!result.ok) return { error: result.error };
  revalidatePath("/hesabim/puanlarim");
  return { error: null, amountKurus: result.amountKurus, bonusKurus: result.bonusKurus };
}
