import { and, asc, desc, eq, inArray, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { orderEvents, orderItems, orders, packages, shipments, variants, type ShipmentTrace } from "@/db/schema";
import { logAudit } from "@/lib/activity";
import { changeOrderStatus } from "@/lib/orders/service";
import { getSiteSettings } from "@/lib/settings";
import { queueSms } from "@/lib/sms";
import { queuePush } from "@/lib/push";
import {
  BasitKargoError,
  cancelBarcode,
  createOrderWithBarcode,
  deleteDraftOrder,
  getOrder,
  quotesForAddress,
  type BkOrder,
  type BkPackage,
} from "./basitkargo";

/** Basit Kargo durumlarının müşteriye ve panele gösterilen adları. */
export const SHIPMENT_STATUS: Record<string, { label: string; tone: "wait" | "move" | "done" | "warn" }> = {
  NEW: { label: "Gönderi hazırlanıyor", tone: "wait" },
  READY_TO_SHIP: { label: "Kargo firmasına teslim edilecek", tone: "wait" },
  SHIPPED: { label: "Kargoda", tone: "move" },
  OUT_FOR_DELIVERY: { label: "Dağıtıma çıktı", tone: "move" },
  DELIVERED: { label: "Teslim edildi", tone: "done" },
  NEEDS_SUPPORT: { label: "Kargoda sorun var", tone: "warn" },
  DELAYED: { label: "Gecikmede", tone: "warn" },
  RETURNING: { label: "Geri dönüyor", tone: "warn" },
  RETURNED: { label: "Geri döndü", tone: "warn" },
  LOST: { label: "Kayıp", tone: "warn" },
};

const FINAL = ["DELIVERED", "RETURNED", "LOST"];
const MOVING = ["SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "DELAYED", "NEEDS_SUPPORT"];

// Kargo firmalarının kendi takip sayfaları. Ayarlar > Kargo firmalarında aynı adla takip bağlantısı
// yazılırsa o kullanılır; buradakiler varsayılandır.
const TRACKING_URLS: Record<string, string> = {
  ARAS: "https://kargotakip.araskargo.com.tr/mainpage.aspx?code={kod}",
  YURTICI: "https://www.yurticikargo.com/tr/online-servisler/gonderi-sorgula?code={kod}",
  PTT: "https://gonderitakip.ptt.gov.tr/Track/Verify?q={kod}",
  SURAT: "https://www.suratkargo.com.tr/KargoTakip/?kargotakipno={kod}",
  HEPSIJET: "https://www.hepsijet.com/gonderi-takibi/{kod}",
};

export type Shipment = typeof shipments.$inferSelect;

/** Müşteriye gösterilecek kargo firması takip bağlantısı (varsa). */
export async function carrierTrackingUrl(shipment: Pick<Shipment, "handlerCode" | "handlerName" | "trackingCode">) {
  if (!shipment.trackingCode) return null;
  const site = await getSiteSettings();
  const custom = site.carriers.find((c) => c.name && shipment.handlerName && c.name.toLocaleLowerCase("tr") === shipment.handlerName.toLocaleLowerCase("tr"))?.trackingUrl;
  const template = custom && /^https:\/\//.test(custom) ? custom : shipment.handlerCode ? TRACKING_URLS[shipment.handlerCode.replace(/^SELF_/, "")] : undefined;
  return template ? template.replace("{kod}", encodeURIComponent(shipment.trackingCode)) : null;
}

/** Siparişin koli listesi: her ürünün kolileri adet kadar. Kolisi tanımlı olmayan ürün varsa adını döndürür. */
export async function orderPackages(orderId: number) {
  const rows = await db
    .select({ itemId: orderItems.id, name: orderItems.productName, quantity: orderItems.quantity, productId: variants.productId })
    .from(orderItems)
    .leftJoin(variants, eq(variants.id, orderItems.variantId))
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(orderItems.id));
  const productIds = [...new Set(rows.map((row) => row.productId).filter((id): id is number => id !== null))];
  const boxes = productIds.length ? await db.select().from(packages).where(inArray(packages.productId, productIds)) : [];
  const result: BkPackage[] = [];
  const missing: string[] = [];
  const missingProducts = new Map<number, string>();
  for (const row of rows) {
    const mine = boxes.filter((box) => box.productId === row.productId);
    if (!mine.length) {
      missing.push(row.name);
      if (row.productId !== null) missingProducts.set(row.productId, row.name);
      continue;
    }
    for (let i = 0; i < row.quantity; i += 1) {
      for (const box of mine) result.push({ width: box.widthCm, depth: box.depthCm, height: box.heightCm, weight: Math.max(Math.round(box.weightGrams / 100) / 10, 0.1) });
    }
  }
  return { packages: result, missing, missingProducts: [...missingProducts].map(([productId, name]) => ({ productId, name })) };
}

/** Sipariş için kargo firmalarının fiyatları (alıcı adresine göre, şehir içi dahil), ucuzdan pahalıya. */
export async function quoteForOrder(orderId: number) {
  const { packages: boxes, missing, missingProducts } = await orderPackages(orderId);
  if (missing.length) return { error: "Koli ölçüsü girilmemiş ürün var. Aşağıya koli ölçülerini yaz; ürüne kaydedilir, bir daha sorulmaz.", quotes: [], missingProducts };
  if (!boxes.length) return { error: "Siparişte gönderilecek ürün yok.", quotes: [], missingProducts };
  const [order] = await db.select({ city: orders.city, district: orders.district }).from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return { error: "Sipariş bulunamadı.", quotes: [], missingProducts };
  try {
    const result = await quotesForAddress({
      packages: boxes,
      recipient: { city: order.city, town: order.district },
      addressId: process.env.BASITKARGO_ADDRESS_ID || undefined,
    });
    const quotes = (result.quotes ?? [])
      .map((quote) => ({
        handlerCode: quote.handlerCode,
        name: quote.handler ?? quote.handlerCode,
        logo: quote.logo ?? null,
        priceKurus: Math.round(Number(quote.price?.total ?? quote.price?.shipmentFee ?? 0) * 100),
        days: quote.estimatedDeliveryDays ? Math.max(Math.round(quote.estimatedDeliveryDays), 1) : null,
        disabled: quote.available === false,
      }))
      .filter((quote) => quote.handlerCode)
      .sort((a, b) => Number(a.disabled) - Number(b.disabled) || a.priceKurus - b.priceKurus);
    return {
      error: null,
      quotes,
      packageCount: boxes.length,
      desi: result.basis?.totalDesiKg ?? null,
      inCity: result.basis?.pricingBasis === "IN_CITY",
      missingProducts,
    };
  } catch (error) {
    return { error: error instanceof BasitKargoError ? error.message : "Fiyatlar alınamadı.", quotes: [], missingProducts };
  }
}

export async function activeShipment(orderId: number) {
  const [row] = await db
    .select()
    .from(shipments)
    .where(and(eq(shipments.orderId, orderId), isNull(shipments.cancelledAt)))
    .orderBy(desc(shipments.id))
    .limit(1);
  return row ?? null;
}

const digits10 = (phone: string) => phone.replace(/\D/g, "").slice(-10);

function tracesOf(order: BkOrder): ShipmentTrace[] {
  return (order.traces ?? [])
    .filter((trace) => trace.status || trace.time)
    .map((trace) => ({ status: trace.status ?? "", time: trace.time ?? "", location: trace.location ?? null }));
}

function shipmentFields(order: BkOrder) {
  const fee = order.priceInfo?.totalCost ?? order.priceInfo?.shipmentFee ?? order.priceInfo?.price;
  return {
    barcode: order.barcode ?? null,
    status: order.status || "NEW",
    handlerCode: order.shipmentInfo?.handler?.code ?? null,
    handlerName: order.shipmentInfo?.handler?.name ?? null,
    trackingCode: order.shipmentInfo?.handlerShipmentCode ?? null,
    lastState: order.shipmentInfo?.lastState ?? null,
    ...(fee !== undefined ? { priceKurus: Math.round(Number(fee) * 100) } : {}),
    ...(order.content?.totalDesiKg !== undefined ? { desi: Math.round(Number(order.content.totalDesiKg)) } : {}),
  };
}

/**
 * Basit Kargo'da gönderi ve barkod oluşturur. Sipariş "Ödendi" ise "Hazırlanıyor"a geçer.
 * Aynı sipariş için açık gönderi varsa ikincisi açılmaz; ağ kopsa da tekrar denemede ikinci barkod oluşmaz.
 */
export async function createShipment(orderId: number, handlerCode: string, actor: string): Promise<string | null> {
  if (!/^[A-Z0-9_]{2,40}$/.test(handlerCode)) return "Geçersiz kargo firması.";
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return "Sipariş bulunamadı.";
  if (!["paid", "preparing"].includes(order.status)) return "Yalnızca ödemesi alınmış ve kargoya verilmemiş siparişe barkod açılır.";
  if (await activeShipment(orderId)) return "Bu siparişin açık bir gönderisi var. Önce onu iptal et.";
  const { packages: boxes, missing } = await orderPackages(orderId);
  if (missing.length) return `Koli ölçüsü girilmemiş ürün var: ${missing.join(", ")}.`;
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(asc(orderItems.id));
  const [{ attempts }] = await db.select({ attempts: sql<number>`count(*)::int` }).from(shipments).where(eq(shipments.orderId, orderId));

  let created: BkOrder;
  try {
    created = await createOrderWithBarcode(
      {
        handlerCode,
        content: {
          name: `Remaks ${order.number}`,
          code: order.number,
          items: items.map((item) => ({ name: `${item.productName}${item.colorName ? ` - ${item.colorName}` : ""}`.slice(0, 200), code: item.sku, quantity: String(item.quantity) })),
          packages: boxes,
        },
        client: {
          name: order.fullName.slice(0, 120),
          phone: digits10(order.phone),
          email: order.email,
          city: order.city,
          town: order.district,
          address: order.addressLine.slice(0, 200),
        },
        ...(process.env.BASITKARGO_ADDRESS_ID ? { addressId: process.env.BASITKARGO_ADDRESS_ID } : {}),
      },
      `remaks-${order.id}-${attempts + 1}`,
    );
  } catch (error) {
    return error instanceof BasitKargoError ? error.message : "Basit Kargo'ya ulaşılamadı. Tekrar dene.";
  }

  await db.transaction(async (tx) => {
    await tx
      .insert(shipments)
      .values({ orderId, providerOrderId: created.id, createdBy: actor, traces: tracesOf(created), syncedAt: new Date(), ...shipmentFields(created) })
      .onConflictDoNothing({ target: [shipments.provider, shipments.providerOrderId] });
    await tx.insert(orderEvents).values({ orderId, message: `Kargo barkodu oluşturuldu: ${created.shipmentInfo?.handler?.name ?? handlerCode}${created.barcode ? ` (${created.barcode})` : ""}` });
    await logAudit(tx, actor, "shipment", orderId, `Barkod: ${handlerCode}`);
  });
  if (order.status === "paid") await changeOrderStatus(orderId, "preparing", {});
  return null;
}

/** Gönderiyi Basit Kargo'dan okuyup günceller; kargo hareketine göre siparişi ilerletir. */
export async function syncShipment(shipment: Shipment): Promise<string | null> {
  let remote: BkOrder;
  try {
    remote = await getOrder(shipment.providerOrderId);
  } catch (error) {
    await db.update(shipments).set({ syncedAt: new Date() }).where(eq(shipments.id, shipment.id));
    return error instanceof BasitKargoError ? error.message : "Basit Kargo'ya ulaşılamadı.";
  }
  const fields = shipmentFields(remote);
  const traces = tracesOf(remote);
  await db
    .update(shipments)
    .set({ ...fields, traces: traces.length ? traces : shipment.traces, syncedAt: new Date(), updatedAt: new Date() })
    .where(eq(shipments.id, shipment.id));
  if (fields.status !== shipment.status && fields.status === "OUT_FOR_DELIVERY") {
    // Dağıtıma çıktı: müşteri evde olsun diye SMS (ayarlardan açıksa).
    const site = await getSiteSettings();
    const [order] = await db.select({ phone: orders.phone, number: orders.number }).from(orders).where(eq(orders.id, shipment.orderId));
    const [owner] = await db.select({ customerId: orders.customerId, accessToken: orders.accessToken }).from(orders).where(eq(orders.id, shipment.orderId));
    if (order && owner?.customerId) {
      await queuePush(db, owner.customerId, `push-out:${shipment.id}`, "Siparişin bugün dağıtımda", `${order.number} gün içinde kapında. Evde olmaya çalış.`, `/siparis/${order.number}?k=${owner.accessToken}`);
    }
    if (order && site.sms.enabled && site.sms.outForDelivery) {
      await queueSms(db, `sms-out:${shipment.id}`, order.phone, `Remaks: ${order.number} numaralı siparişin bugün dağıtımda. ${fields.handlerName ?? "Kargo"} görevlisi gün içinde teslim edecek.`);
    }
  }
  if (fields.status !== shipment.status) {
    await db.insert(orderEvents).values({ orderId: shipment.orderId, message: `Kargo: ${SHIPMENT_STATUS[fields.status]?.label ?? fields.status}${fields.lastState ? ` (${fields.lastState})` : ""}` });
  }
  await advanceOrder(shipment.orderId, fields.status, { ...shipment, ...fields });
  return null;
}

/** Kargo hareketi siparişi kendiliğinden ilerletir: kargoya çıkınca "Kargoda", teslimde "Teslim edildi". */
async function advanceOrder(orderId: number, status: string, shipment: Pick<Shipment, "handlerCode" | "handlerName" | "trackingCode" | "barcode">) {
  const [order] = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return;
  if (MOVING.includes(status) && (order.status === "paid" || order.status === "preparing")) {
    if (order.status === "paid") await changeOrderStatus(orderId, "preparing", {});
    await changeOrderStatus(orderId, "shipped", {
      carrier: shipment.handlerName ?? shipment.handlerCode ?? "Kargo",
      trackingNumber: shipment.trackingCode ?? shipment.barcode ?? "-",
      trackingUrl: (await carrierTrackingUrl(shipment)) ?? undefined,
    });
  }
  if (status === "DELIVERED") {
    const [after] = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, orderId)).limit(1);
    if (after?.status === "shipped") await changeOrderStatus(orderId, "delivered", {});
  }
}

/** Webhook: gövdeye güvenilmez, yalnızca kimlik alınır ve gönderi API'den okunur. */
export async function syncByProviderId(providerOrderId: string) {
  const [row] = await db.select().from(shipments).where(and(eq(shipments.provider, "basitkargo"), eq(shipments.providerOrderId, providerOrderId))).limit(1);
  if (!row) return "Gönderi bulunamadı.";
  return syncShipment(row);
}

/** Zamanlanmış görev: webhook kaçsa da açık gönderiler en geç yarım saatte bir güncellenir. */
export async function syncOpenShipments(limit = 50) {
  const stale = new Date(Date.now() - 30 * 60 * 1000);
  const rows = await db
    .select()
    .from(shipments)
    .where(and(isNull(shipments.cancelledAt), notInArray(shipments.status, FINAL), or(isNull(shipments.syncedAt), lt(shipments.syncedAt, stale))))
    .orderBy(asc(shipments.syncedAt))
    .limit(limit);
  let failed = 0;
  for (const row of rows) if (await syncShipment(row)) failed += 1;
  return `${rows.length} gönderi${failed ? `, ${failed} hata` : ""}`;
}

/** Şubeye teslim edilmemiş barkodu iptal eder (ücret Basit Kargo bakiyesine döner). */
export async function cancelShipment(shipmentId: number, actor: string): Promise<string | null> {
  const [row] = await db.select().from(shipments).where(eq(shipments.id, shipmentId)).limit(1);
  if (!row || row.cancelledAt) return "Gönderi bulunamadı.";
  if (!["NEW", "READY_TO_SHIP"].includes(row.status)) return "Kargo firması gönderiyi teslim almış; barkod artık iptal edilemez.";
  try {
    if (row.barcode) await cancelBarcode(row.barcode);
    await deleteDraftOrder(row.providerOrderId).catch(() => undefined);
  } catch (error) {
    return error instanceof BasitKargoError ? error.message : "Basit Kargo'ya ulaşılamadı.";
  }
  await db.transaction(async (tx) => {
    await tx.update(shipments).set({ cancelledAt: new Date(), updatedAt: new Date() }).where(eq(shipments.id, row.id));
    await tx.insert(orderEvents).values({ orderId: row.orderId, message: `Kargo barkodu iptal edildi${row.barcode ? ` (${row.barcode})` : ""}` });
    await logAudit(tx, actor, "shipment", row.orderId, "Barkod iptal");
  });
  return null;
}
