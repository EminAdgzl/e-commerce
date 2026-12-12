import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { orderItems, orders, promotionRedemptions } from "@/db/schema";
import { STATUS_LABEL } from "@/lib/orders/service";
import { formatTry } from "@/lib/money";
import { getSiteSettings, trackingLink } from "@/lib/settings";
import { activeShipment, carrierTrackingUrl, SHIPMENT_STATUS } from "@/lib/shipping/service";
import { CopyButton } from "./bank-accounts";
import { ProductVisual } from "./product-visual";

const traceTime = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("tr-TR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
};

/** Kargo takibi: firma, takip numarası, durum ve kargo firmasından gelen hareketler (en yenisi üstte). */
async function ShipmentTracking({ orderId }: { orderId: number }) {
  const shipment = await activeShipment(orderId);
  if (!shipment) return null;
  const url = await carrierTrackingUrl(shipment);
  const status = SHIPMENT_STATUS[shipment.status] ?? { label: shipment.status, tone: "wait" as const };
  const tone = { wait: "bg-accent-tint text-accent", move: "bg-[#eef2ff] text-[#4338ca]", done: "bg-green-50 text-stock", warn: "bg-red-50 text-danger" }[status.tone];
  const traces = [...shipment.traces].reverse();
  return (
    <section aria-labelledby="kargo-takip" className="stage p-5 text-[15px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="kargo-takip" className="font-medium">Kargo takibi</h2>
        <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${tone}`}>{status.label}</span>
      </div>
      <p className="mt-1 text-sm text-muted">{shipment.handlerName ?? "Kargo firması"} ile gönderiliyor.</p>
      {shipment.trackingCode ? (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-paper p-3">
          <span className="min-w-0">
            <span className="block text-[12px] text-muted">Takip numarası</span>
            <span className="price block truncate font-semibold">{shipment.trackingCode}</span>
          </span>
          <CopyButton value={shipment.trackingCode} label="Takip numarasını kopyala" />
        </div>
      ) : (
        <p className="mt-3 rounded-xl bg-paper p-3 text-sm text-muted">Takip numarası, kargo firması paketi teslim alınca burada görünür.</p>
      )}
      {url && (
        <a href={url} target="_blank" rel="noreferrer" className="btn btn-ghost mt-3 w-full">{shipment.handlerName ?? "Kargo firması"} sitesinde takip et</a>
      )}
      {traces.length > 0 && (
        <ol className="mt-4 space-y-3 border-l-2 border-line pl-4">
          {traces.slice(0, 8).map((trace, index) => (
            <li key={`${trace.time}-${index}`} className="relative">
              <span aria-hidden className={`absolute top-1.5 -left-[23px] size-3 rounded-full ring-4 ring-white ${index === 0 ? "bg-accent" : "bg-line"}`} />
              <p className={index === 0 ? "font-medium" : "text-ink/80"}>{trace.status}</p>
              <p className="text-[12px] text-muted">{[trace.location, traceTime(trace.time)].filter(Boolean).join(" · ")}</p>
            </li>
          ))}
        </ol>
      )}
      {traces.length > 8 && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer font-medium text-accent">Tüm hareketler ({traces.length})</summary>
          <ol className="mt-2 space-y-2 pl-4">
            {traces.slice(8).map((trace, index) => (
              <li key={`${trace.time}-${index}`}>
                <p className="text-ink/80">{trace.status}</p>
                <p className="text-[12px] text-muted">{[trace.location, traceTime(trace.time)].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}

const STEPS = [
  { label: "Sipariş alındı", statuses: ["paid", "preparing", "shipped", "delivered"] },
  { label: "Hazırlanıyor", statuses: ["preparing", "shipped", "delivered"] },
  { label: "Kargoda", statuses: ["shipped", "delivered"] },
  { label: "Teslim edildi", statuses: ["delivered"] },
];

/** Müşterinin siparişi nerede: dört adım, gerçek bir sıradır. */
export function OrderTimeline({ status }: { status: string }) {
  if (!STEPS[0].statuses.includes(status)) return null;
  return (
    <ol aria-label="Sipariş adımları" className="stage mb-4 grid grid-cols-4 gap-2 p-4 text-center text-[13px] sm:text-sm">
      {STEPS.map((step, index) => {
        const done = step.statuses.includes(status);
        return (
          <li key={step.label} aria-current={done && !STEPS[index + 1]?.statuses.includes(status) ? "step" : undefined} className={done ? "font-medium" : "text-muted"}>
            <span className={`price mx-auto mb-1 flex size-8 items-center justify-center rounded-full ${done ? "bg-brand text-white" : "bg-paper"}`}>{index + 1}</span>
            {step.label}
          </li>
        );
      })}
    </ol>
  );
}

export function statusClass(status: string) {
  if (["paid", "preparing", "shipped", "delivered"].includes(status)) return "bg-green-50 text-stock";
  if (status === "pending_payment") return "bg-accent-tint text-made";
  return "bg-red-50 text-danger";
}

/** Sipariş içeriği: müşteri ve panel aynı görünümü kullanır. */
export async function OrderDetails({ order }: { order: typeof orders.$inferSelect }) {
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItems.id));
  const promos = await db.select().from(promotionRedemptions).where(eq(promotionRedemptions.orderId, order.id));
  const tracking = trackingLink(await getSiteSettings(), order.carrier, order.trackingNumber);
  // Basit Kargo gönderisi varsa takip ayrı kartta gösterilir; elle girilen takip satırı tekrar çıkmaz.
  const hasShipment = (await activeShipment(order.id)) !== null;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <ul className="space-y-3">
        {items.map((item) => (
          <li key={item.id} className="stage grid grid-cols-[84px_minmax(0,1fr)_auto] gap-4 p-4">
            <ProductVisual images={item.imagePath ? [{ path: item.imagePath, colorName: null }] : []} colorName={null} kind={item.artKind} colorHex={item.colorHex} thumbnail className="w-full" />
            <div>
              <p className="font-medium">{item.productName}</p>
              <p className="text-sm text-muted">
                {item.colorName}
                {item.sizeLabel && `, ${item.sizeLabel} cm`}, {item.quantity} adet
              </p>
              <p className="text-[13px] text-muted">
                {item.fromStock > 0 && `${item.fromStock} stoktan`}
                {item.fromStock > 0 && item.toProduce > 0 && ", "}
                {item.toProduce > 0 && `${item.toProduce} üretilecek`}
              </p>
            </div>
            <p className="price font-medium">{formatTry(item.unitPriceKurus * item.quantity - item.discountKurus)}</p>
          </li>
        ))}
      </ul>

      <div className="space-y-3">
        <ShipmentTracking orderId={order.id} />
        <dl className="price stage space-y-2 p-5 text-[15px]">
          <div className="flex justify-between gap-3"><dt>Ürünler</dt><dd>{formatTry(order.subtotalKurus)}</dd></div>
          {promos.map((promo) => (
            <div key={promo.id} className="flex justify-between gap-3 text-stock">
              <dt>{promo.code ? `Kupon: ${promo.code}` : promo.promotionName}</dt>
              <dd>-{formatTry(promo.discountKurus)}</dd>
            </div>
          ))}
          {order.pointsUsedKurus > 0 && (
            <div className="flex justify-between gap-3 text-stock">
              <dt>RemiPara</dt>
              <dd>-{formatTry(order.pointsUsedKurus)}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt>Kargo</dt>
            <dd>{order.shippingKurus === 0 ? "Ücretsiz" : formatTry(order.shippingKurus)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 border-t border-line pt-3">
            <dt className="font-medium">Toplam</dt>
            <dd className="font-display text-2xl font-semibold">{formatTry(order.totalKurus)}</dd>
          </div>
        </dl>
        <div className="stage p-5 text-[15px]">
          <h2 className="font-medium">Teslimat adresi</h2>
          <p className="mt-1">{order.fullName}</p>
          <p className="text-muted">{order.addressLine}</p>
          <p className="text-muted">{order.district} / {order.city}</p>
          <p className="text-muted">{order.phone}</p>
          {order.trackingNumber && !hasShipment && (
            <p className="mt-3 font-medium">
              {order.carrier}: {order.trackingNumber}
              {tracking && (
                <a href={tracking} target="_blank" rel="noreferrer" className="btn btn-ghost mt-2 w-full">Kargomu takip et</a>
              )}
            </p>
          )}
        </div>
        <div className="stage p-5 text-[15px]">
          <h2 className="font-medium">Fatura bilgileri</h2>
          <p className="mt-1">{order.billingName || order.fullName}</p>
          {order.billingType === "corporate" && (
            <p className="text-muted">{order.billingTaxOffice}, {order.billingTaxNumber}</p>
          )}
          {order.invoiceNumber && <p className="price mt-2 font-medium">Fatura no: {order.invoiceNumber}</p>}
        </div>
      </div>
    </div>
  );
}

export { STATUS_LABEL };
