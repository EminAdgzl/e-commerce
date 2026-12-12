// Hediye RemiPara: 7 gün geçerli, kazanılan RemiPara'dan ayrı izlenen bakiye.
// customers.pointsKurus harcanabilir toplamdır (kazanılan + süresi dolmamış hediye kalanı);
// wallet_gifts hangi kısmın hediye olduğunu ve ne zaman biteceğini tutar.
import { and, asc, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { customers, pointsLedger, walletGifts, walletGiftUses } from "@/db/schema";

type Tx = Pick<NodePgDatabase<typeof schema>, "select" | "insert" | "update">;

export const GIFT_VALID_DAYS = 7;
export const giftExpiry = (from = new Date()) => new Date(from.getTime() + GIFT_VALID_DAYS * 24 * 60 * 60 * 1000);

/** Harcamada önce hediye kullanılır (bitişi en yakın olandan); harcanan kısım siparişe yazılır. */
export async function consumeGiftLots(tx: Tx, customerId: number, orderId: number, amountKurus: number) {
  if (amountKurus <= 0) return 0;
  const lots = await tx
    .select()
    .from(walletGifts)
    .where(and(eq(walletGifts.customerId, customerId), gt(walletGifts.remainingKurus, 0), isNull(walletGifts.expiredAt), gt(walletGifts.expiresAt, new Date())))
    .orderBy(asc(walletGifts.expiresAt), asc(walletGifts.id))
    .for("update");
  let left = amountKurus;
  for (const lot of lots) {
    if (left <= 0) break;
    const take = Math.min(lot.remainingKurus, left);
    await tx.update(walletGifts).set({ remainingKurus: sql`${walletGifts.remainingKurus} - ${take}` }).where(eq(walletGifts.id, lot.id));
    await tx.insert(walletGiftUses).values({ giftId: lot.id, orderId, amountKurus: take });
    left -= take;
  }
  return amountKurus - left;
}

/**
 * Sipariş iptal/süre dolumu ile puan geri yüklendiğinde: hediyeden harcanan kısım, hediyenin süresi
 * dolmadıysa hediyeye geri döner; dolduysa o kısım silinir (kalıcı bakiyeye dönüşmez).
 */
export async function restoreGiftLots(tx: Tx, customerId: number, orderId: number, orderNumber: string) {
  const uses = await tx
    .select({ use: walletGiftUses, gift: walletGifts })
    .from(walletGiftUses)
    .innerJoin(walletGifts, eq(walletGifts.id, walletGiftUses.giftId))
    .where(and(eq(walletGiftUses.orderId, orderId), isNull(walletGiftUses.restoredAt)));
  let lost = 0;
  const now = new Date();
  for (const { use, gift } of uses) {
    if (gift.expiredAt === null && gift.expiresAt > now) {
      await tx.update(walletGifts).set({ remainingKurus: sql`least(${walletGifts.remainingKurus} + ${use.amountKurus}, ${walletGifts.amountKurus})` }).where(eq(walletGifts.id, gift.id));
    } else {
      lost += use.amountKurus;
    }
    await tx.update(walletGiftUses).set({ restoredAt: now }).where(eq(walletGiftUses.id, use.id));
  }
  if (lost > 0) {
    const inserted = await tx
      .insert(pointsLedger)
      .values({ customerId, orderId, deltaKurus: -lost, reason: `Sipariş ${orderNumber}: süresi dolan hediye RemiPara geri yüklenmedi`, dedupeKey: `gift-lost:${orderId}` })
      .onConflictDoNothing({ target: pointsLedger.dedupeKey })
      .returning({ id: pointsLedger.id });
    if (inserted.length) await tx.update(customers).set({ pointsKurus: sql`greatest(${customers.pointsKurus} - ${lost}, 0)` }).where(eq(customers.id, customerId));
  }
}

/** Süresi dolan hediyelerin kalanını siler. Müşteri verilirse yalnızca onunkiler (sayfa açılırken). */
export async function expireGifts(customerId?: number) {
  const due = await db
    .select({ id: walletGifts.id })
    .from(walletGifts)
    .where(and(isNull(walletGifts.expiredAt), lte(walletGifts.expiresAt, new Date()), customerId ? eq(walletGifts.customerId, customerId) : undefined))
    .limit(500);
  for (const { id } of due) {
    await db.transaction(async (tx) => {
      const [lot] = await tx.select().from(walletGifts).where(eq(walletGifts.id, id)).for("update");
      if (!lot || lot.expiredAt) return;
      if (lot.remainingKurus > 0) {
        const [owner] = await tx.select({ points: customers.pointsKurus }).from(customers).where(eq(customers.id, lot.customerId)).for("update");
        const take = Math.min(lot.remainingKurus, owner?.points ?? 0);
        if (take > 0) {
          await tx.insert(pointsLedger).values({ customerId: lot.customerId, deltaKurus: -take, reason: "Hediye RemiPara'nın süresi doldu", dedupeKey: `gift-expire:${lot.id}` }).onConflictDoNothing({ target: pointsLedger.dedupeKey });
          await tx.update(customers).set({ pointsKurus: sql`${customers.pointsKurus} - ${take}` }).where(eq(customers.id, lot.customerId));
        }
      }
      await tx.update(walletGifts).set({ remainingKurus: 0, expiredAt: new Date() }).where(eq(walletGifts.id, lot.id));
    });
  }
  return due.length;
}

/** Müşterinin süresi dolmamış hediye bakiyesi ve hediye kalemleri (bitişi en yakın önce). */
export async function activeGiftLots(customerId: number) {
  const lots = await db
    .select({ id: walletGifts.id, amountKurus: walletGifts.amountKurus, remainingKurus: walletGifts.remainingKurus, expiresAt: walletGifts.expiresAt, message: walletGifts.message, source: walletGifts.source })
    .from(walletGifts)
    .where(and(eq(walletGifts.customerId, customerId), isNull(walletGifts.expiredAt), gt(walletGifts.expiresAt, new Date()), gt(walletGifts.remainingKurus, 0)))
    .orderBy(asc(walletGifts.expiresAt));
  return { totalKurus: lots.reduce((sum, lot) => sum + lot.remainingKurus, 0), soonest: lots[0]?.expiresAt ?? null, lots };
}

export async function giftTotals(customerIds: number[]) {
  if (!customerIds.length) return new Map<number, number>();
  const rows = await db
    .select({ customerId: walletGifts.customerId, total: sql<number>`coalesce(sum(${walletGifts.remainingKurus}), 0)::int` })
    .from(walletGifts)
    .where(and(inArray(walletGifts.customerId, customerIds), isNull(walletGifts.expiredAt), gt(walletGifts.expiresAt, new Date())))
    .groupBy(walletGifts.customerId);
  return new Map(rows.map((row) => [row.customerId, row.total]));
}
