import { asc, desc, eq, inArray } from "drizzle-orm";
import { ReorderButton } from "@/components/reorder-button";
import { ArrowRight, Check, ChevronRight, PackageOpen, Truck } from "lucide-react";
import Link from "next/link";
import { CouponTicket } from "@/components/coupon-ticket";
import { ProductVisual } from "@/components/product-visual";
import { db } from "@/db";
import { orderItems, orders } from "@/db/schema";
import { requireCustomer } from "@/lib/customer-auth";
import { formatTry } from "@/lib/money";
import { personalCampaigns } from "@/lib/notices";
import { activeShipment, carrierTrackingUrl, SHIPMENT_STATUS } from "@/lib/shipping/service";

type Tab = "devam" | "tamam" | "diger" | "tum";

// Müşterinin anlayacağı adlar: "Süresi doldu" yerine ne olduğunu söyler.
const LABEL: Record<string, string> = {
  pending_payment: "Ödeme bekleniyor",
  payment_failed: "Ödeme alınamadı",
  expired: "Ödeme tamamlanmadı",
  paid: "Sipariş alındı",
  preparing: "Hazırlanıyor",
  shipped: "Kargoda",
  delivered: "Teslim edildi",
  cancelled: "İptal edildi",
};
const TONE: Record<string, string> = {
  paid: "bg-[#eef2ff] text-[#4338ca]",
  preparing: "bg-accent-tint text-accent",
  shipped: "bg-[#eef2ff] text-[#4338ca]",
  delivered: "bg-green-50 text-stock",
  pending_payment: "bg-accent-tint text-accent",
};
const STEPS = ["Sipariş alındı", "Hazırlanıyor", "Kargoda", "Teslim edildi"];
// Telefonda dar: aynı adımların kısa adları.
const STEPS_SHORT = ["Alındı", "Hazırlık", "Kargoda", "Teslim"];
const STEP_OF: Record<string, number> = { paid: 0, preparing: 1, shipped: 2, delivered: 3 };
const GROUP: Record<string, Tab> = { paid: "devam", preparing: "devam", shipped: "devam", pending_payment: "devam", delivered: "tamam" };

const dateOf = (date: Date) => date.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" });

/** Siparişlerim: önce sana özel kampanyalar, sonra devam eden siparişler adımlarıyla, altında geçmiş. */
export default async function MyOrdersPage({ searchParams }: { searchParams: Promise<{ durum?: string }> }) {
  const customer = await requireCustomer("/hesabim");
  const { durum } = await searchParams;
  const [myOrders, campaigns] = await Promise.all([
    db.select().from(orders).where(eq(orders.customerId, customer.id)).orderBy(desc(orders.createdAt)).limit(60),
    personalCampaigns(customer.id),
  ]);
  const items = myOrders.length
    ? await db
        .select({ orderId: orderItems.orderId, variantId: orderItems.variantId, name: orderItems.productName, imagePath: orderItems.imagePath, artKind: orderItems.artKind, colorHex: orderItems.colorHex, quantity: orderItems.quantity })
        .from(orderItems)
        .where(inArray(orderItems.orderId, myOrders.map((order) => order.id)))
        .orderBy(asc(orderItems.id))
    : [];

  const counts = { devam: 0, tamam: 0, diger: 0, tum: myOrders.length };
  for (const order of myOrders) counts[GROUP[order.status] ?? "diger"] += 1;
  const tab: Tab = (["devam", "tamam", "diger", "tum"] as const).find((key) => key === durum) ?? (counts.devam ? "devam" : "tum");
  const shown = myOrders.filter((order) => tab === "tum" || (GROUP[order.status] ?? "diger") === tab);

  // Kargodaki siparişlerin takip bilgisi.
  const tracking = new Map<number, { label: string; code: string | null; url: string | null; carrier: string | null }>();
  for (const order of shown.filter((o) => o.status === "shipped" || o.status === "preparing")) {
    const shipment = await activeShipment(order.id);
    if (shipment) {
      tracking.set(order.id, { label: SHIPMENT_STATUS[shipment.status]?.label ?? shipment.status, code: shipment.trackingCode, url: await carrierTrackingUrl(shipment), carrier: shipment.handlerName });
    } else if (order.trackingNumber) {
      tracking.set(order.id, { label: "Kargoda", code: order.trackingNumber, url: null, carrier: order.carrier });
    }
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "devam", label: "Devam eden" },
    { key: "tamam", label: "Teslim edilen" },
    { key: "diger", label: "İptal ve ödenmeyen" },
    { key: "tum", label: "Tümü" },
  ];

  return (
    <div className="space-y-8">
      {campaigns.length > 0 && (
        <section id="sana-ozel" aria-labelledby="sana-ozel-baslik" className="scroll-mt-32">
          <div className="flex items-end justify-between gap-3">
            <h2 id="sana-ozel-baslik" className="font-display text-2xl font-semibold">Sana özel</h2>
            <Link href="/kampanyalar" className="text-sm font-medium text-accent hover:underline">Tüm kampanyalar</Link>
          </div>
          <ul className="mt-3 grid gap-3 xl:grid-cols-2">
            {campaigns.map((campaign) => (
              <CouponTicket key={campaign.key} name={campaign.name} description={campaign.description} code={campaign.code} endsAt={campaign.endsAt} />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="siparislerim">
        <h1 id="siparislerim" className="font-display text-2xl font-semibold">Siparişlerim</h1>

        {myOrders.length === 0 ? (
          <div className="mt-3 rounded-[24px] border border-dashed border-line bg-white p-10 text-center">
            <PackageOpen aria-hidden className="mx-auto size-10 text-muted" />
            <p className="mt-3 font-display text-xl font-semibold">Henüz siparişin yok</p>
            <p className="mt-1 text-[15px] text-muted">Beğendiğin ürünü sepete ekle; siparişin ve kargo takibi burada görünür.</p>
            <Link href="/" className="btn btn-primary mt-5 min-h-11">Ürünlere göz at <ArrowRight aria-hidden className="size-4" /></Link>
          </div>
        ) : (
          <>
            <nav aria-label="Sipariş durumu" className="mt-3 -mx-4 overflow-x-auto px-4 [scrollbar-width:none]">
              <ul className="flex gap-1.5">
                {tabs.map((item) => (
                  <li key={item.key} className="shrink-0">
                    <Link
                      href={item.key === "tum" ? "/hesabim?durum=tum" : `/hesabim?durum=${item.key}`}
                      aria-current={tab === item.key ? "page" : undefined}
                      className={`flex min-h-10 items-center gap-1.5 rounded-full px-4 text-sm font-medium whitespace-nowrap ${tab === item.key ? "bg-ink text-white" : "border border-line bg-white hover:border-ink"}`}
                    >
                      {item.label} <span className="price opacity-70">{counts[item.key]}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>

            {shown.length === 0 ? (
              <p className="mt-3 rounded-2xl bg-white p-6 text-center text-[15px] text-muted ring-1 ring-line">Bu sekmede sipariş yok.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {shown.map((order) => {
                  const mine = items.filter((item) => item.orderId === order.id);
                  const count = mine.reduce((sum, item) => sum + item.quantity, 0);
                  const step = STEP_OF[order.status];
                  const track = tracking.get(order.id);
                  const muted = GROUP[order.status] === undefined;
                  return (
                    <li key={order.id} className={`overflow-hidden rounded-[24px] bg-white ring-1 ring-line ${muted ? "opacity-80" : ""}`}>
                      <Link href={`/siparis/${order.number}`} className="group block p-4 hover:bg-paper/40 md:p-5">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                          {/* Ürün görselleri */}
                          <span className="flex shrink-0 -space-x-3">
                            {mine.slice(0, 3).map((item, index) => (
                              <span key={index} className="block size-14 overflow-hidden rounded-xl bg-paper ring-2 ring-white md:size-16">
                                <ProductVisual images={item.imagePath ? [{ path: item.imagePath, colorName: null }] : []} colorName={null} kind={item.artKind} colorHex={item.colorHex} thumbnail className="block size-full" />
                              </span>
                            ))}
                            {mine.length > 3 && <span className="price flex size-14 items-center justify-center rounded-xl bg-paper text-sm font-semibold ring-2 ring-white md:size-16">+{mine.length - 3}</span>}
                          </span>
                          <span className="min-w-0 flex-1 basis-48">
                            <span className="block truncate font-medium">{mine[0]?.name ?? "Sipariş"}{mine.length > 1 ? ` ve ${mine.length - 1} ürün daha` : ""}</span>
                            <span className="price block text-[13px] text-muted">{order.number} · {dateOf(order.createdAt)} · {count} adet</span>
                          </span>
                          <span className="flex items-center gap-3">
                            <span className={`rounded-full px-3 py-1 text-[13px] font-semibold whitespace-nowrap ${TONE[order.status] ?? "bg-paper text-muted"}`}>{LABEL[order.status] ?? order.status}</span>
                            <span className="price font-display text-lg font-semibold whitespace-nowrap">{formatTry(order.totalKurus)}</span>
                            <ChevronRight aria-hidden className="size-5 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
                          </span>
                        </div>

                        {/* Adımlar: gerçekten sıralı bir süreç */}
                        {step !== undefined && (
                          <ol aria-label="Sipariş adımları" className="mt-4 grid grid-cols-4 gap-1.5">
                            {STEPS.map((label, index) => {
                              const done = index <= step;
                              return (
                                <li key={label} aria-current={index === step ? "step" : undefined}>
                                  <span className={`block h-1.5 rounded-full ${done ? (step === 3 ? "bg-stock" : "bg-accent") : "bg-line"}`} />
                                  <span className={`mt-1.5 flex items-center gap-1 text-[12px] ${done ? "font-semibold text-ink" : "text-muted"}`}>
                                    {done && index < step && <Check aria-hidden className="size-3.5 shrink-0 text-stock" />}
                                    <span className="truncate sm:hidden">{STEPS_SHORT[index]}</span>
                                    <span className="hidden truncate sm:inline">{label}</span>
                                  </span>
                                </li>
                              );
                            })}
                          </ol>
                        )}
                      </Link>

                      {order.status === "delivered" && (
                        <div className="flex items-center justify-end border-t border-line px-4 text-sm md:px-5">
                          <ReorderButton compact items={mine.flatMap((item) => (item.variantId ? [{ variantId: item.variantId, quantity: item.quantity }] : []))} />
                        </div>
                      )}

                      {track && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line bg-paper/50 px-4 py-3 text-sm md:px-5">
                          <Truck aria-hidden className="size-4 shrink-0 text-accent" />
                          <span className="min-w-0 flex-1">
                            <span className="font-medium">{track.label}</span>
                            {track.carrier && <span className="text-muted"> · {track.carrier}</span>}
                            {track.code && <span className="price text-muted"> · {track.code}</span>}
                          </span>
                          {track.url ? (
                            <a href={track.url} target="_blank" rel="noreferrer" className="font-semibold text-accent hover:underline">Kargoyu takip et</a>
                          ) : (
                            <Link href={`/siparis/${order.number}`} className="font-semibold text-accent hover:underline">Ayrıntı</Link>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  );
}
