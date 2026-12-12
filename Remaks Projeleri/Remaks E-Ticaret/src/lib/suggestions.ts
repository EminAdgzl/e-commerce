import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { orderItems, orders, productDailyViews, productImages, products, variants } from "@/db/schema";

const DAY_MS = 24 * 60 * 60 * 1000;
const SOLD = ["paid", "preparing", "shipped", "delivered"] as const;
const LIMIT = 15;
const MIN_VIEWS = 30;
const LOW_CONVERSION_PERCENT = 1;
const SLOW_SALE_DAYS = 90;
const STOCK_COVER_DAYS = 14;

export type Suggestion = { productId: number; name: string; detail: string };

const isoDay = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(date);

/** Her liste tek bir soruya cevap verir ve hepsi gerçek satış verisinden hesaplanır. */
export async function getSuggestions(now = Date.now()) {
  const since30 = new Date(now - 30 * DAY_MS);
  const sinceSlow = new Date(now - SLOW_SALE_DAYS * DAY_MS);

  const [catalog, sold30, soldSlow, views30, withImages] = await Promise.all([
    db
      .select({
        id: products.id,
        name: products.name,
        description: products.description,
        stock: sql<number>`coalesce(sum(${variants.stock}), 0)::int`,
        missingBarcodes: sql<number>`count(*) filter (where ${variants.barcode} is null)::int`,
      })
      .from(products)
      .innerJoin(variants, and(eq(variants.productId, products.id), eq(variants.isActive, true)))
      .where(eq(products.status, "active"))
      .groupBy(products.id)
      .orderBy(asc(products.name)),
    soldSince(since30),
    soldSince(sinceSlow),
    db
      .select({ id: productDailyViews.productId, views: sql<number>`sum(${productDailyViews.views})::int` })
      .from(productDailyViews)
      .where(gte(productDailyViews.day, isoDay(since30)))
      .groupBy(productDailyViews.productId)
      .orderBy(desc(sql`sum(${productDailyViews.views})`))
      .limit(500),
    db.selectDistinct({ id: productImages.productId }).from(productImages),
  ]);

  const soldIn30 = new Map(sold30.map((row) => [row.id, row.quantity]));
  const soldInSlow = new Map(soldSlow.map((row) => [row.id, row.quantity]));
  const hasImage = new Set(withImages.map((row) => row.id));
  const byId = new Map(catalog.map((row) => [row.id, row]));

  // Çok bakılıyor, az satılıyor: fiyat veya sayfa sorunu olabilir.
  const lowConversion: Suggestion[] = views30.flatMap((row) => {
    const product = byId.get(row.id);
    if (!product || row.views < MIN_VIEWS) return [];
    const quantity = soldIn30.get(row.id) ?? 0;
    if ((quantity / row.views) * 100 >= LOW_CONVERSION_PERCENT) return [];
    return [{ productId: row.id, name: product.name, detail: `30 günde ${row.views} görüntülenme, ${quantity} satış. Fiyatı, görselleri veya açıklamayı gözden geçir.` }];
  });

  // Satış hızına göre stok yakında biter.
  const runningOut: Suggestion[] = catalog.flatMap((product) => {
    const quantity = soldIn30.get(product.id) ?? 0;
    if (quantity === 0) return [];
    const daysLeft = product.stock / (quantity / 30);
    if (daysLeft >= STOCK_COVER_DAYS) return [];
    return [{
      productId: product.id,
      name: product.name,
      detail: product.stock === 0
        ? `Stok bitti, 30 günde ${quantity} adet sattı. Üretim süresi uzarsa satış düşebilir, üretim planla.`
        : `${product.stock} adet kaldı, 30 günde ${quantity} adet sattı. Yaklaşık ${Math.ceil(daysLeft)} gün yeter.`,
    }];
  });

  // Stokta bekliyor, satmıyor: kampanyaya aday.
  const slowMoving: Suggestion[] = catalog
    .filter((product) => product.stock > 0 && !soldInSlow.has(product.id))
    .sort((a, b) => b.stock - a.stock)
    .map((product) => ({
      productId: product.id,
      name: product.name,
      detail: `${product.stock} adet stokta, ${SLOW_SALE_DAYS} gündür satış yok. Kampanyaya eklemeyi düşün.`,
    }));

  // Eksik bilgi: satışı doğrudan etkileyen ve pazaryerlerinin de istediği alanlar.
  const incomplete: Suggestion[] = catalog.flatMap((product) => {
    const missing = [
      !hasImage.has(product.id) && "görsel yok",
      product.description.trim().length < 80 && "açıklama kısa",
      product.missingBarcodes > 0 && `${product.missingBarcodes} varyantta barkod yok`,
    ].filter(Boolean);
    return missing.length ? [{ productId: product.id, name: product.name, detail: `Eksik: ${missing.join(", ")}.` }] : [];
  });

  return [
    { key: "stok", title: "Stoğu bitmek üzere olanlar", empty: "Satış hızına göre stoğu kritik ürün yok.", total: runningOut.length, items: runningOut.slice(0, LIMIT) },
    { key: "donusum", title: "Çok bakılıp az satılanlar", empty: "Yeterli görüntülenme verisi olunca burada görünür.", total: lowConversion.length, items: lowConversion.slice(0, LIMIT) },
    { key: "yavas", title: "Stokta bekleyip satmayanlar", empty: "Stokta bekleyip satmayan ürün yok.", total: slowMoving.length, items: slowMoving.slice(0, LIMIT) },
    { key: "eksik", title: "Bilgisi eksik ürünler", empty: "Ürün bilgileri tamam.", total: incomplete.length, items: incomplete.slice(0, LIMIT) },
  ];
}

async function soldSince(from: Date) {
  return db
    .select({ id: variants.productId, quantity: sql<number>`sum(${orderItems.quantity})::int` })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .innerJoin(variants, eq(variants.id, orderItems.variantId))
    .where(and(inArray(orders.status, [...SOLD]), gte(orders.paidAt, from)))
    .groupBy(variants.productId);
}
