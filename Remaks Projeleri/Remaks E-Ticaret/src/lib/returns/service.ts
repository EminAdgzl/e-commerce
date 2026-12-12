import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { db } from "@/db";
import { customers, orderItems, orders, pointsLedger, returnEvents, returnItems, returnRequests, stockMovements, variants } from "@/db/schema";
import { notifyAdmins } from "@/lib/activity";
import { flushEmailOutbox, queueEmail } from "@/lib/mail";
import { formatTry } from "@/lib/money";

export const WITHDRAWAL_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
const INACTIVE = ["rejected", "cancelled"] as const;

export const RETURN_STATUS_LABEL: Record<string, string> = {
  requested: "Onay bekliyor",
  approved: "Onaylandı, ürün bekleniyor",
  rejected: "Reddedildi",
  received: "Ürün teslim alındı",
  refunded: "Para iadesi yapıldı",
  cancelled: "İptal edildi",
};

export const RETURN_REASON_LABEL: Record<string, string> = {
  change_mind: "Vazgeçtim (cayma hakkı)",
  damaged: "Ürün hasarlı geldi",
  defective: "Ürün kusurlu",
  wrong_item: "Yanlış ürün geldi",
  other: "Diğer",
};

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reason = (typeof returnRequests.$inferSelect)["reason"];

/** Sipariş kalemi başına iade edilebilir adet: açık veya tamamlanmış talepler düşülür. */
export async function returnableQuantities(orderId: number, conn: Pick<Tx, "select"> = db) {
  const items = await conn.select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(asc(orderItems.id));
  const used = await conn
    .select({ orderItemId: returnItems.orderItemId, quantity: sql<number>`sum(${returnItems.quantity})::int` })
    .from(returnItems)
    .innerJoin(returnRequests, eq(returnRequests.id, returnItems.returnId))
    .where(and(eq(returnRequests.orderId, orderId), notInArray(returnRequests.status, [...INACTIVE])))
    .groupBy(returnItems.orderItemId);
  const usedBy = new Map(used.map((row) => [row.orderItemId, row.quantity]));
  return items.map((item) => ({ item, returnable: item.quantity - (usedBy.get(item.id) ?? 0) }));
}

/** Vazgeçme yalnızca süresi içinde; hasar ve kusur bildirimi teslim sonrası her zaman açılabilir. */
export function reasonProblem(reason: Reason, order: { status: string; deliveredAt: Date | null }, now = Date.now()) {
  if (!["shipped", "delivered"].includes(order.status)) return "Bu sipariş için henüz iade talebi açılamaz.";
  if (reason === "change_mind") {
    if (order.deliveredAt && now - order.deliveredAt.getTime() > WITHDRAWAL_DAYS * DAY_MS) {
      return `Vazgeçme süresi teslimden sonraki ${WITHDRAWAL_DAYS} gündür ve dolmuş. Ürün kusurluysa ilgili nedeni seç.`;
    }
    return null;
  }
  if (order.status !== "delivered") return "Bu neden için ürünün teslim edilmiş olması gerekir.";
  return null;
}

export type CreateReturnInput = {
  orderId: number;
  customerId: number | null;
  reason: Reason;
  note: string;
  items: { orderItemId: number; quantity: number }[];
};

export async function createReturn(input: CreateReturnInput): Promise<{ error: string } | { number: string }> {
  const result = await db.transaction(async (tx): Promise<{ error: string } | { number: string }> => {
    // Sipariş kilitlenir: aynı anda iki talep aynı adedi alamaz.
    const [order] = await tx.select().from(orders).where(eq(orders.id, input.orderId)).for("update");
    if (!order) return { error: "Sipariş bulunamadı." };
    const problem = reasonProblem(input.reason, order);
    if (problem) return { error: problem };

    const wanted = input.items.filter((item) => item.quantity > 0);
    if (wanted.length === 0) return { error: "İade edilecek en az bir ürün seç." };

    const available = await returnableQuantities(order.id, tx);
    const lines: { orderItemId: number; quantity: number; refundKurus: number }[] = [];
    for (const want of wanted) {
      const row = available.find((a) => a.item.id === want.orderItemId);
      if (!row) return { error: "Seçilen ürün bu siparişte yok." };
      if (want.quantity > row.returnable) return { error: `${row.item.productName} için en fazla ${row.returnable} adet iade edilebilir.` };
      // İndirim adede göre paylaştırılır: müşteriye ödediği kadar iade edilir.
      const paid = row.item.unitPriceKurus * row.item.quantity - row.item.discountKurus;
      lines.push({
        orderItemId: want.orderItemId,
        quantity: want.quantity,
        refundKurus: Math.floor((paid * want.quantity) / row.item.quantity),
      });
    }

    const number = `IAD-${randomBytes(4).toString("hex").toUpperCase()}`;
    const proposed = lines.reduce((sum, line) => sum + line.refundKurus, 0);
    const [created] = await tx
      .insert(returnRequests)
      .values({
        number,
        orderId: order.id,
        customerId: input.customerId,
        reason: input.reason,
        note: input.note,
        proposedRefundKurus: proposed,
      })
      .returning({ id: returnRequests.id });
    await tx.insert(returnItems).values(lines.map((line) => ({ ...line, returnId: created.id })));
    await tx.insert(returnEvents).values({ returnId: created.id, message: "Müşteri iade talebi açtı" });
    await notifyAdmins(tx, "return", `İade talebi: ${number}, sipariş ${order.number}`, "/admin/iadeler");
    await queueEmail(
      tx,
      `return-created:${created.id}`,
      order.email,
      `İade talebin alındı: ${number}`,
      `${order.number} numaralı siparişin için iade talebini aldık. İnceleyip sana haber vereceğiz.`,
    );
    return { number };
  });
  await flushEmailOutbox();
  return result;
}

const TRANSITIONS: Record<string, string[]> = {
  requested: ["approved", "rejected", "cancelled"],
  approved: ["received", "rejected"],
  received: ["refunded"],
};

export function nextReturnStatuses(status: string) {
  return (TRANSITIONS[status] ?? []).filter((next) => next !== "cancelled");
}

export type ReturnAction =
  | { next: "approved"; note: string }
  | { next: "rejected"; note: string }
  | { next: "received"; restock: boolean }
  | { next: "refunded"; refundKurus: number }
  | { next: "cancelled" };

async function restockOnce(tx: Tx, returnId: number, number: string) {
  const claimed = await tx
    .update(returnRequests)
    .set({ restockedAt: new Date() })
    .where(and(eq(returnRequests.id, returnId), sql`${returnRequests.restockedAt} is null`))
    .returning({ id: returnRequests.id });
  if (claimed.length === 0) return;
  const rows = await tx
    .select({ quantity: returnItems.quantity, variantId: orderItems.variantId })
    .from(returnItems)
    .innerJoin(orderItems, eq(orderItems.id, returnItems.orderItemId))
    .where(eq(returnItems.returnId, returnId));
  for (const row of rows) {
    if (row.variantId === null) continue;
    await tx.update(variants).set({ stock: sql`${variants.stock} + ${row.quantity}` }).where(eq(variants.id, row.variantId));
    await tx.insert(stockMovements).values({ variantId: row.variantId, delta: row.quantity, reason: `İade ${number}` });
  }
}

/** İade edilen tutarın kazandırdığı puan geri alınır; bakiye eksiye düşmez. */
async function clawBackPoints(tx: Tx, returnId: number, order: typeof orders.$inferSelect, refundKurus: number) {
  if (!order.customerId) return;
  const [earned] = await tx.select().from(pointsLedger).where(eq(pointsLedger.dedupeKey, `earn:${order.id}`)).limit(1);
  if (!earned) return;
  const base = order.totalKurus - order.shippingKurus;
  const amount = Math.min(Math.floor((earned.deltaKurus * refundKurus) / Math.max(base, 1)), earned.deltaKurus);
  if (amount <= 0) return;
  const inserted = await tx
    .insert(pointsLedger)
    .values({ customerId: order.customerId, orderId: order.id, deltaKurus: -amount, reason: `Sipariş ${order.number} iadesi`, dedupeKey: `clawback:${returnId}` })
    .onConflictDoNothing({ target: pointsLedger.dedupeKey })
    .returning({ id: pointsLedger.id });
  if (inserted.length) {
    await tx.update(customers).set({ pointsKurus: sql`greatest(${customers.pointsKurus} - ${amount}, 0)` }).where(eq(customers.id, order.customerId));
  }
}

/** Her iade adımı burada: geçersiz geçişi, fazla iadeyi ve çift stok girişini engeller. */
export async function changeReturn(returnId: number, action: ReturnAction): Promise<string | null> {
  const error = await db.transaction(async (tx): Promise<string | null> => {
    const [request] = await tx.select().from(returnRequests).where(eq(returnRequests.id, returnId)).for("update");
    if (!request) return "İade talebi bulunamadı.";
    if (!(TRANSITIONS[request.status] ?? []).includes(action.next)) return "Bu işlem yapılamaz. Sayfayı yenile.";
    const [order] = await tx.select().from(orders).where(eq(orders.id, request.orderId)).for("update");

    const change: Partial<typeof returnRequests.$inferInsert> = { status: action.next, updatedAt: new Date() };
    let event: string;
    let mail: { subject: string; body: string } | null = null;

    if (action.next === "approved") {
      change.adminNote = action.note;
      event = "İade onaylandı";
      mail = {
        subject: `İade talebin onaylandı: ${request.number}`,
        body: `${request.number} numaralı iade talebin onaylandı.${action.note ? `\n\n${action.note}` : ""}`,
      };
    } else if (action.next === "rejected") {
      if (!action.note.trim()) return "Ret nedenini yaz, müşteriye gösterilecek.";
      change.adminNote = action.note;
      event = `İade reddedildi: ${action.note}`;
      mail = { subject: `İade talebin hakkında: ${request.number}`, body: `İade talebin reddedildi.\n\nNeden: ${action.note}` };
    } else if (action.next === "received") {
      if (action.restock) await restockOnce(tx, request.id, request.number);
      event = action.restock ? "Ürün teslim alındı, stoğa eklendi" : "Ürün teslim alındı, stoğa eklenmedi";
      mail = { subject: `İade ürünün bize ulaştı: ${request.number}`, body: "Ürünü teslim aldık, para iadeni başlatıyoruz." };
    } else if (action.next === "refunded") {
      const [{ refunded }] = await tx
        .select({ refunded: sql<number>`coalesce(sum(${returnRequests.refundKurus}), 0)::int` })
        .from(returnRequests)
        .where(eq(returnRequests.orderId, order.id));
      const limit = order.totalKurus - refunded;
      if (action.refundKurus <= 0) return "İade tutarı 0'dan büyük olmalı.";
      if (action.refundKurus > limit) return `Bu siparişte en fazla ${formatTry(limit)} iade edilebilir.`;
      change.refundKurus = action.refundKurus;
      await clawBackPoints(tx, request.id, order, action.refundKurus);
      event =`Para iadesi kaydedildi: ${formatTry(action.refundKurus)}`;
      mail = {
        subject: `Para iaden yapıldı: ${request.number}`,
        body: `${formatTry(action.refundKurus)} iade edildi. Kartına yansıması bankana göre birkaç gün sürebilir.`,
      };
    } else {
      event = "Müşteri talebi iptal etti";
    }

    await tx.update(returnRequests).set(change).where(eq(returnRequests.id, request.id));
    await tx.insert(returnEvents).values({ returnId: request.id, message: event });
    if (mail) await queueEmail(tx, `return-${action.next}:${request.id}`, order.email, mail.subject, mail.body);
    return null;
  });
  await flushEmailOutbox();
  return error;
}

/** Sipariş satırları için en güncel iade durumu. */
export async function returnStatusByOrder(orderIds: number[]) {
  if (orderIds.length === 0) return new Map<number, string>();
  const rows = await db
    .select({ orderId: returnRequests.orderId, status: returnRequests.status })
    .from(returnRequests)
    .where(and(inArray(returnRequests.orderId, orderIds), notInArray(returnRequests.status, [...INACTIVE])))
    .orderBy(asc(returnRequests.id));
  return new Map(rows.map((row) => [row.orderId, row.status]));
}
