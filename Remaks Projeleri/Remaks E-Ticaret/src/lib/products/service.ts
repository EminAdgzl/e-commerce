import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { priceHistory, products, stockMovements, variants } from "@/db/schema";
import { computeComparePrice, DISCOUNT_WINDOW_DAYS } from "@/lib/pricing";
import { slugify } from "@/lib/text";

type Conn = Pick<NodePgDatabase<typeof schema>, "select" | "insert" | "update">;

export async function uniqueSlug(conn: Pick<Conn, "select">, name: string) {
  const base = slugify(name) || "urun";
  let slug = base;
  for (let n = 2; ; n++) {
    const [taken] = await conn.select({ id: products.id }).from(products).where(eq(products.slug, slug)).limit(1);
    if (!taken) return slug;
    slug = `${base}-${n}`;
  }
}

/**
 * Fiyat değişikliğinin tek yolu: geçmişe yazar, indirim etiketini geçmişten hesaplar.
 * Ürün formu, satırdan düzenleme, toplu işlem ve Excel hepsi bunu kullanır.
 */
export async function changeVariantPrice(
  tx: Conn,
  current: { id: number; priceKurus: number },
  priceKurus: number,
) {
  if (current.priceKurus === priceKurus) return;
  const windowStart = new Date(Date.now() - DISCOUNT_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const inWindow = await tx
    .select({ price: priceHistory.priceKurus })
    .from(priceHistory)
    .where(and(eq(priceHistory.variantId, current.id), gte(priceHistory.createdAt, windowStart)));
  // Pencere başladığında geçerli olan fiyat da pencereye dahildir.
  const [before] = await tx
    .select({ price: priceHistory.priceKurus })
    .from(priceHistory)
    .where(and(eq(priceHistory.variantId, current.id), lt(priceHistory.createdAt, windowStart)))
    .orderBy(desc(priceHistory.createdAt))
    .limit(1);
  const comparePriceKurus = computeComparePrice(priceKurus, [
    current.priceKurus,
    ...inWindow.map((row) => row.price),
    ...(before ? [before.price] : []),
  ]);
  await tx.update(variants).set({ priceKurus, comparePriceKurus }).where(eq(variants.id, current.id));
  await tx.insert(priceHistory).values({ variantId: current.id, priceKurus });
}

/** Stok değişikliğinin tek yolu: her değişiklik hareket kaydı bırakır. */
export async function changeVariantStock(tx: Conn, current: { id: number; stock: number }, stock: number, reason: string) {
  if (current.stock === stock) return;
  await tx.update(variants).set({ stock }).where(eq(variants.id, current.id));
  await tx.insert(stockMovements).values({ variantId: current.id, delta: stock - current.stock, reason });
}

/** Düzenlerken stok değişmiş olabilir: gördüğü değer eski ise üzerine yazılmaz. */
export async function updateVariantInline(
  variantId: number,
  change: { priceKurus?: number; stock?: number; expectedStock?: number },
): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(variants).where(eq(variants.id, variantId)).for("update");
    if (!current) return "Bu varyant artık yok.";
    if (change.stock !== undefined) {
      if (change.expectedStock !== undefined && change.expectedStock !== current.stock) {
        return `Stok bu arada değişti, şu an ${current.stock}. Sayfayı yenileyip tekrar dene.`;
      }
      await changeVariantStock(tx, current, change.stock, "Ürün listesinden düzeltme");
    }
    if (change.priceKurus !== undefined) await changeVariantPrice(tx, current, change.priceKurus);
    return null;
  });
}

export async function updateProductDays(productId: number, change: { stockShipDays?: number; productionDays?: number }) {
  await db.update(products).set({ ...change, updatedAt: new Date() }).where(eq(products.id, productId));
}

export type BulkPriceOp = { mode: "percent" | "amount" | "set"; direction: "up" | "down"; value: number; round90: boolean };

/** Toplu fiyat hesabı; geçersiz sonuçta null döner. value: yüzde veya kuruş. */
export function bulkPrice(current: number, op: BulkPriceOp): number | null {
  const sign = op.direction === "up" ? 1 : -1;
  let next =
    op.mode === "set"
      ? op.value
      : op.mode === "percent"
        ? Math.round(current * (1 + (sign * op.value) / 100))
        : current + sign * op.value;
  // 2.769,90 biçimi: en yakın ,90'a çekilir.
  if (op.round90) next = Math.round((next + 10) / 100) * 100 - 10;
  return next > 0 && Number.isSafeInteger(next) ? next : null;
}

export type BulkOp =
  | { type: "price"; op: BulkPriceOp }
  | { type: "stock"; mode: "set" | "add"; value: number }
  | { type: "status"; status: "draft" | "active" | "archived" }
  | { type: "days"; stockShipDays: number | null; productionDays: number | null };

/** Seçili varyantlara tek işlemde uygular: biri geçersizse hiçbiri değişmez. */
export async function applyBulk(variantIds: number[], op: BulkOp): Promise<{ changed: number } | { error: string }> {
  const ids = [...new Set(variantIds)].sort((a, b) => a - b);
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(variants).where(inArray(variants.id, ids)).orderBy(asc(variants.id)).for("update");
    const productIds = [...new Set(rows.map((row) => row.productId))];

    if (op.type === "price") {
      const plans = rows.map((row) => ({ row, next: bulkPrice(row.priceKurus, op.op) }));
      const invalid = plans.find((plan) => plan.next === null);
      if (invalid) return { error: `${invalid.row.sku} için hesaplanan fiyat geçersiz. Hiçbir ürün değiştirilmedi.` };
      for (const plan of plans) await changeVariantPrice(tx, plan.row, plan.next!);
      return { changed: plans.filter((plan) => plan.next !== plan.row.priceKurus).length };
    }

    if (op.type === "stock") {
      const plans = rows.map((row) => ({ row, next: op.mode === "set" ? op.value : row.stock + op.value }));
      const invalid = plans.find((plan) => plan.next < 0);
      if (invalid) return { error: `${invalid.row.sku} stoğu eksiye düşüyor. Hiçbir ürün değiştirilmedi.` };
      for (const plan of plans) await changeVariantStock(tx, plan.row, plan.next, "Toplu stok işlemi");
      return { changed: plans.filter((plan) => plan.next !== plan.row.stock).length };
    }

    if (productIds.length === 0) return { changed: 0 };
    if (op.type === "status") {
      await tx.update(products).set({ status: op.status, updatedAt: new Date() }).where(inArray(products.id, productIds));
      return { changed: productIds.length };
    }

    await tx
      .update(products)
      .set({
        ...(op.stockShipDays !== null ? { stockShipDays: op.stockShipDays } : {}),
        ...(op.productionDays !== null ? { productionDays: op.productionDays } : {}),
        updatedAt: sql`now()`,
      })
      .where(inArray(products.id, productIds));
    return { changed: productIds.length };
  });
}
