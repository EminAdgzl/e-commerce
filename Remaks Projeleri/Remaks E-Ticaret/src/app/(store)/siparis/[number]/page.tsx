import { and, asc, eq, inArray } from "drizzle-orm";
import { ReorderButton } from "@/components/reorder-button";
import { CheckCircle2, XCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { existsSync } from "node:fs";
import path from "node:path";
import { BankAccounts, CopyButton, type BankCard } from "@/components/bank-accounts";
import { ClearCart } from "@/components/clear-cart";
import { OrderDetails, OrderTimeline, STATUS_LABEL, statusClass } from "@/components/order-view";
import { ReturnPanel } from "@/components/return-panel";
import { TrackEvent } from "@/components/track-event";
import { db } from "@/db";
import { orderItems, products, returnItems, returnRequests, variants } from "@/db/schema";
import { bankOf, compactIban, formatIban } from "@/lib/banks";
import { formatTry } from "@/lib/money";
import { findAccessibleOrder } from "@/lib/orders/access";
import { getSiteSettings } from "@/lib/settings";
import { RETURN_REASON_LABEL, RETURN_STATUS_LABEL, returnableQuantities } from "@/lib/returns/service";

export const metadata: Metadata = { title: "Sipariş", robots: { index: false } };

/** Hesapları karta çevirir; public/bankalar altında logo dosyası varsa onu kullanır. */
function bankCards(accounts: { bank: string; holder: string; iban: string }[]): BankCard[] {
  return accounts.map((account) => {
    const brand = bankOf(account.iban, account.bank);
    const file = brand.slug ? ["svg", "png", "webp"].map((ext) => `bankalar/${brand.slug}.${ext}`).find((name) => existsSync(path.join(process.cwd(), "public", name))) : undefined;
    return {
      bank: account.bank.trim() || brand.name,
      holder: account.holder,
      iban: compactIban(account.iban),
      ibanText: formatIban(account.iban),
      color: brand.color,
      ink: brand.ink,
      mark: brand.slug ? brand.mark : account.bank.trim() || brand.name,
      logo: file ? `/${file}` : null,
    };
  });
}

type Props = { params: Promise<{ number: string }>; searchParams: Promise<{ k?: string }> };

export default async function OrderPage({ params, searchParams }: Props) {
  const { number } = await params;
  const { k } = await searchParams;
  const access = await findAccessibleOrder(number, k);
  if (!access) notFound();
  const { order } = access;

  const success = ["paid", "preparing", "shipped", "delivered"].includes(order.status);
  const failed = order.status === "payment_failed" || order.status === "expired";
  const awaitingTransfer = order.status === "pending_payment" && order.paymentMethod === "bank_transfer";
  const site = await getSiteSettings();
  const purchaseItems = success
    ? (await db.select({ sku: orderItems.sku, name: orderItems.productName, price: orderItems.unitPriceKurus, quantity: orderItems.quantity, color: orderItems.colorName }).from(orderItems).where(eq(orderItems.orderId, order.id))).map(
        (item) => ({ id: item.sku, name: item.name, priceKurus: item.price, quantity: item.quantity, variant: item.color }),
      )
    : [];

  const [returnable, requests] = await Promise.all([
    returnableQuantities(order.id),
    db.select().from(returnRequests).where(eq(returnRequests.orderId, order.id)).orderBy(asc(returnRequests.id)),
  ]);
  const requestItems = requests.length
    ? await db
        .select({ returnId: returnItems.returnId, quantity: returnItems.quantity, name: orderItems.productName })
        .from(returnItems)
        .innerJoin(orderItems, eq(orderItems.id, returnItems.orderItemId))
        .where(inArray(returnItems.returnId, requests.map((r) => r.id)))
    : [];

  const reviewable = order.status === "delivered"
    ? await db
        .selectDistinct({ slug: products.slug, name: products.name })
        .from(orderItems)
        .innerJoin(variants, eq(variants.id, orderItems.variantId))
        .innerJoin(products, and(eq(products.id, variants.productId), eq(products.status, "active")))
        .where(eq(orderItems.orderId, order.id))
    : [];

  const reorderItems = order.status === "delivered"
    ? (await db.select({ variantId: orderItems.variantId, quantity: orderItems.quantity }).from(orderItems).where(eq(orderItems.orderId, order.id))).flatMap((item) =>
        item.variantId ? [{ variantId: item.variantId, quantity: item.quantity }] : [],
      )
    : [];

  return (
    <div className="wrap-read pt-6">
      {(success || awaitingTransfer) && <ClearCart />}

      {success && order.status === "paid" && (
        <div className="mb-6 flex items-start gap-3 rounded-[20px] bg-green-50 p-5">
          <CheckCircle2 aria-hidden className="mt-1 size-7 shrink-0 text-stock" />
          <div>
            <h1 className="text-3xl font-medium">Siparişini aldık, teşekkürler.</h1>
            <p className="mt-1">Sipariş özetini {order.email} adresine gönderdik.</p>
          </div>
        </div>
      )}

      {failed && (
        <div className="mb-6 flex items-start gap-3 rounded-[20px] bg-red-50 p-5">
          <XCircle aria-hidden className="mt-1 size-7 shrink-0 text-danger" />
          <div>
            <h1 className="text-3xl font-medium">Ödeme alınamadı.</h1>
            <p className="mt-1">Kartından para çekilmedi, sepetin duruyor. Tekrar deneyebilirsin.</p>
            <Link href="/sepet" className="btn btn-primary mt-3">Sepete dön, tekrar dene</Link>
          </div>
        </div>
      )}

      {awaitingTransfer && (
        <div className="mb-6 rounded-[20px] bg-accent-tint p-5">
          <h1 className="text-3xl font-medium">Siparişin ayrıldı, havaleni bekliyoruz.</h1>
          <p className="mt-1">
            Aşağıdaki hesaplardan birine gönder
            {order.expiresAt && `, son gün ${order.expiresAt.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" })}`}.
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-white p-3">
              <div>
                <p className="text-[13px] text-muted">Gönderilecek tutar</p>
                <p className="price text-2xl font-semibold">{formatTry(order.totalKurus)}</p>
              </div>
              <CopyButton value={(order.totalKurus / 100).toFixed(2).replace(".", ",")} label="Tutarı" />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-white p-3">
              <div>
                <p className="text-[13px] text-muted">Açıklamaya yaz</p>
                <p className="price text-2xl font-semibold">{order.number}</p>
              </div>
              <CopyButton value={order.number} label="Sipariş numarasını" />
            </div>
          </div>
          <div className="mt-3">
            <BankAccounts accounts={bankCards(site.bankTransfer.accounts)} />
          </div>
        </div>
      )}

      {order.status === "pending_payment" && !awaitingTransfer && (
        <div className="mb-6 rounded-[20px] bg-accent-tint p-5">
          <h1 className="text-2xl font-medium">Ödemeni kontrol ediyoruz.</h1>
          <p className="mt-1">Sonuç netleşince {order.email} adresine haber vereceğiz. Tekrar ödeme yapmana gerek yok.</p>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="price text-2xl font-medium">Sipariş {order.number}</h2>
        <span className={`rounded-full px-3 py-1 text-sm font-medium ${statusClass(order.status)}`}>
          {STATUS_LABEL[order.status]}
        </span>
      </div>

      <OrderTimeline status={order.status} />
      {/* Satın alma olayı (reklam/analiz): ödemesi alınmış siparişte, son 2 günde açılırsa, tarayıcı başına bir kez. */}
      {success && order.paidAt && Date.now() - order.paidAt.getTime() < 2 * 86_400_000 && (
        <TrackEvent event="purchase" transactionId={order.number} valueKurus={order.totalKurus} items={purchaseItems} />
      )}
      <OrderDetails order={order} />

      {order.status === "delivered" && access.customer?.id === order.customerId && reorderItems.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-line bg-white p-4">
          <p className="text-[15px]"><span className="font-medium">Aynılarından yine lazım mı?</span> <span className="text-muted">Ürünler aynı adetle sepete eklenir, güncel fiyat sepette görünür.</span></p>
          <ReorderButton items={reorderItems} />
        </div>
      )}

      {order.status === "delivered" && access.customer?.id === order.customerId && reviewable.length > 0 && (
        <section className="mt-6 rounded-[20px] border border-line bg-white p-5" aria-labelledby="degerlendir">
          <h2 id="degerlendir" className="text-xl font-medium">Aldığın ürünleri değerlendir</h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {reviewable.map((product) => (
              <li key={product.slug}>
                <Link href={`/urun/${product.slug}#yorumlar`} className="btn btn-ghost">{product.name}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ReturnPanel
        orderNumber={order.number}
        token={k ?? null}
        canCreate={["shipped", "delivered"].includes(order.status)}
        items={returnable.map(({ item, returnable: count }) => ({
          id: item.id,
          name: item.productName,
          detail: `${item.colorName}${item.sizeLabel ? `, ${item.sizeLabel} cm` : ""}`,
          returnable: count,
          unitPaidKurus: Math.floor((item.unitPriceKurus * item.quantity - item.discountKurus) / item.quantity),
        }))}
        requests={requests.map((request) => ({
          id: request.id,
          number: request.number,
          status: request.status,
          statusLabel: RETURN_STATUS_LABEL[request.status],
          reasonLabel: RETURN_REASON_LABEL[request.reason],
          adminNote: request.adminNote,
          amountKurus: request.refundKurus ?? request.proposedRefundKurus,
          items: requestItems.filter((i) => i.returnId === request.id).map((i) => `${i.quantity} x ${i.name}`),
        }))}
      />
    </div>
  );
}
