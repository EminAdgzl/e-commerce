// Hediye kartı: satın alma (siparişten ayrı ödeme), kod üretimi ve RemiPara olarak kullanma.
import { randomBytes, randomInt } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { customers, giftCards, registries } from "@/db/schema";
import { notifyAdmins } from "@/lib/activity";
import { flushEmailOutbox, queueEmail } from "@/lib/mail";
import { formatTry } from "@/lib/money";
import { activeProvider, type PaymentCallback } from "@/lib/payments";
import { grantPoints, WALLET_NAME } from "@/lib/points";
import { takeToken } from "@/lib/rate-limit";
import { getSiteSettings } from "@/lib/settings";
import { siteUrl } from "@/lib/site-url";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "@/db/schema";

type Tx = NodePgDatabase<typeof schema>;

/** Yükleme bonusu (kuruş): tutarın ayarlardaki yüzdesi, aşağı yuvarlanır. */
export const giftCardBonusKurus = (amountKurus: number, percent: number) => Math.floor((amountKurus * Math.max(percent, 0)) / 100);

/**
 * Kartın tutarını cüzdana yükler ve Remaks'ın yükleme bonusunu ekler. Her ikisi ayrı satır ve sabit
 * anahtarla yazılır: aynı kart iki kez yüklenmez, bonus iki kez verilmez.
 */
async function loadCardToWallet(tx: Tx, card: { id: number; amountKurus: number }, customerId: number, reason: string) {
  const site = await getSiteSettings(tx);
  await grantPoints(tx, { customerId, kurus: card.amountKurus, reason, dedupeKey: `giftcard:${card.id}` });
  const bonus = giftCardBonusKurus(card.amountKurus, site.loyalty.giftCardBonusPercent);
  if (bonus > 0) await grantPoints(tx, { customerId, kurus: bonus, reason: `Hediye kartı yükleme bonusu (%${site.loyalty.giftCardBonusPercent}), Remaks'tan`, dedupeKey: `giftcard-bonus:${card.id}` });
  await tx.update(giftCards).set({ status: "redeemed", redeemedBy: customerId, redeemedAt: new Date() }).where(eq(giftCards.id, card.id));
  return bonus;
}

export const GIFT_CARD_PRESETS = [250_00, 500_00, 1000_00, 2000_00];
export const GIFT_CARD_MIN = 100_00;
export const GIFT_CARD_MAX = 10_000_00;
export const isGiftCardReference = (reference: string) => reference.startsWith("HK");

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newGiftCode() {
  const pick = () => Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
  return `HK-${pick()}-${pick()}`;
}

/** Müşterinin yazdığı kodu biçime sokar: boşluk, küçük harf ve tire farkı önemsizdir. */
export function normalizeGiftCode(raw: string) {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^HK/, "");
  return clean.length === 8 ? `HK-${clean.slice(0, 4)}-${clean.slice(4)}` : null;
}

export type GiftCardInput = {
  customerId: number;
  amountKurus: number;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  buyerCity: string;
  recipientName: string;
  recipientEmail: string | null;
  registryId: number | null;
  message: string;
  clientIp: string | null;
};

/** Ödeme sayfasını açar. Kart bilgisi sitemize gelmez; sonuç sağlayıcı bildirimiyle işlenir. */
export async function startGiftCardPurchase(input: GiftCardInput): Promise<{ ok: true; redirectUrl: string } | { ok: false; error: string }> {
  if (!Number.isInteger(input.amountKurus) || input.amountKurus < GIFT_CARD_MIN || input.amountKurus > GIFT_CARD_MAX) {
    return { ok: false, error: `Tutar ${formatTry(GIFT_CARD_MIN)} ile ${formatTry(GIFT_CARD_MAX)} arasında olmalı.` };
  }
  const provider = activeProvider();
  if (!provider) return { ok: false, error: "Kartla ödeme şu an açık değil. Biraz sonra tekrar dene." };
  const reference = `HK${Date.now().toString(36).toUpperCase()}${randomBytes(4).toString("hex").toUpperCase()}`;
  const [card] = await db
    .insert(giftCards)
    .values({
      reference,
      provider: provider.name,
      amountKurus: input.amountKurus,
      buyerCustomerId: input.customerId,
      buyerName: input.buyerName,
      buyerEmail: input.buyerEmail,
      buyerPhone: input.buyerPhone,
      buyerCity: input.buyerCity,
      recipientName: input.recipientName,
      recipientEmail: input.recipientEmail,
      registryId: input.registryId,
      message: input.message,
    })
    .returning({ id: giftCards.id });
  try {
    const { redirectUrl, token } = await provider.start({
      reference,
      amountKurus: input.amountKurus,
      orderNumber: reference,
      callbackUrl: `${siteUrl()}/api/odeme/bildirim/${provider.name}`,
      buyer: { id: `M${input.customerId}`, fullName: input.buyerName, email: input.buyerEmail, phone: input.buyerPhone, ip: input.clientIp },
      address: { fullName: input.buyerName, line: "Dijital teslimat (e-posta)", district: input.buyerCity, city: input.buyerCity },
      items: [{ id: "HEDIYE-KARTI", name: "Remaks hediye kartı", category: "Hediye kartı", priceKurus: input.amountKurus, virtual: true }],
    });
    await db.update(giftCards).set({ providerToken: token ?? null }).where(eq(giftCards.id, card.id));
    return { ok: true, redirectUrl };
  } catch (error) {
    console.error(`[hediye kartı] ödeme başlatılamadı, ref=${reference}`, error);
    await db.update(giftCards).set({ status: "failed", failureReason: "Ödeme başlatılamadı" }).where(eq(giftCards.id, card.id));
    return { ok: false, error: "Ödeme başlatılamadı. Kartından para çekilmedi, tekrar dene." };
  }
}

export function giftCardResultUrl(reference: string) {
  return `/hediye-karti/sonuc/${reference}`;
}

const cardText = (card: { amountKurus: number; message: string; buyerName: string }) =>
  [`Tutar: ${formatTry(card.amountKurus)}`, card.message ? `Mesaj: "${card.message}"` : null, `Gönderen: ${card.buyerName}`].filter(Boolean).join("\n");

/** Ödeme sonucu. Aynı bildirim defalarca gelse de kart bir kez işlenir (satır kilitlenir). */
export async function applyGiftCardPayment(providerName: string, callback: PaymentCallback) {
  const outcome = await db.transaction(async (tx) => {
    const [card] = await tx
      .select()
      .from(giftCards)
      .where(and(eq(giftCards.provider, providerName), eq(giftCards.reference, callback.reference)))
      .for("update");
    if (!card) return null;
    const result = { orderUrl: giftCardResultUrl(card.reference), success: card.status === "paid" || card.status === "redeemed" };
    if (card.status !== "initiated" && !(card.status === "failed" && callback.success)) return result;
    if (callback.pending) return { ...result, success: false };
    if (callback.success && callback.amountKurus !== card.amountKurus) {
      console.error(`[hediye kartı] tutar uyuşmuyor, ref=${card.reference}`);
      await notifyAdmins(tx, "order", `İNCELEME: hediye kartı ödeme tutarı uyuşmuyor (${card.reference})`, "/admin/hediye-kartlari");
      return { ...result, success: false };
    }
    if (!callback.success) {
      await tx.update(giftCards).set({ status: "failed", failureReason: callback.failureReason }).where(eq(giftCards.id, card.id));
      return { ...result, success: false };
    }

    // Kod çakışırsa yenisi denenir (benzersiz kısıt).
    let code = newGiftCode();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const [taken] = await tx.select({ id: giftCards.id }).from(giftCards).where(eq(giftCards.code, code)).limit(1);
      if (!taken) break;
      code = newGiftCode();
    }
    await tx.update(giftCards).set({ status: "paid", code, paidAt: new Date(), providerPaymentId: callback.providerPaymentId ?? null, failureReason: null }).where(eq(giftCards.id, card.id));
    await notifyAdmins(tx, "order", `Hediye kartı satıldı: ${formatTry(card.amountKurus)}`, "/admin/hediye-kartlari");

    // Ev listesine gönderilen kart doğrudan liste sahibinin cüzdanına yüklenir.
    if (card.registryId) {
      const [owner] = await tx
        .select({ id: customers.id, email: customers.email, firstName: customers.firstName })
        .from(registries)
        .innerJoin(customers, eq(customers.id, registries.customerId))
        .where(eq(registries.id, card.registryId));
      if (owner) {
        const bonus = await loadCardToWallet(tx, card, owner.id, `Ev listene hediye: ${card.buyerName}`);
        await queueEmail(tx, `giftcard-registry:${card.id}`, owner.email, `${card.buyerName} ev listene ${formatTry(card.amountKurus)} hediye etti`,
          `Merhaba ${owner.firstName},\n\n${card.buyerName} ev listene hediye kartı gönderdi; tutar ${WALLET_NAME} olarak cüzdanına yüklendi.${bonus ? ` Remaks'tan ${formatTry(bonus)} yükleme bonusu da ekledik.` : ""}\n\n${cardText(card)}\n\nCüzdanın: ${siteUrl()}/hesabim/puanlarim`);
      }
    } else if (!card.recipientEmail && card.buyerCustomerId) {
      // Kendi cüzdanına yükleme: beklemeden yüklenir, bonus eklenir.
      const bonus = await loadCardToWallet(tx, card, card.buyerCustomerId, "Cüzdana yükleme");
      await queueEmail(tx, `giftcard-self:${card.id}`, card.buyerEmail, `Cüzdanına ${formatTry(card.amountKurus + bonus)} yüklendi`,
        `Ödemen alındı. Cüzdanına ${formatTry(card.amountKurus)} yükledik${bonus ? `, Remaks'tan ${formatTry(bonus)} bonus ekledik` : ""}. Toplam ${formatTry(card.amountKurus + bonus)} ${WALLET_NAME}; alışverişte sepette "Cüzdanımı kullan" de.\n\nCüzdanın: ${siteUrl()}/hesabim/puanlarim`);
      return { ...result, success: true };
    } else if (card.recipientEmail) {
      await queueEmail(tx, `giftcard-recipient:${card.id}`, card.recipientEmail, `${card.buyerName} sana Remaks hediye kartı gönderdi`,
        `Merhaba ${card.recipientName},\n\n${card.buyerName} sana ${formatTry(card.amountKurus)} değerinde Remaks hediye kartı gönderdi.\n\n${cardText(card)}\n\nKartın kodu: ${code}\n\nKullanmak için: ${siteUrl()}/hediye-karti/kullan?kod=${code}\nÜye girişi yapıp kodu yazınca tutar ${WALLET_NAME} olarak cüzdanına yüklenir; üstüne Remaks'tan yükleme bonusu eklenir. Alışverişte sepette kullanırsın. 1 ${WALLET_NAME} = 1 TL.`);
    }
    await queueEmail(tx, `giftcard-buyer:${card.id}`, card.buyerEmail, `Hediye kartın gönderildi: ${formatTry(card.amountKurus)}`,
      `Ödemen alındı. ${card.registryId ? "Tutar ev listesinin sahibine yüklendi." : card.recipientEmail ? `${card.recipientName} adlı kişiye kart e-postayla gönderildi.` : "Kartı kendin iletebilirsin."}\n\nKod: ${card.registryId ? "(listeye yüklendi)" : code}\n${cardText(card)}`);
    return { ...result, success: true };
  });
  await flushEmailOutbox();
  return outcome;
}

/** Sağlayıcı bildirimi yalnızca token ile gelirse (iyzico) kartı bulur. */
export async function giftCardByToken(providerName: string, token: string) {
  const [row] = await db
    .select({ reference: giftCards.reference })
    .from(giftCards)
    .where(and(eq(giftCards.provider, providerName), eq(giftCards.providerToken, token)))
    .limit(1);
  return row ? { reference: row.reference, orderNumber: row.reference } : null;
}

/** Kodu kullanır: tutar RemiPara olarak cüzdana yüklenir. Kod bir kez kullanılır. */
export async function redeemGiftCard(customerId: number, rawCode: string): Promise<{ ok: true; amountKurus: number; bonusKurus: number } | { ok: false; error: string }> {
  if (!takeToken(`hediye-karti:${customerId}`, 10, 60 * 60 * 1000)) return { ok: false, error: "Çok fazla deneme yaptın. Bir saat sonra tekrar dene." };
  const code = normalizeGiftCode(rawCode);
  if (!code) return { ok: false, error: "Kod HK-XXXX-XXXX biçiminde olmalı." };
  return db.transaction(async (tx) => {
    const [card] = await tx.select().from(giftCards).where(eq(giftCards.code, code)).for("update");
    if (!card) return { ok: false as const, error: "Bu kodla bir hediye kartı bulamadık. Kodu kontrol et." };
    if (card.status === "redeemed") return { ok: false as const, error: card.redeemedBy === customerId ? "Bu kartı zaten kullandın, tutarı cüzdanında." : "Bu kart daha önce kullanılmış." };
    if (card.status !== "paid") return { ok: false as const, error: "Bu kart henüz kullanıma açılmadı." };
    const bonusKurus = await loadCardToWallet(tx, card, customerId, `Hediye kartı (${card.buyerName})`);
    return { ok: true as const, amountKurus: card.amountKurus, bonusKurus };
  });
}

export async function giftCardsOf(customerId: number) {
  return db.select().from(giftCards).where(eq(giftCards.buyerCustomerId, customerId)).orderBy(desc(giftCards.createdAt)).limit(30);
}

export async function giftCardStats() {
  const [row] = await db
    .select({
      sold: sql<number>`coalesce(sum(${giftCards.amountKurus}) filter (where ${giftCards.status} in ('paid','redeemed')), 0)::int`,
      open: sql<number>`coalesce(sum(${giftCards.amountKurus}) filter (where ${giftCards.status} = 'paid'), 0)::int`,
      count: sql<number>`count(*) filter (where ${giftCards.status} in ('paid','redeemed'))::int`,
    })
    .from(giftCards);
  return row;
}

