import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { randomBytes } from "node:crypto";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { influencerPayouts, influencers, orders, promotionRedemptions, refundLines, returnRequests } from "@/db/schema";
import { logAudit } from "@/lib/activity";
import { formatTry } from "@/lib/money";
import { WITHDRAWAL_DAYS } from "@/lib/returns/service";

type Conn = Pick<NodePgDatabase<typeof schema>, "select">;

const SOLD = ["paid", "preparing", "shipped", "delivered"] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

export const newPortalToken = () => randomBytes(24).toString("hex");

export type CommissionLine = {
  influencerId: number;
  orderId: number;
  number: string;
  date: Date;
  status: string;
  deliveredAt: Date | null;
  totalKurus: number;
  shippingKurus: number;
  refundedKurus: number;
  commissionBps: number;
  code: string | null;
  // Henüz sonuçlanmamış iade talebi varsa komisyon kesinleşmez.
  openReturn?: boolean;
};

/** Komisyon kargosuz, iade düşülmüş tutar üzerinden hesaplanır. */
export function commissionOf(line: Pick<CommissionLine, "totalKurus" | "shippingKurus" | "refundedKurus" | "commissionBps">) {
  const base = Math.max(line.totalKurus - line.shippingKurus - line.refundedKurus, 0);
  return { baseKurus: base, commissionKurus: Math.floor((base * line.commissionBps) / 10_000) };
}

/** Cayma süresi bitmeden ve açık iade talebi varken komisyon kesinleşmez: ürün geri dönebilir. */
export function isConfirmed(line: Pick<CommissionLine, "status" | "deliveredAt" | "openReturn">, now = Date.now()) {
  return !line.openReturn && line.status === "delivered" && line.deliveredAt !== null && now - line.deliveredAt.getTime() > WITHDRAWAL_DAYS * DAY_MS;
}

export async function commissionLines(influencerIds: number[], conn: Conn = db): Promise<CommissionLine[]> {
  if (influencerIds.length === 0) return [];
  // İade edilen tutar: sonuçlanmış iadeler + sağlayıcıdan çıkmış ama talebi henüz kapanmamış iade satırları.
  const refunded = sql<string>`coalesce((select sum(${returnRequests.refundKurus}) from ${returnRequests} where ${returnRequests.orderId} = ${orders.id} and ${returnRequests.status} = 'refunded'), 0)
    + coalesce((select sum(${refundLines.amountKurus}) from ${refundLines} join ${returnRequests} on ${returnRequests.id} = ${refundLines.returnId} where ${returnRequests.orderId} = ${orders.id} and ${returnRequests.status} <> 'refunded' and ${refundLines.status} = 'succeeded'), 0)`;
  const openReturn = sql<boolean>`exists(select 1 from ${returnRequests} where ${returnRequests.orderId} = ${orders.id} and ${returnRequests.status} in ('requested', 'approved', 'received'))`;
  const rows = await conn
    .select({
      influencerId: promotionRedemptions.influencerId,
      orderId: orders.id,
      number: orders.number,
      date: orders.createdAt,
      status: orders.status,
      deliveredAt: orders.deliveredAt,
      totalKurus: orders.totalKurus,
      shippingKurus: orders.shippingKurus,
      refundedKurus: refunded,
      openReturn,
      commissionBps: promotionRedemptions.commissionBps,
      code: promotionRedemptions.code,
    })
    .from(promotionRedemptions)
    .innerJoin(orders, eq(orders.id, promotionRedemptions.orderId))
    .where(and(inArray(promotionRedemptions.influencerId, influencerIds), isNotNull(promotionRedemptions.commissionBps), inArray(orders.status, [...SOLD])))
    .orderBy(desc(orders.createdAt));
  return rows.map((row) => ({ ...row, influencerId: row.influencerId!, commissionBps: row.commissionBps!, refundedKurus: Number(row.refundedKurus) }));
}

export function summarize(lines: CommissionLine[], paidKurus: number, now = Date.now()) {
  const summary = { orders: lines.length, revenueKurus: 0, pendingKurus: 0, confirmedKurus: 0, paidKurus, balanceKurus: 0 };
  for (const line of lines) {
    const { baseKurus, commissionKurus } = commissionOf(line);
    summary.revenueKurus += baseKurus;
    if (isConfirmed(line, now)) summary.confirmedKurus += commissionKurus;
    else summary.pendingKurus += commissionKurus;
  }
  summary.balanceKurus = summary.confirmedKurus - paidKurus;
  return summary;
}

export function monthly(lines: CommissionLine[]) {
  const months = new Map<string, { month: string; orders: number; revenueKurus: number; commissionKurus: number }>();
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit" });
  for (const line of lines) {
    const month = format.format(line.date);
    const row = months.get(month) ?? { month, orders: 0, revenueKurus: 0, commissionKurus: 0 };
    const { baseKurus, commissionKurus } = commissionOf(line);
    row.orders += 1;
    row.revenueKurus += baseKurus;
    row.commissionKurus += commissionKurus;
    months.set(month, row);
  }
  return [...months.values()].sort((a, b) => b.month.localeCompare(a.month));
}

export async function paidTotals(influencerIds: number[], conn: Conn = db) {
  if (influencerIds.length === 0) return new Map<number, number>();
  const rows = await conn
    .select({ id: influencerPayouts.influencerId, total: sql<string>`sum(${influencerPayouts.amountKurus})` })
    .from(influencerPayouts)
    .where(inArray(influencerPayouts.influencerId, influencerIds))
    .groupBy(influencerPayouts.influencerId);
  return new Map(rows.map((row) => [row.id, Number(row.total)]));
}

/** Ödeme kaydı parayı göndermez, yalnızca kaydeder. Kesinleşen bakiyeyi aşamaz. */
export async function recordPayout(influencerId: number, amountKurus: number, note: string, actor: string): Promise<string | null> {
  return db.transaction(async (tx) => {
    // Aynı anda iki kayıt bakiyeyi birlikte aşamasın.
    const [influencer] = await tx.select().from(influencers).where(eq(influencers.id, influencerId)).for("update");
    if (!influencer) return "Influencer bulunamadı.";
    const lines = await commissionLines([influencerId], tx);
    const paid = (await paidTotals([influencerId], tx)).get(influencerId) ?? 0;
    const { balanceKurus } = summarize(lines, paid);
    if (amountKurus > balanceKurus) return `Kesinleşen bakiye ${formatTry(Math.max(balanceKurus, 0))}. Bundan fazlası kaydedilemez.`;
    await tx.insert(influencerPayouts).values({ influencerId, amountKurus, note, createdBy: actor });
    await logAudit(tx, actor, "influencer", influencerId, `Ödeme kaydedildi: ${formatTry(amountKurus)}`);
    return null;
  });
}

export async function listInfluencersWithStats() {
  const rows = await db.select().from(influencers).orderBy(asc(influencers.name));
  const ids = rows.map((row) => row.id);
  const [lines, paid] = await Promise.all([commissionLines(ids), paidTotals(ids)]);
  return rows.map((row) => ({ ...row, summary: summarize(lines.filter((line) => line.influencerId === row.id), paid.get(row.id) ?? 0) }));
}
