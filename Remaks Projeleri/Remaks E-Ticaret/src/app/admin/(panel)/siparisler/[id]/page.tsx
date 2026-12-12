import { and, asc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OrderStatusForm } from "@/components/admin/order-status-form";
import { ShipmentPanel } from "@/components/admin/shipment-panel";
import { OrderDetails, statusClass } from "@/components/order-view";
import { db } from "@/db";
import { orderEvents, orders, payments, promotionRedemptions, promotions } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { nextStatuses, STATUS_LABEL } from "@/lib/orders/service";
import { getSiteSettings } from "@/lib/settings";
import { basitKargoConfigured } from "@/lib/shipping/basitkargo";
import { activeShipment, carrierTrackingUrl, SHIPMENT_STATUS } from "@/lib/shipping/service";

export const metadata: Metadata = { title: "Sipariş" };

export default async function AdminOrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin("orders");
  const id = Number.parseInt((await params).id, 10);
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647) notFound();

  const [order] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
  if (!order) notFound();
  const events = await db.select().from(orderEvents).where(eq(orderEvents.orderId, id)).orderBy(asc(orderEvents.id));
  const paymentRows = await db.select().from(payments).where(eq(payments.orderId, id)).orderBy(asc(payments.id));
  const site = await getSiteSettings();
  const shipment = await activeShipment(id);
  const shipmentView = shipment
    ? {
        id: shipment.id,
        barcode: shipment.barcode,
        handlerName: shipment.handlerName,
        trackingCode: shipment.trackingCode,
        status: shipment.status,
        statusLabel: SHIPMENT_STATUS[shipment.status]?.label ?? shipment.status,
        lastState: shipment.lastState,
        priceKurus: shipment.priceKurus,
        desi: shipment.desi,
        trackingUrl: await carrierTrackingUrl(shipment),
        canCancel: ["NEW", "READY_TO_SHIP"].includes(shipment.status),
        syncedAt: shipment.syncedAt?.toISOString() ?? null,
      }
    : null;
  // Çarktan kazanılan hediye: fiyattan düşmez, paketlerken unutulmasın diye en üstte gösterilir.
  const gifts = await db
    .select({ name: promotionRedemptions.promotionName, code: promotionRedemptions.code })
    .from(promotionRedemptions)
    .innerJoin(promotions, eq(promotions.id, promotionRedemptions.promotionId))
    .where(and(eq(promotionRedemptions.orderId, id), eq(promotions.discountType, "gift")));

  return (
    <>
      <Link href="/admin/siparisler" className="text-sm underline">Siparişlere dön</Link>
      <div className="mt-1 mb-4 flex flex-wrap items-center gap-3">
        <h1 className="price font-display text-3xl font-semibold">{order.number}</h1>
        <span className={`rounded-full px-3 py-1 text-sm font-medium ${statusClass(order.status)}`}>{STATUS_LABEL[order.status]}</span>
      </div>

      {gifts.map((gift) => (
        <p key={gift.code ?? gift.name} className="mb-3 rounded-2xl border-2 border-dashed border-accent bg-accent-tint p-3 text-[15px] font-semibold">
          Hediye eklenecek: {gift.name.replace(/^Hediye: /, "")}{gift.code ? ` (kupon ${gift.code})` : ""}
        </p>
      ))}

      {/* Kargo, siparişin en sık yapılan işi: sayfanın en üstünde durur. */}
      <div className="mb-4 max-w-2xl">
        <ShipmentPanel orderId={order.id} canShip={["paid", "preparing"].includes(order.status)} configured={basitKargoConfigured()} shipment={shipmentView} />
      </div>

      <OrderDetails order={order} />

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <OrderStatusForm orderId={order.id} next={nextStatuses(order.status)} carriers={site.carriers.map((c) => c.name)} />
        </div>
        <div className="stage p-5 text-[15px]">
          <h2 className="font-medium">Müşteri</h2>
          <p className="mt-1">{order.email}</p>
          <p className="text-muted">{order.customerId ? "Üye" : "Üyeliksiz sipariş"}</p>
          {order.note && <p className="mt-2"><span className="font-medium">Not:</span> {order.note}</p>}
          <h2 className="mt-4 font-medium">Ödeme</h2>
          {paymentRows.length === 0 && <p className="text-muted">Ödeme kaydı yok</p>}
          {paymentRows.map((payment) => (
            <p key={payment.id} className="text-muted">
              {payment.provider}: {payment.status === "succeeded" ? "Başarılı" : payment.status === "failed" ? `Başarısız (${payment.failureReason ?? ""})` : "Bekliyor"}
            </p>
          ))}
        </div>
        <div className="stage p-5 text-[15px]">
          <h2 className="font-medium">Sipariş geçmişi</h2>
          <ol className="mt-2 space-y-2">
            {events.map((event) => (
              <li key={event.id}>
                {event.message}
                <span className="block text-[13px] text-muted">
                  {event.createdAt.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" })}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </>
  );
}
