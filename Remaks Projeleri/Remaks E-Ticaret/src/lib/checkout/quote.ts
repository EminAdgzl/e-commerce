import { and, asc, eq, inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { categories, customers, orders, packages, productImages, products, variants } from "@/db/schema";
import { activeGiftLots } from "@/lib/gift-lots";
import { earnPercentFor, KURUS_PER_POINT, orderEarnKurus } from "@/lib/points";
import { pickImages } from "@/lib/media-url";
import { desiOf, splitFulfillment } from "@/lib/availability";
import { allocate, computeDiscounts, type AppliedPromotion, type EngineLine } from "@/lib/promotions/engine";
import { loadAutomaticPromotions, resolveCoupon, type CouponContext } from "@/lib/promotions/load";
import { getSiteSettings, transferDiscountPercent } from "@/lib/settings";
import { shippingPriceOf } from "@/lib/shipping";

type Db = Pick<NodePgDatabase<typeof schema>, "select">;

export type CartInput = { variantId: number; quantity: number }[];

export type QuoteLine = {
  variantId: number;
  name: string;
  slug: string;
  sku: string;
  barcode: string | null;
  imagePath: string | null;
  colorName: string;
  colorHex: string;
  sizeLabel: string | null;
  artKind: string;
  vatRate: number;
  unitPriceKurus: number;
  // İndirimden önceki fiyat (varsa): sepette üstü çizili gösterilir, hesaba girmez.
  comparePriceKurus: number | null;
  quantity: number;
  discountKurus: number;
  lineTotalKurus: number;
  stock: number;
  fromStock: number;
  toProduce: number;
  stockShipDays: number;
  productionDays: number;
};

export type Quote = {
  lines: QuoteLine[];
  subtotalKurus: number;
  discountKurus: number;
  shippingKurus: number;
  freeShippingMinKurus: number;
  pointsUsedKurus: number;
  // Havale/EFT seçildiyse ayarlardaki yüzde kadar indirim (kargo hariç).
  transferDiscountKurus: number;
  transferDiscountPercent: number;
  shippingBeforeDiscountKurus: number;
  totalKurus: number;
  totalDesi: number;
  applied: AppliedPromotion[];
  couponCode: string | null;
  couponId: number | null;
  couponProblem: string | null;
  // Puan sistemi açıksa bu siparişin kazandıracağı puan; kapalıysa null.
  loyalty: QuoteLoyalty | null;
};

export type QuoteLoyalty = {
  earnPercent: number;
  // Bu siparişten teslimde yüklenecek puan (kuruş).
  earnKurus: number;
  // İlk alışverişe verilen ek puan; daha önce teslim edilmiş siparişi olana 0.
  firstOrderBonusKurus: number;
  // Üye olmayan için: üye olunca verilen hoş geldin puanı.
  signupBonusKurus: number;
  // Giriş yapan müşterinin şu anki bakiyesi (misafirde null).
  balanceKurus: number | null;
  // Bakiyenin süresi dolacak hediye kısmı ve en yakın bitiş zamanı (ISO).
  giftKurus: number;
  giftExpiresAt: string | null;
  // Giriş yapan müşterinin bu siparişten sonra kalan bakiyesi (kullanılan puan düşülmüş); misafirde null.
  balanceAfterKurus: number | null;
};

/** Sepet tutarının tek doğru kaynağı: fiyatlar her zaman sunucuda hesaplanır. */
export async function buildQuote(
  cart: CartInput,
  rawCoupon: string | null,
  context: CouponContext & { usePoints?: boolean; paymentMethod?: "card" | "bank_transfer" },
  conn: Db = db,
): Promise<Quote> {
  const ids = cart.map((c) => c.variantId);
  const rows = ids.length
    ? await conn
        .select({
          variantId: variants.id,
          productId: products.id,
          name: products.name,
          slug: products.slug,
          sku: variants.sku,
          barcode: variants.barcode,
          colorName: variants.colorName,
          colorHex: variants.colorHex,
          sizeLabel: variants.sizeLabel,
          artKind: products.artKind,
          vatRate: products.vatRate,
          priceKurus: variants.priceKurus,
          comparePriceKurus: variants.comparePriceKurus,
          stock: variants.stock,
          stockShipDays: products.stockShipDays,
          productionDays: products.productionDays,
          categoryId: products.categoryId,
          parentCategoryId: categories.parentId,
        })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .innerJoin(categories, eq(categories.id, products.categoryId))
        .where(and(inArray(variants.id, ids), eq(variants.isActive, true), eq(products.status, "active")))
    : [];

  const quantityOf = new Map(cart.map((c) => [c.variantId, c.quantity]));
  const engineLines: EngineLine[] = rows.map((row) => ({
    key: row.variantId,
    productId: row.productId,
    categoryIds: [row.categoryId, ...(row.parentCategoryId ? [row.parentCategoryId] : [])],
    quantity: quantityOf.get(row.variantId) ?? 0,
    unitPriceKurus: row.priceKurus,
    hasListDiscount: row.comparePriceKurus !== null,
  }));

  const productIds = [...new Set(rows.map((r) => r.productId))];
  const packageRows = productIds.length
    ? await conn.select().from(packages).where(inArray(packages.productId, productIds))
    : [];
  const imageRows = productIds.length
    ? await conn
        .select({ productId: productImages.productId, path: productImages.path, colorName: productImages.colorName })
        .from(productImages)
        .where(inArray(productImages.productId, productIds))
        .orderBy(asc(productImages.sortOrder))
    : [];
  const desiPerProduct = new Map<number, number>();
  for (const p of packageRows) {
    desiPerProduct.set(p.productId, (desiPerProduct.get(p.productId) ?? 0) + desiOf(p.widthCm, p.depthCm, p.heightCm, p.weightGrams));
  }
  const totalDesi = rows.reduce(
    (sum, row) => sum + (desiPerProduct.get(row.productId) ?? 0) * (quantityOf.get(row.variantId) ?? 0),
    0,
  );
  const subtotalKurus = engineLines.reduce((sum, l) => sum + l.unitPriceKurus * l.quantity, 0);

  // Sıralı: işlem içindeyken tek bağlantı paylaşılır.
  const automatic = await loadAutomaticPromotions(conn, context.customerId);
  const resolved = await resolveCoupon(rawCoupon ?? "", context, conn);

  // Ücretsiz kargo eşiği indirim sonrası tutara bakar: önce kargosuz hesaplanır.
  const withoutShipping = computeDiscounts(engineLines, automatic, resolved.promotion, 0);
  const site = await getSiteSettings(conn);
  const shippingBeforeDiscountKurus = shippingPriceOf(totalDesi, subtotalKurus - withoutShipping.discountKurus, site.shipping);
  const result = computeDiscounts(engineLines, automatic, resolved.promotion, shippingBeforeDiscountKurus);

  // Puan, ürün tutarından düşülür; kargo puanla ödenmez.
  let pointsUsedKurus = 0;
  const pointLines = new Map<number, number>();
  if (context.usePoints && context.customerId && site.loyalty.enabled) {
    const [owner] = await conn.select({ points: customers.pointsKurus }).from(customers).where(eq(customers.id, context.customerId)).limit(1);
    // En az 1 TL kalır: ödeme kuruluşu sıfır tutarlı ödeme kabul etmez.
    pointsUsedKurus = Math.max(Math.min(owner?.points ?? 0, subtotalKurus - result.discountKurus - 100), 0);
    const weights = engineLines.map((l) => ({ key: l.key, weight: l.unitPriceKurus * l.quantity - (result.lineDiscounts.get(l.key) ?? 0) }));
    for (const [key, value] of allocate(pointsUsedKurus, weights)) pointLines.set(key, value);
  }

  // Havale/EFT indirimi kupon ve puandan sonra kalan ürün tutarına uygulanır; satırlara paylaştırılır ki fatura tutsun.
  const transferPercent = transferDiscountPercent(site);
  let transferDiscountKurus = 0;
  const transferLines = new Map<number, number>();
  if (context.paymentMethod === "bank_transfer" && transferPercent > 0) {
    const base = subtotalKurus - result.discountKurus - pointsUsedKurus;
    transferDiscountKurus = Math.max(Math.min(Math.floor((base * transferPercent) / 100), base - 100), 0);
    const weights = engineLines.map((l) => ({ key: l.key, weight: l.unitPriceKurus * l.quantity - (result.lineDiscounts.get(l.key) ?? 0) - (pointLines.get(l.key) ?? 0) }));
    for (const [key, value] of allocate(transferDiscountKurus, weights)) transferLines.set(key, value);
  }

  // Kazanılacak puan: teslimde yüklenen puanla aynı formül, kargo hariç ödenen ürün tutarı üzerinden.
  let loyalty: QuoteLoyalty | null = null;
  if (site.loyalty.enabled) {
    const paidProductsKurus = subtotalKurus - result.discountKurus - pointsUsedKurus - transferDiscountKurus;
    let balanceAfterKurus: number | null = null;
    let balanceKurus: number | null = null;
    let giftKurus = 0;
    let giftExpiresAt: string | null = null;
    let firstOrder = true;
    if (context.customerId) {
      const [owner] = await conn.select({ points: customers.pointsKurus }).from(customers).where(eq(customers.id, context.customerId)).limit(1);
      balanceKurus = owner?.points ?? 0;
      const gifts = await activeGiftLots(context.customerId);
      giftKurus = Math.min(gifts.totalKurus, balanceKurus);
      giftExpiresAt = gifts.soonest?.toISOString() ?? null;
      balanceAfterKurus = Math.max(balanceKurus - pointsUsedKurus, 0);
      if (site.loyalty.firstOrderPoints > 0) {
        const [earlier] = await conn
          .select({ id: orders.id })
          .from(orders)
          .where(and(eq(orders.customerId, context.customerId), eq(orders.status, "delivered")))
          .limit(1);
        firstOrder = !earlier;
      }
    }
    loyalty = {
      earnPercent: earnPercentFor(paidProductsKurus, site.loyalty),
      earnKurus: rows.length ? orderEarnKurus(paidProductsKurus, site.loyalty) : 0,
      firstOrderBonusKurus: rows.length && firstOrder ? site.loyalty.firstOrderPoints * KURUS_PER_POINT : 0,
      signupBonusKurus: context.customerId ? 0 : site.loyalty.signupPoints * KURUS_PER_POINT,
      balanceKurus,
      giftKurus,
      giftExpiresAt,
      balanceAfterKurus,
    };
  }

  const lines: QuoteLine[] = rows.map((row) => {
    const quantity = quantityOf.get(row.variantId) ?? 0;
    const discountKurus = (result.lineDiscounts.get(row.variantId) ?? 0) + (pointLines.get(row.variantId) ?? 0) + (transferLines.get(row.variantId) ?? 0);
    const split = splitFulfillment(quantity, row.stock);
    return {
      variantId: row.variantId,
      name: row.name,
      slug: row.slug,
      sku: row.sku,
      barcode: row.barcode,
      imagePath: pickImages(imageRows.filter((image) => image.productId === row.productId), row.colorName)[0]?.path ?? null,
      colorName: row.colorName,
      colorHex: row.colorHex,
      sizeLabel: row.sizeLabel,
      artKind: row.artKind,
      vatRate: row.vatRate,
      unitPriceKurus: row.priceKurus,
      comparePriceKurus: row.comparePriceKurus,
      quantity,
      discountKurus,
      lineTotalKurus: row.priceKurus * quantity - discountKurus,
      stock: row.stock,
      fromStock: split.fromStock,
      toProduce: split.toProduce,
      stockShipDays: row.stockShipDays,
      productionDays: row.productionDays,
    };
  });

  const shippingKurus = shippingBeforeDiscountKurus - result.shippingDiscountKurus;
  const couponUsed = result.applied.find((a) => a.couponId !== null);

  return {
    lines,
    subtotalKurus,
    discountKurus: result.discountKurus,
    shippingKurus,
    freeShippingMinKurus: site.shipping.freeMinKurus,
    pointsUsedKurus,
    transferDiscountKurus,
    transferDiscountPercent: transferPercent,
    shippingBeforeDiscountKurus,
    totalKurus: subtotalKurus - result.discountKurus - pointsUsedKurus - transferDiscountKurus + shippingKurus,
    totalDesi,
    applied: result.applied,
    couponCode: couponUsed?.code ?? null,
    couponId: couponUsed?.couponId ?? null,
    couponProblem: resolved.problem ?? result.couponProblem,
    loyalty,
  };
}
