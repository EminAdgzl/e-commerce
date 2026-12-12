import { randomUUID } from "node:crypto";
import { flushPush, queuePush } from "@/lib/push";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { customerGroupMembers, customers, walletGifts } from "@/db/schema";
import { logAudit } from "@/lib/activity";
import { flushEmailOutbox, queueEmail } from "@/lib/mail";
import { GIFT_VALID_DAYS, giftExpiry } from "@/lib/gift-lots";
import { formatPoints, grantPoints, WALLET_NAME } from "@/lib/points";
import { siteUrl } from "@/lib/site-url";

export const GIFT_MAX_KURUS = 10_000_00;

/**
 * Müşterilere hediye RemiPara tanımlar: bakiye yüklenir, hediye kaydı (pencere için) açılır,
 * e-posta kuyruğa girer. Her müşteri ayrı işlemde: biri başarısız olsa diğerleri etkilenmez.
 */
export async function giftWallet(input: { customerIds: number[]; amountKurus: number; message: string; actor: string; source?: "admin" | "wheel"; dedupeKey?: (customerId: number) => string }) {
  const ids = [...new Set(input.customerIds)].slice(0, 5000);
  if (!ids.length) return 0;
  const rows = await db.select({ id: customers.id, email: customers.email, firstName: customers.firstName }).from(customers).where(inArray(customers.id, ids));
  const message = input.message.trim().slice(0, 300);
  let given = 0;
  for (const customer of rows) {
    await db.transaction(async (tx) => {
      const ok = await grantPoints(tx, {
        customerId: customer.id,
        kurus: input.amountKurus,
        reason: message ? `Hediye ${WALLET_NAME}: ${message}` : `Hediye ${WALLET_NAME}`,
        // Otomatik hediyeler (doğum günü) için sabit anahtar: aynı hediye iki kez verilmez.
        dedupeKey: input.dedupeKey ? input.dedupeKey(customer.id) : `gift:${randomUUID()}`,
      });
      if (!ok) return;
      const [gift] = await tx
        .insert(walletGifts)
        .values({ customerId: customer.id, amountKurus: input.amountKurus, remainingKurus: input.amountKurus, expiresAt: giftExpiry(), message, source: input.source ?? "admin", createdBy: input.actor })
        .returning({ id: walletGifts.id });
      await queueEmail(
        tx,
        `wallet-gift:${gift.id}`,
        customer.email,
        `Cüzdanına ${formatPoints(input.amountKurus)} hediye!`,
        [
          `Merhaba ${customer.firstName},`,
          "",
          `Remaks cüzdanına ${formatPoints(input.amountKurus)} hediye yükledik. 1 ${WALLET_NAME} = 1 TL.`,
          `Hediyen ${GIFT_VALID_DAYS} gün geçerli: ${giftExpiry().toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "Europe/Istanbul" })} tarihine kadar kullan, sonra silinir.`,
          message ? `Not: ${message}` : "",
          "",
          "Sepette \"Cüzdanım\" kartından tek dokunuşla indirim olarak kullanabilirsin.",
          `Alışverişe başla: ${siteUrl()}`,
          `Cüzdanın: ${siteUrl()}/hesabim/puanlarim`,
        ]
          .filter((line, index, all) => line !== "" || all[index - 1] !== "")
          .join("\n"),
      );
      await queuePush(tx, customer.id, `push-gift:${gift.id}`, `Cüzdanına ${formatPoints(input.amountKurus)} hediye!`, `${GIFT_VALID_DAYS} gün geçerli. Sepette tek dokunuşla kullan.`, "/hesabim/puanlarim");
      given += 1;
    });
  }
  if (given) await logAudit(db, input.actor, "wallet", null, `${given} müşteriye ${formatPoints(input.amountKurus)} hediye`);
  await flushEmailOutbox().catch(() => undefined);
  await flushPush().catch(() => undefined);
  return given;
}

/** Bir müşteri grubunun üyeleri. */
export async function groupCustomerIds(groupId: number) {
  const rows = await db.select({ id: customerGroupMembers.customerId }).from(customerGroupMembers).where(eq(customerGroupMembers.groupId, groupId));
  return rows.map((row) => row.id);
}

/** Müşterinin henüz görmediği hediyeleri (ilk girişte pencere). */
export async function unseenGifts(customerId: number) {
  return db
    .select({ id: walletGifts.id, amountKurus: walletGifts.amountKurus, message: walletGifts.message, createdAt: walletGifts.createdAt, expiresAt: walletGifts.expiresAt })
    .from(walletGifts)
    .where(and(eq(walletGifts.customerId, customerId), isNull(walletGifts.seenAt), isNull(walletGifts.expiredAt), eq(walletGifts.source, "admin")))
    .orderBy(desc(walletGifts.id))
    .limit(10);
}

export async function markGiftsSeen(customerId: number) {
  await db.update(walletGifts).set({ seenAt: new Date() }).where(and(eq(walletGifts.customerId, customerId), isNull(walletGifts.seenAt)));
}
