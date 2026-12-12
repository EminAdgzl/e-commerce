import { and, asc, eq, inArray, lt, ne, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { applyGiftCardPayment, giftCardByToken, isGiftCardReference } from "@/lib/gift-cards";
import { markRegistryPurchases, registryIdForOrder } from "@/lib/registry";
import { db } from "@/db";
import {
  coupons,
  customers,
  influencers,
  orderEvents,
  orderItems,
  orders,
  payments,
  pointsLedger,
  promotionRedemptions,
  promotions,
  returnRequests,
  savedCarts,
  stockMovements,
  variants,
} from "@/db/schema";
import { buildQuote, type CartInput, type Quote } from "@/lib/checkout/quote";
import { addBusinessDays } from "@/lib/availability";
import { flushEmailOutbox, queueEmail } from "@/lib/mail";
import { notifyAdmins } from "@/lib/activity";
import { getSiteSettings } from "@/lib/settings";
import { formatTry } from "@/lib/money";
import { activeProvider, getProvider, siteUrl, type PaymentCallback, type PaymentRequest } from "@/lib/payments";
import { normalizeCode } from "@/lib/text";
import { consumeGiftLots, expireGifts, restoreGiftLots } from "@/lib/gift-lots";
import { rewardReferral } from "@/lib/rewards";
import { flushSmsOutbox, queueSms } from "@/lib/sms";
import { flushPush, queuePush } from "@/lib/push";
import { grantPoints, KURUS_PER_POINT, orderEarnKurus } from "@/lib/points";

export const LEGAL_VERSION = "taslak-2026-11";
const PAYMENT_WINDOW_MS = 30 * 60 * 1000;
export const BANK_PROVIDER = "havale";
const REVIEW_HOLD_MS = 7 * 24 * 60 * 60 * 1000;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type CheckoutDetails = {
  email: string;
  fullName: string;
  phone: string;
  city: string;
  district: string;
  addressLine: string;
  note: string;
  billingType?: "individual" | "corporate";
  billingName?: string;
  billingTaxOffice?: string;
  billingTaxNumber?: string;
};

export type PlaceOrderInput = {
  checkoutKey: string;
  cart: CartInput;
  couponCode: string | null;
  expectedTotalKurus: number;
  customerId: number | null;
  details: CheckoutDetails;
  clientIp?: string | null;
  paymentMethod?: "card" | "bank_transfer";
  usePoints?: boolean;
  // Ev listesinden alışveriş: listenin paylaşılan anahtarı.
  registryToken?: string | null;
};

export type PlaceOrderResult =
  | { ok: true; redirectUrl: string }
  | { ok: false; error: string; quoteChanged?: boolean };

class CheckoutError extends Error {
  constructor(message: string, readonly quoteChanged = false) {
    super(message);
  }
}

function orderNumber() {
  const now = new Date();
  const date = now.toISOString().slice(2, 10).replace(/-/g, "");
  return `RMK-${date}-${randomBytes(3).toString("hex").toUpperCase()}`;
}

/** Stok ve kuponu bir kez geri verir. İkinci çağrı hiçbir şey yapmaz. */
async function releaseOrder(tx: Tx, orderId: number, reason: string) {
  const claimed = await tx
    .update(orders)
    .set({ releasedAt: new Date() })
    .where(and(eq(orders.id, orderId), sql`${orders.releasedAt} is null`))
    .returning({ id: orders.id });
  if (claimed.length === 0) return;

  const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  for (const item of items) {
    if (item.fromStock > 0 && item.variantId !== null) {
      await tx
        .update(variants)
        .set({ stock: sql`${variants.stock} + ${item.fromStock}` })
        .where(eq(variants.id, item.variantId));
      await tx.insert(stockMovements).values({ variantId: item.variantId, delta: item.fromStock, reason });
    }
  }

  const redemptions = await tx.select().from(promotionRedemptions).where(eq(promotionRedemptions.orderId, orderId));
  for (const redemption of redemptions) {
    if (redemption.couponId !== null) {
      await tx
        .update(coupons)
        .set({ usedCount: sql`greatest(${coupons.usedCount} - 1, 0)` })
        .where(eq(coupons.id, redemption.couponId));
    }
  }
  await tx.delete(promotionRedemptions).where(eq(promotionRedemptions.orderId, orderId));

  // Harcanan puan bir kez geri yüklenir.
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId));
  if (order.pointsUsedKurus > 0 && order.customerId) {
    const inserted = await tx
      .insert(pointsLedger)
      .values({ customerId: order.customerId, orderId, deltaKurus: order.pointsUsedKurus, reason: `Sipariş ${order.number} geri alındı`, dedupeKey: `restore:${orderId}` })
      .onConflictDoNothing({ target: pointsLedger.dedupeKey })
      .returning({ id: pointsLedger.id });
    if (inserted.length) {
      await tx.update(customers).set({ pointsKurus: sql`${customers.pointsKurus} + ${order.pointsUsedKurus}` }).where(eq(customers.id, order.customerId));
      // Hediyeden harcanan kısım hediyeye döner; süresi dolduysa silinir.
      await restoreGiftLots(tx, order.customerId, orderId, order.number);
    }
  }
}

/**
 * Süresi dolup serbest bırakılan sipariş sonradan ödenirse, releaseOrder'ın geri verdiği puan ve
 * kupon hakkı yeniden kullanılmış sayılır. Aksi halde müşteri indirimi alıp puanını/kuponunu da geri almış olur.
 */
async function reapplyReleasedBenefits(tx: Tx, order: typeof orders.$inferSelect) {
  const notes: string[] = [];
  if (order.pointsUsedKurus > 0 && order.customerId) {
    const [customer] = await tx.select({ points: customers.pointsKurus }).from(customers).where(eq(customers.id, order.customerId)).for("update");
    const take = Math.min(customer?.points ?? 0, order.pointsUsedKurus);
    if (take > 0) {
      const inserted = await tx
        .insert(pointsLedger)
        .values({ customerId: order.customerId, orderId: order.id, deltaKurus: -take, reason: `Sipariş ${order.number} geç ödendi`, dedupeKey: `respend:${order.id}` })
        .onConflictDoNothing({ target: pointsLedger.dedupeKey })
        .returning({ id: pointsLedger.id });
      if (inserted.length) {
        await tx.update(customers).set({ pointsKurus: sql`${customers.pointsKurus} - ${take}` }).where(eq(customers.id, order.customerId));
        await consumeGiftLots(tx, order.customerId, order.id, take);
      }
    }
    if (take < order.pointsUsedKurus) notes.push(`${Math.ceil((order.pointsUsedKurus - take) / KURUS_PER_POINT)} puan bakiyede olmadığı için geri alınamadı`);
  }
  if (order.couponCode) {
    const [existing] = await tx.select({ id: promotionRedemptions.id }).from(promotionRedemptions).where(eq(promotionRedemptions.orderId, order.id)).limit(1);
    const [coupon] = existing
      ? []
      : await tx
          .select({ id: coupons.id, promotionId: coupons.promotionId, influencerId: coupons.influencerId, usageLimit: coupons.usageLimit, usedCount: coupons.usedCount, name: promotions.name })
          .from(coupons)
          .innerJoin(promotions, eq(promotions.id, coupons.promotionId))
          .where(eq(coupons.code, normalizeCode(order.couponCode)))
          .for("update");
    if (coupon) {
      if (coupon.usageLimit === null || coupon.usedCount < coupon.usageLimit) {
        await tx.update(coupons).set({ usedCount: sql`${coupons.usedCount} + 1` }).where(eq(coupons.id, coupon.id));
      } else {
        notes.push(`${order.couponCode} kuponunun kullanım hakkı bu arada dolmuş`);
      }
      const [partner] = coupon.influencerId
        ? await tx.select({ id: influencers.id, bps: influencers.commissionBps }).from(influencers).where(and(eq(influencers.id, coupon.influencerId), eq(influencers.isActive, true)))
        : [];
      await tx.insert(promotionRedemptions).values({
        orderId: order.id,
        promotionId: coupon.promotionId,
        couponId: coupon.id,
        customerId: order.customerId,
        email: order.email,
        promotionName: coupon.name,
        code: order.couponCode,
        discountKurus: Math.max(order.discountKurus - order.pointsUsedKurus, 0),
        influencerId: partner?.id ?? null,
        commissionBps: partner?.bps ?? null,
      });
    }
  }
  if (notes.length) await tx.insert(orderEvents).values({ orderId: order.id, message: `İNCELEME: ${notes.join("; ")}` });
}

/** Son kargoya verme tarihi: en geç hazır olacak kaleme göre, ödeme anından başlar. */
async function shipByOf(tx: Tx, orderId: number) {
  const items = await tx.select({ shipDays: orderItems.shipDays }).from(orderItems).where(eq(orderItems.orderId, orderId));
  return addBusinessDays(new Date(), Math.max(0, ...items.map((item) => item.shipDays)));
}

function summaryText(order: { number: string; totalKurus: number }, intro: string) {
  return `${intro}\n\nSipariş no: ${order.number}\nToplam: ${formatTry(order.totalKurus)}`;
}

/** Sağlayıcıya gönderilecek bilgiler: tutarlar siparişin kaydedilmiş halinden gelir. */
async function buildPaymentRequest(orderId: number, reference: string, ip: string | null, providerName: string): Promise<PaymentRequest> {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  const rows = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(asc(orderItems.id));
  const items = rows
    .map((item) => ({
      id: item.sku,
      name: item.productName,
      category: "Mobilya",
      priceKurus: item.unitPriceKurus * item.quantity - item.discountKurus,
    }))
    // Sağlayıcılar sıfır tutarlı kalem kabul etmez (tamamı indirimli ürün).
    .filter((item) => item.priceKurus > 0);
  if (order.shippingKurus > 0) {
    items.push({ id: "KARGO", name: "Kargo", category: "Kargo", priceKurus: order.shippingKurus });
  }
  const sum = items.reduce((total, item) => total + item.priceKurus, 0);
  if (sum !== order.totalKurus) throw new Error(`Kalem toplamı siparişle uyuşmuyor: ${order.number}`);

  return {
    reference,
    amountKurus: order.totalKurus,
    orderNumber: order.number,
    callbackUrl: `${siteUrl()}/api/odeme/bildirim/${providerName}`,
    buyer: {
      id: order.customerId ? `M${order.customerId}` : `S${order.id}`,
      fullName: order.fullName,
      email: order.email,
      phone: order.phone,
      ip,
    },
    address: { fullName: order.fullName, line: order.addressLine, district: order.district, city: order.city },
    items,
  };
}

/** Ödenmeyen siparişlerin süresi dolunca stok ve kupon geri verilir. */
export async function expireStaleOrders() {
  const stale = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.status, "pending_payment"), lt(orders.expiresAt, new Date())))
    .orderBy(asc(orders.id))
    .limit(50);
  for (const { id } of stale) {
    await db.transaction(async (tx) => {
      const [locked] = await tx.select().from(orders).where(eq(orders.id, id)).for("update");
      if (locked?.status !== "pending_payment") return;
      await releaseOrder(tx, id, `Sipariş ${locked.number} süresi doldu`);
      await tx.update(orders).set({ status: "expired" }).where(eq(orders.id, id));
      await tx.update(payments).set({ status: "failed", failureReason: "Süre doldu", completedAt: new Date() })
        .where(and(eq(payments.orderId, id), eq(payments.status, "initiated")));
      await tx.insert(orderEvents).values({ orderId: id, message: "Ödeme süresi doldu, stok ve kupon geri verildi" });
    });
  }
}

export async function placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
  await expireStaleOrders();
  // Süresi dolmuş hediye RemiPara harcanamasın: görev çalışmamış olsa da önce silinir.
  if (input.customerId) await expireGifts(input.customerId);

  const method = input.paymentMethod ?? "card";
  const site = await getSiteSettings();
  if (method === "bank_transfer" && !site.bankTransfer.enabled) return { ok: false, error: "Havale ile ödeme şu an kapalı." };
  const provider = method === "card" ? activeProvider() : null;
  if (method === "card" && !provider) {
    console.error("[ödeme] sağlayıcı yapılandırılmamış");
    return { ok: false, error: "Şu anda ödeme alamıyoruz. Lütfen biraz sonra tekrar dene." };
  }
  const providerName = provider?.name ?? BANK_PROVIDER;
  const expiryMs = method === "card" ? PAYMENT_WINDOW_MS : site.bankTransfer.expiryHours * 60 * 60 * 1000;
  const email = input.details.email.toLowerCase();
  let created: { orderId: number; number: string; accessToken: string; total: number; reference: string | null; paymentId: number | null; providerUrl: string | null };

  try {
    created = await db.transaction(async (tx) => {
      // Aynı istek iki kez gelirse aynı sipariş kullanılır.
      const [existing] = await tx.select().from(orders).where(eq(orders.checkoutKey, input.checkoutKey)).limit(1);
      if (existing) {
        const [payment] = await tx.select().from(payments).where(eq(payments.orderId, existing.id)).limit(1);
        return {
          orderId: existing.id,
          number: existing.number,
          accessToken: existing.accessToken,
          total: existing.totalKurus,
          reference: payment?.status === "initiated" ? payment.reference : null,
          paymentId: payment?.id ?? null,
          providerUrl: payment?.providerUrl ?? null,
        };
      }

      // Kilit sırası sabit: iki sipariş birbirini kilitlemesin.
      const variantIds = input.cart.map((c) => c.variantId).sort((a, b) => a - b);
      if (variantIds.length) {
        await tx.select({ id: variants.id }).from(variants).where(inArray(variants.id, variantIds)).orderBy(asc(variants.id)).for("update");
      }

      // Kupon satırı kilitlenir: aynı anda iki kişi son hakkı kullanamaz.
      const code = input.couponCode?.trim() ? input.couponCode : null;
      if (code) {
        await tx.select({ id: coupons.id }).from(coupons)
          .where(eq(coupons.code, normalizeCode(code))).for("update");
      }

      // Puan bakiyesi kilitlenir: aynı puan iki siparişte harcanamaz.
      if (input.usePoints && input.customerId) {
        await tx.select({ id: customers.id }).from(customers).where(eq(customers.id, input.customerId)).for("update");
      }

      const quote: Quote = await buildQuote(input.cart, code, { customerId: input.customerId, email, usePoints: input.usePoints, paymentMethod: method }, tx);

      if (quote.lines.length !== input.cart.length) {
        throw new CheckoutError("Sepetindeki bir ürün artık satışta değil. Sepeti kontrol et.", true);
      }
      // Tek karar noktası tutar: kupon bu arada tükendiyse tutar değişir ve sipariş durur.
      // Kupon baştan uygulanmıyorsa müşteri zaten kuponsuz tutarı görüp onaylamıştır.
      if (quote.totalKurus !== input.expectedTotalKurus) {
        throw new CheckoutError(
          quote.couponProblem
            ? `${quote.couponProblem} Yeni tutarı kontrol edip tekrar onayla.`
            : "Sepet tutarı değişti. Yeni tutarı kontrol edip tekrar onayla.",
          true,
        );
      }

      const registryId = await registryIdForOrder(tx, input.registryToken, input.customerId);
      const [order] = await tx
        .insert(orders)
        .values({
          number: orderNumber(),
          checkoutKey: input.checkoutKey,
          accessToken: randomBytes(24).toString("base64url"),
          customerId: input.customerId,
          email,
          fullName: input.details.fullName,
          phone: input.details.phone,
          city: input.details.city,
          district: input.details.district,
          addressLine: input.details.addressLine,
          note: input.details.note,
          subtotalKurus: quote.subtotalKurus,
          discountKurus: quote.discountKurus + quote.pointsUsedKurus + quote.transferDiscountKurus,
          shippingKurus: quote.shippingKurus,
          totalKurus: quote.totalKurus,
          couponCode: quote.couponCode,
          legalVersion: LEGAL_VERSION,
          expiresAt: new Date(Date.now() + expiryMs),
          paymentMethod: method,
          pointsUsedKurus: quote.pointsUsedKurus,
          registryId,
          billingType: input.details.billingType ?? "individual",
          billingName: input.details.billingName || null,
          billingTaxOffice: input.details.billingTaxOffice || null,
          billingTaxNumber: input.details.billingTaxNumber || null,
        })
        .returning();

      for (const line of quote.lines) {
        await tx.insert(orderItems).values({
          orderId: order.id,
          variantId: line.variantId,
          productName: line.name,
          sku: line.sku,
          barcode: line.barcode,
          imagePath: line.imagePath,
          shipDays: Math.max(line.fromStock > 0 ? line.stockShipDays : 0, line.toProduce > 0 ? line.productionDays : 0),
          colorName: line.colorName,
          colorHex: line.colorHex,
          sizeLabel: line.sizeLabel,
          artKind: line.artKind,
          vatRate: line.vatRate,
          unitPriceKurus: line.unitPriceKurus,
          discountKurus: line.discountKurus,
          quantity: line.quantity,
          fromStock: line.fromStock,
          toProduce: line.toProduce,
        });
        if (line.fromStock > 0) {
          await tx
            .update(variants)
            .set({ stock: sql`${variants.stock} - ${line.fromStock}` })
            .where(eq(variants.id, line.variantId));
          await tx.insert(stockMovements).values({
            variantId: line.variantId,
            delta: -line.fromStock,
            reason: `Sipariş ${order.number}`,
          });
        }
      }

      for (const applied of quote.applied) {
        // Komisyon oranı sipariş anında dondurulur.
        const [partner] = applied.couponId !== null
          ? await tx
              .select({ id: influencers.id, bps: influencers.commissionBps })
              .from(coupons)
              .innerJoin(influencers, and(eq(influencers.id, coupons.influencerId), eq(influencers.isActive, true)))
              .where(eq(coupons.id, applied.couponId))
          : [];
        await tx.insert(promotionRedemptions).values({
          influencerId: partner?.id ?? null,
          commissionBps: partner?.bps ?? null,
          orderId: order.id,
          promotionId: applied.promotionId,
          couponId: applied.couponId,
          customerId: input.customerId,
          email,
          promotionName: applied.name,
          code: applied.code,
          discountKurus: applied.discountKurus,
        });
        if (applied.couponId !== null) {
          await tx.update(coupons).set({ usedCount: sql`${coupons.usedCount} + 1` }).where(eq(coupons.id, applied.couponId));
        }
      }

      await tx.insert(orderEvents).values({ orderId: order.id, message: "Sipariş oluşturuldu, ödeme bekleniyor" });
      if (input.customerId) await tx.delete(savedCarts).where(eq(savedCarts.customerId, input.customerId));

      if (quote.pointsUsedKurus > 0 && input.customerId) {
        await tx.update(customers).set({ pointsKurus: sql`${customers.pointsKurus} - ${quote.pointsUsedKurus}` }).where(eq(customers.id, input.customerId));
        await tx.insert(pointsLedger).values({
          customerId: input.customerId,
          orderId: order.id,
          deltaKurus: -quote.pointsUsedKurus,
          reason: `Sipariş ${order.number}`,
          dedupeKey: `spend:${order.id}`,
        });
        // Önce süresi en yakın biten hediye RemiPara harcanır.
        await consumeGiftLots(tx, input.customerId, order.id, quote.pointsUsedKurus);
      }

      // Kupon sepeti tamamen karşılarsa ödeme adımı atlanır.
      if (order.totalKurus === 0) {
        await tx.update(orders).set({ status: "paid", paidAt: new Date(), shipBy: await shipByOf(tx, order.id) }).where(eq(orders.id, order.id));
        await markRegistryPurchases(tx, order);
        await tx.insert(orderEvents).values({ orderId: order.id, message: "Tutar sıfır, ödeme alınmadan onaylandı" });
        await queueEmail(tx, `order-paid:${order.id}`, email, `Siparişin alındı: ${order.number}`, summaryText(order, "Siparişini aldık, teşekkürler."));
        await notifyAdmins(tx, "order", `Yeni sipariş: ${order.number}`, `/admin/siparisler/${order.id}`);
        return { orderId: order.id, number: order.number, accessToken: order.accessToken, total: 0, reference: null, paymentId: null, providerUrl: null };
      }

      const reference = randomBytes(16).toString("hex");
      const [payment] = await tx.insert(payments).values({ orderId: order.id, provider: providerName, reference, amountKurus: order.totalKurus }).returning({ id: payments.id });
      if (method === "bank_transfer") {
        await notifyAdmins(tx, "order", `Havale bekleniyor: ${order.number}`, `/admin/siparisler?sekme=odenmeyen&no=${order.number}`);
        await queueEmail(tx, `order-transfer:${order.id}`, email, `Havale bilgileri: ${order.number}`, `Siparişini aldık. ${site.bankTransfer.expiryHours} saat içinde ödemeni yap, açıklamaya ${order.number} yaz.\n\n${site.bankTransfer.accounts.map((a) => `${a.bank}, ${a.holder}, ${a.iban}`).join("\n")}`);
      }
      return { orderId: order.id, number: order.number, accessToken: order.accessToken, total: order.totalKurus, reference, paymentId: payment.id, providerUrl: null };
    });
  } catch (error) {
    if (error instanceof CheckoutError) return { ok: false, error: error.message, quoteChanged: error.quoteChanged };
    // Çift tıklama: iki istek aynı anda geldi, diğeri siparişi oluşturdu. Onunkini kullan.
    const code = (error as { cause?: { code?: string; constraint?: string } }).cause;
    if (code?.code === "23505" && code.constraint === "orders_checkout_key_unique") return placeOrder(input);
    throw error;
  }

  const orderUrl = `/siparis/${created.number}?k=${created.accessToken}`;
  if (!created.reference || !provider) {
    await flushEmailOutbox();
    return { ok: true, redirectUrl: orderUrl };
  }

  // Sağlayıcı çağrısı işlemin dışında: bağlantı takılırsa veritabanı kilidi tutulmaz.
  try {
    // Çift tıklamada ikinci ödeme oturumu açılmaz.
    if (created.providerUrl) return { ok: true, redirectUrl: created.providerUrl };
    const { redirectUrl, token } = await provider.start(
      await buildPaymentRequest(created.orderId, created.reference, input.clientIp ?? null, provider.name),
    );
    await db.update(payments).set({ providerToken: token ?? null, providerUrl: redirectUrl }).where(eq(payments.id, created.paymentId!));
    return { ok: true, redirectUrl };
  } catch (error) {
    console.error(`[ödeme] başlatılamadı, sipariş=${created.number}`, error);
    await applyPaymentResult(provider.name, {
      reference: created.reference,
      success: false,
      amountKurus: created.total,
      failureReason: "Ödeme başlatılamadı",
    });
    return { ok: false, error: "Ödeme başlatılamadı. Kartından para çekilmedi, tekrar dene." };
  }
}

export type PaymentOutcome = { orderUrl: string; success: boolean } | null;

/**
 * Sağlayıcı bildirimini işler. Aynı bildirim defalarca gelse de sonuç değişmez:
 * ödeme satırı kilitlenir ve yalnızca "initiated" durumundan geçiş yapılır.
 */
export async function applyPaymentResult(providerName: string, callback: PaymentCallback): Promise<PaymentOutcome> {
  // Hediye kartı ödemesi siparişten ayrı yürür.
  if (isGiftCardReference(callback.reference)) return applyGiftCardPayment(providerName, callback);
  const outcome = await db.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.provider, providerName), eq(payments.reference, callback.reference)))
      .for("update");
    if (!payment) return null;

    const [order] = await tx.select().from(orders).where(eq(orders.id, payment.orderId)).for("update");
    const result = { orderUrl: `/siparis/${order.number}?k=${order.accessToken}`, success: payment.status === "succeeded" };
    // Başarısız sayılan ödeme sonradan onaylanırsa para alınmıştır, yok sayılamaz.
    const lateSuccess = payment.status === "failed" && callback.success;
    if (payment.status !== "initiated" && !lateSuccess) return result;

    // Sonuç kesin değil: sipariş olduğu gibi kalır, kesin sonuç sonraki bildirimle gelir.
    if (callback.pending) {
      const alreadyHeld = order.expiresAt.getTime() > Date.now() + PAYMENT_WINDOW_MS;
      if (!alreadyHeld) {
        await tx.insert(orderEvents).values({ orderId: order.id, message: `İNCELEME: ${callback.pending.reason}` });
        if (callback.pending.holdForReview) {
          await tx.update(orders).set({ expiresAt: new Date(Date.now() + REVIEW_HOLD_MS) }).where(eq(orders.id, order.id));
        }
      }
      return { ...result, success: false };
    }

    // Tutar uyuşmuyorsa ödeme kabul edilmez, inceleme için kayda geçer.
    if (callback.success && callback.amountKurus !== payment.amountKurus) {
      await tx.insert(orderEvents).values({
        orderId: order.id,
        message: `İNCELEME: ödeme tutarı uyuşmuyor. Beklenen ${payment.amountKurus}, gelen ${callback.amountKurus}`,
      });
      console.error(`[ödeme] tutar uyuşmazlığı, sipariş=${order.number}`);
      return { ...result, success: false };
    }

    if (callback.success) {
      await tx
        .update(payments)
        .set({
          status: "succeeded",
          failureReason: null,
          completedAt: new Date(),
          providerPaymentId: callback.providerPaymentId ?? null,
          transactions: callback.transactions ?? null,
        })
        .where(eq(payments.id, payment.id));

      // Geç gelen ödeme: stok geri verildiği için ürünler üretime düşer.
      if (lateSuccess) {
        await tx.update(orderItems).set({ fromStock: 0, toProduce: sql`${orderItems.quantity}` }).where(eq(orderItems.orderId, order.id));
        await reapplyReleasedBenefits(tx, order);
        await tx.insert(orderEvents).values({ orderId: order.id, message: "İNCELEME: ödeme geç onaylandı, ürünler üretime alındı" });
      }

      await tx.update(orders).set({ status: "paid", paidAt: new Date(), shipBy: await shipByOf(tx, order.id) }).where(eq(orders.id, order.id));
      await tx.insert(orderEvents).values({ orderId: order.id, message: "Ödeme alındı" });
      await markRegistryPurchases(tx, order);
      await notifyAdmins(tx, "order", `Yeni sipariş: ${order.number}`, `/admin/siparisler/${order.id}`);
      await queueEmail(tx, `order-paid:${order.id}`, order.email, `Siparişin alındı: ${order.number}`, summaryText(order, "Ödemen alındı, siparişini hazırlamaya başlıyoruz."));
      return { ...result, success: true };
    }

    await tx.update(payments).set({ status: "failed", failureReason: callback.failureReason, completedAt: new Date() }).where(eq(payments.id, payment.id));
    await releaseOrder(tx, order.id, `Sipariş ${order.number} ödeme alınamadı`);
    await tx.update(orders).set({ status: "payment_failed" }).where(eq(orders.id, order.id));
    await tx.insert(orderEvents).values({ orderId: order.id, message: `Ödeme başarısız: ${callback.failureReason ?? "bilinmiyor"}` });
    return { ...result, success: false };
  });

  await flushEmailOutbox();
  return outcome;
}

export async function handleProviderCallback(providerName: string, form: FormData): Promise<PaymentOutcome> {
  const provider = getProvider(providerName);
  if (!provider) return null;
  const callback = await provider.verifyCallback(form, async (token) => {
    const [row] = await db
      .select({ reference: payments.reference, orderNumber: orders.number })
      .from(payments)
      .innerJoin(orders, eq(orders.id, payments.orderId))
      .where(and(eq(payments.provider, providerName), eq(payments.providerToken, token)))
      .limit(1);
    return row ?? (await giftCardByToken(providerName, token));
  });
  return callback ? applyPaymentResult(providerName, callback) : null;
}

/** Havale elle onaylanır veya reddedilir: aynı ödeme yolunu kullanır, iki kez işlenmez. */
export async function resolveBankTransfer(orderId: number, received: boolean): Promise<string | null> {
  const [payment] = await db.select().from(payments).where(and(eq(payments.orderId, orderId), eq(payments.provider, BANK_PROVIDER))).limit(1);
  if (!payment) return "Bu sipariş havale ile verilmedi.";
  if (payment.status !== "initiated") return "Bu ödeme zaten işlendi. Sayfayı yenile.";
  // Eş zamanlı onay+ret: ret işlenmişse onay "geç ödeme" yoluna düşmesin.
  const [current] = await db.select({ status: payments.status }).from(payments).where(eq(payments.id, payment.id));
  if (current?.status !== "initiated") return "Bu ödeme zaten işlendi. Sayfayı yenile.";
  await applyPaymentResult(BANK_PROVIDER, {
    reference: payment.reference,
    success: received,
    amountKurus: payment.amountKurus,
    failureReason: received ? null : "Havale gelmedi",
  });
  return null;
}

/** Fatura kesildi bilgisi. BirFatura bağlanınca bu çağrı oradan da yapılacak. */
export async function setOrderInvoice(orderId: number, invoiceNumber: string | null) {
  await db
    .update(orders)
    .set({ invoiceNumber, invoiceStatus: invoiceNumber ? "issued" : "pending", invoiceIssuedAt: invoiceNumber ? new Date() : null })
    .where(eq(orders.id, orderId));
  await db.insert(orderEvents).values({ orderId, message: invoiceNumber ? `Fatura kesildi: ${invoiceNumber}` : "Fatura kaydı kaldırıldı" });
}

const TRANSITIONS: Record<string, string[]> = {
  paid: ["preparing", "cancelled"],
  preparing: ["shipped", "cancelled"],
  shipped: ["delivered"],
};

export const STATUS_LABEL: Record<string, string> = {
  pending_payment: "Ödeme bekleniyor",
  payment_failed: "Ödeme başarısız",
  expired: "Süresi doldu",
  paid: "Ödendi",
  preparing: "Hazırlanıyor",
  shipped: "Kargoda",
  delivered: "Teslim edildi",
  cancelled: "İptal edildi",
};

export function nextStatuses(status: string) {
  return TRANSITIONS[status] ?? [];
}

/** Yönetici durum değişikliği. Geçersiz geçişi ve eş zamanlı değişikliği reddeder. */
export async function changeOrderStatus(
  orderId: number,
  next: string,
  shipping: { carrier?: string; trackingNumber?: string; trackingUrl?: string },
): Promise<string | null> {
  const error = await db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!order) return "Sipariş bulunamadı.";
    if (!nextStatuses(order.status).includes(next)) return "Bu durum değişikliği yapılamaz. Sayfayı yenile.";
    if (next === "shipped" && (!shipping.carrier || !shipping.trackingNumber)) {
      return "Kargoya vermek için kargo firması ve takip numarası gir.";
    }

    if (next === "cancelled") {
      await releaseOrder(tx, order.id, `Sipariş ${order.number} iptal edildi`);
    }
    await tx
      .update(orders)
      .set({
        status: next as (typeof orders.$inferSelect)["status"],
        ...(next === "delivered" ? { deliveredAt: new Date() } : {}),
        ...(next === "shipped" ? { carrier: shipping.carrier, trackingNumber: shipping.trackingNumber } : {}),
      })
      .where(eq(orders.id, order.id));
    await tx.insert(orderEvents).values({
      orderId: order.id,
      message:
        next === "cancelled"
          ? "İptal edildi. Ücret iadesi ödeme sağlayıcısından ayrıca yapılmalı"
          : `Durum: ${STATUS_LABEL[next]}${next === "shipped" ? ` (${shipping.carrier}, ${shipping.trackingNumber})` : ""}`,
    });
    if (next === "delivered" && order.customerId) {
      const site = await getSiteSettings(tx);
      if (site.loyalty.enabled) {
        // Teslimden önce iade edilen tutar puan kazandırmaz (kargodayken yapılan iade).
        const [refunded] = await tx
          .select({ sum: sql<string>`coalesce(sum(${returnRequests.refundKurus}), 0)` })
          .from(returnRequests)
          .where(and(eq(returnRequests.orderId, order.id), eq(returnRequests.status, "refunded")));
        const base = Math.max(order.totalKurus - order.shippingKurus - Number(refunded?.sum ?? 0), 0);
        const earned = orderEarnKurus(base, site.loyalty);
        await grantPoints(tx, { customerId: order.customerId, orderId: order.id, kurus: earned, reason: `Sipariş ${order.number} kazancı`, dedupeKey: `earn:${order.id}` });
        // İlk alışveriş puanı müşteri başına bir kez: daha önce teslim edilmiş siparişi yoksa.
        if (site.loyalty.firstOrderPoints > 0) {
          const [earlier] = await tx
            .select({ id: orders.id })
            .from(orders)
            .where(and(eq(orders.customerId, order.customerId), eq(orders.status, "delivered"), ne(orders.id, order.id)))
            .limit(1);
          if (!earlier) {
            await grantPoints(tx, { customerId: order.customerId, orderId: order.id, kurus: site.loyalty.firstOrderPoints * KURUS_PER_POINT, reason: "İlk alışveriş hediyesi", dedupeKey: `first-order:${order.customerId}` });
          }
        }
        // Davetle geldiyse ilk teslimde davet eden ve gelen ödül alır.
        await rewardReferral(tx, order.customerId, order.id);
      }
    }
    if (next === "shipped") {
      await queueEmail(
        tx,
        `order-shipped:${order.id}`,
        order.email,
        `Siparişin kargoda: ${order.number}`,
        [
          `Siparişin ${shipping.carrier} ile yola çıktı.`,
          `Takip numaran: ${shipping.trackingNumber}`,
          shipping.trackingUrl ? `Kargo firmasında takip: ${shipping.trackingUrl}` : "",
          `Siparişini ve kargo hareketlerini sitemizden izle: ${siteUrl()}/siparis/${order.number}?k=${order.accessToken}`,
        ]
          .filter(Boolean)
          .join("\n"),
      );
    }
    if (next === "cancelled") {
      await queueEmail(tx, `order-cancelled:${order.id}`, order.email, `Siparişin iptal edildi: ${order.number}`, summaryText(order, "Siparişin iptal edildi."));
    }
    // SMS bildirimi (ayarlardan açıksa): kargoya verildi ve teslim edildi.
    if (next === "shipped" || next === "delivered") {
      const site = await getSiteSettings(tx);
      const link = `${siteUrl()}/siparis/${order.number}?k=${order.accessToken}`;
      // Uygulama bildirimi: müşterinin bildirim açtığı cihazlara.
      if (order.customerId) {
        await queuePush(tx, order.customerId, `push-${next}:${order.id}`, next === "shipped" ? "Siparişin yola çıktı" : "Siparişin teslim edildi",
          next === "shipped" ? `${order.number}, ${shipping.carrier ?? "kargo"} ile yolda. Takip etmek için dokun.` : `${order.number} teslim edildi. Yorum yazarsan RemiPara kazanırsın.`,
          `/siparis/${order.number}?k=${order.accessToken}`);
      }
      if (site.sms.enabled && next === "shipped" && site.sms.shipped) {
        await queueSms(tx, `sms-shipped:${order.id}`, order.phone, `Remaks: ${order.number} numaralı siparişin ${shipping.carrier} ile yola çıktı. Takip no: ${shipping.trackingNumber}. Kargonu izle: ${link}`);
      }
      if (site.sms.enabled && next === "delivered" && site.sms.delivered) {
        await queueSms(tx, `sms-delivered:${order.id}`, order.phone, `Remaks: ${order.number} numaralı siparişin teslim edildi. İyi günlerde kullan! Ürünü değerlendirirsen RemiPara kazanırsın: ${link}`);
      }
    }
    return null;
  });
  await flushEmailOutbox();
  await flushSmsOutbox().catch(() => undefined);
  await flushPush().catch(() => undefined);
  return error;
}
