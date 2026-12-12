import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { orderItems, orders, payments, refundLines, returnEvents, returnItems, returnRequests } from "@/db/schema";
import { getProvider, type PaymentProvider } from "@/lib/payments";
import type { PaymentTransaction } from "@/lib/payments/types";
import { formatTry } from "@/lib/money";
import { changeReturn } from "./service";

/** Hangi ödeme kalemlerinden ne kadar iade edileceğini seçer: önce iade edilen ürünler. */
export function planRefund(
  amountKurus: number,
  transactions: PaymentTransaction[],
  refundedByTx: Map<string, number>,
  preferredItemIds: string[],
) {
  const ordered = [
    ...transactions.filter((t) => preferredItemIds.includes(t.itemId)),
    ...transactions.filter((t) => !preferredItemIds.includes(t.itemId)),
  ];
  const lines: { paymentTransactionId: string; amountKurus: number }[] = [];
  let left = amountKurus;
  for (const transaction of ordered) {
    if (left <= 0) break;
    const available = transaction.paidKurus - (refundedByTx.get(transaction.paymentTransactionId) ?? 0);
    const take = Math.min(available, left);
    if (take > 0) {
      lines.push({ paymentTransactionId: transaction.paymentTransactionId, amountKurus: take });
      left -= take;
    }
  }
  return left > 0 ? null : lines;
}

/** Bu iade ödeme sağlayıcısından yapılabilir mi? */
export async function refundableProvider(orderId: number) {
  const [payment] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.orderId, orderId), eq(payments.status, "succeeded")))
    .limit(1);
  const provider = payment ? getProvider(payment.provider) : null;
  const transactions = (payment?.transactions ?? []) as PaymentTransaction[];
  return payment && provider?.refund && transactions.length ? { payment, provider, transactions } : null;
}

/**
 * Parayı sağlayıcıdan iade eder. Her kalem önce "bekliyor" yazılır, sonra çağrılır:
 * süreç yarıda kesilse bile hangi kalemin denendiği bellidir, para iki kez çıkmaz.
 */
export async function refundThroughProvider(
  returnId: number,
  amountKurus: number,
  override?: { provider: PaymentProvider },
): Promise<string | null> {
  const [request] = await db.select().from(returnRequests).where(eq(returnRequests.id, returnId)).limit(1);
  if (!request) return "İade talebi bulunamadı.";
  if (request.status !== "received") return "Para iadesi için ürünün teslim alınmış olması gerekir.";

  const source = await refundableProvider(request.orderId);
  if (!source) return "Bu sipariş ödeme kuruluşundan iade edilemiyor. Elle iade edip işaretle.";
  const provider = override?.provider ?? source.provider;

  const reserved = await db.transaction(async (tx) => {
    await tx.select({ id: orders.id }).from(orders).where(eq(orders.id, request.orderId)).for("update");
    const [locked] = await tx.select().from(returnRequests).where(eq(returnRequests.id, returnId)).for("update");
    if (locked.status !== "received") return { error: "Bu iade zaten işlendi. Sayfayı yenile." };

    const own = await tx.select().from(refundLines).where(eq(refundLines.returnId, returnId));
    if (own.some((line) => line.status === "pending")) {
      return { error: "Önceki iade denemesinin sonucu bilinmiyor. iyzico panelini kontrol edip elle işaretle." };
    }
    const alreadyDone = own.filter((l) => l.status === "succeeded").reduce((sum, l) => sum + l.amountKurus, 0);
    if (amountKurus <= alreadyDone) return { error: "Tutar daha önce iade edilenden düşük olamaz." };

    const transactionIds = source.transactions.map((t) => t.paymentTransactionId);
    const refunded = await tx
      .select({ id: refundLines.paymentTransactionId, total: sql<number>`sum(${refundLines.amountKurus})::int` })
      .from(refundLines)
      .where(and(inArray(refundLines.paymentTransactionId, transactionIds), inArray(refundLines.status, ["pending", "succeeded"])))
      .groupBy(refundLines.paymentTransactionId);
    const items = await tx
      .select({ sku: orderItems.sku })
      .from(returnItems)
      .innerJoin(orderItems, eq(orderItems.id, returnItems.orderItemId))
      .where(eq(returnItems.returnId, returnId));

    const plan = planRefund(amountKurus - alreadyDone, source.transactions, new Map(refunded.map((r) => [r.id, r.total])), items.map((i) => i.sku));
    if (!plan) return { error: "Bu tutar ödemenin kalan iade edilebilir tutarını aşıyor." };

    const lines = await tx
      .insert(refundLines)
      .values(plan.map((line) => ({ ...line, returnId })))
      .returning();
    return { lines };
  });
  if ("error" in reserved) return reserved.error ?? null;

  // Sağlayıcı çağrısı işlemin dışında: bağlantı takılırsa kilit tutulmaz.
  for (const line of reserved.lines) {
    const result = await provider.refund!({
      paymentTransactionId: line.paymentTransactionId,
      amountKurus: line.amountKurus,
      conversationId: `${request.number}-${line.id}`,
    });
    if (result === "unknown") {
      return "iyzico'dan yanıt alınamadı, para çıkmış olabilir. iyzico panelini kontrol et; iade yapıldıysa elle işaretle.";
    }
    if (result !== "ok") {
      await db.update(refundLines).set({ status: "failed", errorMessage: result.error }).where(eq(refundLines.id, line.id));
      await db.insert(returnEvents).values({ returnId, message: `iyzico iadesi başarısız: ${result.error}` });
      return `iyzico iadeyi reddetti: ${result.error}`;
    }
    await db.update(refundLines).set({ status: "succeeded" }).where(eq(refundLines.id, line.id));
  }

  await db.insert(returnEvents).values({ returnId, message: `${formatTry(amountKurus)} ödeme kuruluşundan iade edildi` });
  return changeReturn(returnId, { next: "refunded", refundKurus: amountKurus });
}
