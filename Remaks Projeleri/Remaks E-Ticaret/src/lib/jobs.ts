import { and, eq, gt, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { customers, favorites, products, savedCarts, variants } from "@/db/schema";
import { flushEmailOutbox, queueEmail } from "@/lib/mail";
import { formatTry } from "@/lib/money";
import { expireStaleOrders } from "@/lib/orders/service";
import { expireGifts } from "@/lib/gift-lots";
import { flushSmsOutbox } from "@/lib/sms";
import { flushPush } from "@/lib/push";
import { sendBirthdayGifts, sendReviewRequests } from "@/lib/rewards";
import { siteUrl } from "@/lib/site-url";
import { basitKargoConfigured } from "@/lib/shipping/basitkargo";
import { syncOpenShipments } from "@/lib/shipping/service";

const HOUR_MS = 60 * 60 * 1000;
const CART_REMIND_AFTER_MS = 24 * HOUR_MS;
const CART_REMIND_UNTIL_MS = 7 * 24 * HOUR_MS;
const BATCH = 200;

/** Favorideki ürün son bildirilen fiyatın altına indiyse bir kez haber verir. */
export async function sendPriceAlerts() {
  const lowest = db
    .select({ productId: variants.productId, price: sql<number>`min(${variants.priceKurus})`.as("price") })
    .from(variants)
    .where(eq(variants.isActive, true))
    .groupBy(variants.productId)
    .as("lowest");

  const rows = await db
    .select({
      customerId: favorites.customerId,
      productId: favorites.productId,
      before: favorites.priceAtAddKurus,
      price: lowest.price,
      email: customers.email,
      name: products.name,
      slug: products.slug,
    })
    .from(favorites)
    .innerJoin(customers, eq(customers.id, favorites.customerId))
    .innerJoin(products, and(eq(products.id, favorites.productId), eq(products.status, "active")))
    .innerJoin(lowest, eq(lowest.productId, favorites.productId))
    .where(and(eq(favorites.notifyPrice, true), lt(lowest.price, favorites.priceAtAddKurus)))
    .limit(BATCH);

  for (const row of rows) {
    await db.transaction(async (tx) => {
      await queueEmail(
        tx,
        `price:${row.customerId}:${row.productId}:${row.price}`,
        row.email,
        `Favorindeki ürünün fiyatı düştü: ${row.name}`,
        `${row.name} artık ${formatTry(row.price)}. Önceki fiyat: ${formatTry(row.before)}.\n\n${siteUrl()}/urun/${row.slug}\n\nBu bildirimleri Favorilerim sayfasından kapatabilirsin.`,
      );
      await tx
        .update(favorites)
        .set({ priceAtAddKurus: row.price })
        .where(and(eq(favorites.customerId, row.customerId), eq(favorites.productId, row.productId)));
    });
  }
  return rows.length;
}

/** Ticari ileti olduğu için yalnızca izin veren müşteriye, sepet başına bir kez gider. */
export async function sendCartReminders(now = Date.now()) {
  const rows = await db
    .select({ cart: savedCarts, email: customers.email, firstName: customers.firstName })
    .from(savedCarts)
    .innerJoin(customers, eq(customers.id, savedCarts.customerId))
    .where(
      and(
        isNull(savedCarts.remindedAt),
        isNotNull(customers.marketingConsentAt),
        lt(savedCarts.updatedAt, new Date(now - CART_REMIND_AFTER_MS)),
        gt(savedCarts.updatedAt, new Date(now - CART_REMIND_UNTIL_MS)),
      ),
    )
    .limit(BATCH);

  let sent = 0;
  for (const { cart, email, firstName } of rows) {
    const items = cart.items as { variantId: number; quantity: number }[];
    const lines = items.length
      ? await db
          .select({ name: products.name, slug: products.slug })
          .from(variants)
          .innerJoin(products, and(eq(products.id, variants.productId), eq(products.status, "active")))
          .where(inArray(variants.id, items.map((item) => item.variantId)))
      : [];
    await db.transaction(async (tx) => {
      await tx.update(savedCarts).set({ remindedAt: new Date() }).where(eq(savedCarts.customerId, cart.customerId));
      if (lines.length === 0) return;
      await queueEmail(
        tx,
        `cart:${cart.customerId}:${cart.updatedAt.getTime()}`,
        email,
        "Sepetinde ürünler seni bekliyor",
        `Merhaba ${firstName}, sepetinde şunlar kaldı:\n\n${lines.map((l) => `${l.name}: ${siteUrl()}/urun/${l.slug}`).join("\n")}\n\nSepetin: ${siteUrl()}/sepet\n\nBu e-postaları Bilgilerim sayfasından kapatabilirsin.`,
      );
      sent++;
    });
  }
  return sent;
}

/** Her adım ayrı: biri hata verirse diğerleri çalışır, tekrar çalıştırmak güvenlidir. */
export async function runJobs() {
  const report: Record<string, string> = {};
  const steps: [string, () => Promise<unknown>][] = [
    ["suresi-dolan-siparisler", expireStaleOrders],
    ["fiyat-alarmi", sendPriceAlerts],
    ["sepet-hatirlatma", sendCartReminders],
    ["hediye-remipara-suresi", () => expireGifts()],
    ["yorum-istegi", () => sendReviewRequests()],
    ["dogum-gunu", () => sendBirthdayGifts()],
    // Webhook kaçsa da açık kargolar güncellenir; Basit Kargo bağlı değilse atlanır.
    ["kargo-durumu", () => (basitKargoConfigured() ? syncOpenShipments() : Promise.resolve("bağlı değil"))],
    ["e-posta", flushEmailOutbox],
    ["sms", () => flushSmsOutbox()],
    ["uygulama-bildirimi", () => flushPush()],
  ];
  for (const [name, step] of steps) {
    try {
      const result = await step();
      report[name] = result === undefined ? "tamam" : String(result);
    } catch (error) {
      console.error(`[görev] ${name} başarısız`, error);
      report[name] = "hata";
    }
  }
  return report;
}
