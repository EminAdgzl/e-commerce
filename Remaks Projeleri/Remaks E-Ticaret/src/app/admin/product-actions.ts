"use server";

import { revalidatePath } from "next/cache";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { variants } from "@/db/schema";
import { logAudit } from "@/lib/activity";
import { requireAdmin } from "@/lib/auth";
import { formatTry, parseTlToKurus } from "@/lib/money";
import { mergeProductsAsVariants } from "@/lib/products/merge";
import { applyBulk, updateProductDays, updateVariantInline, type BulkOp } from "@/lib/products/service";

const id = z.number().int().positive().max(2_147_483_647);
const days = z.number().int().min(0).max(365);

/** Varyant değişikliğini ürünün geçmişine yazar. */
async function auditVariants(actor: string, variantIds: number[], action: string) {
  const rows = await db
    .select({ productId: variants.productId, sku: variants.sku })
    .from(variants)
    .where(inArray(variants.id, variantIds));
  const skusByProduct = new Map<number, string[]>();
  for (const row of rows) skusByProduct.set(row.productId, [...(skusByProduct.get(row.productId) ?? []), row.sku]);
  for (const [productId, skus] of skusByProduct) {
    await logAudit(db, actor, "product", productId, `${action} (${skus.join(", ")})`);
  }
}

/** Satırdan fiyat. Girilen metin Türkçe yazımla çözülür. */
export async function savePriceInline(variantId: number, price: string) {
  const admin = await requireAdmin("products");
  const kurus = parseTlToKurus(price);
  if (!id.safeParse(variantId).success || !kurus) return "Fiyat geçersiz. Örnek: 12.500,50";
  const error = await updateVariantInline(variantId, { priceKurus: kurus });
  if (!error) await auditVariants(admin.name, [variantId], `Fiyat listeden değiştirildi: ${formatTry(kurus)}`);
  revalidatePath("/admin/urunler");
  return error;
}

/** Üstü çizili eski fiyat. Boş değer indirimi kaldırır; dolu değer satış fiyatından yüksek olmalı. */
export async function saveComparePriceInline(variantId: number, value: string) {
  const admin = await requireAdmin("products");
  if (!id.safeParse(variantId).success) return "Varyant bulunamadı.";
  const before = value.trim() ? parseTlToKurus(value) : null;
  if (value.trim() && !before) return "Fiyat geçersiz. Örnek: 1.699";
  const [row] = await db.select({ priceKurus: variants.priceKurus }).from(variants).where(eq(variants.id, variantId));
  if (!row) return "Varyant bulunamadı.";
  if (before !== null && before <= row.priceKurus) return "Satış fiyatından yüksek olmalı.";
  await db.update(variants).set({ comparePriceKurus: before }).where(eq(variants.id, variantId));
  await auditVariants(admin.name, [variantId], before ? `Eski fiyat listeden girildi: ${formatTry(before)}` : "Eski fiyat kaldırıldı");
  revalidatePath("/admin/urunler");
  return null;
}

export async function saveStockInline(variantId: number, stock: number, expectedStock: number) {
  const admin = await requireAdmin("products");
  const parsed = z.object({ variantId: id, stock: z.number().int().min(0).max(1_000_000), expectedStock: z.number().int() }).safeParse({ variantId, stock, expectedStock });
  if (!parsed.success) return "Stok 0 veya daha büyük tam sayı olmalı.";
  const error = await updateVariantInline(variantId, { stock, expectedStock });
  if (!error) await auditVariants(admin.name, [variantId], `Stok listeden değiştirildi: ${expectedStock} > ${stock}`);
  revalidatePath("/admin/urunler");
  return error;
}

export async function saveDaysInline(productId: number, field: "stockShipDays" | "productionDays", value: number) {
  const admin = await requireAdmin("products");
  if (!id.safeParse(productId).success || !days.safeParse(value).success) return "Süre 0-365 iş günü olmalı.";
  await updateProductDays(productId, { [field]: value });
  await logAudit(db, admin.name, "product", productId, `${field === "stockShipDays" ? "Stoktan kargo süresi" : "Üretim süresi"}: ${value} iş günü`);
  revalidatePath("/admin/urunler");
  return null;
}

const bulkSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("price"),
    mode: z.enum(["percent", "amount", "set"]),
    direction: z.enum(["up", "down"]),
    value: z.string().max(20),
    round90: z.boolean(),
  }),
  z.object({ type: z.literal("stock"), mode: z.enum(["set", "add"]), value: z.number().int().min(-1_000_000).max(1_000_000) }),
  z.object({ type: z.literal("status"), status: z.enum(["draft", "active", "archived"]) }),
  z.object({ type: z.literal("days"), stockShipDays: days.nullable(), productionDays: days.nullable() }),
]);

export async function bulkProductAction(variantIds: number[], raw: unknown): Promise<{ error: string } | { changed: number }> {
  const admin = await requireAdmin("products");
  const ids = z.array(id).min(1).max(500).safeParse(variantIds);
  const parsed = bulkSchema.safeParse(raw);
  if (!ids.success) return { error: "Önce ürün seç." };
  if (!parsed.success) return { error: "İşlem bilgileri eksik." };
  const input = parsed.data;

  let op: BulkOp;
  if (input.type === "price") {
    const value =
      input.mode === "percent"
        ? Number(input.value.replace(",", "."))
        : parseTlToKurus(input.value);
    if (!value || value <= 0 || (input.mode === "percent" && value > 100 && input.direction === "down")) {
      return { error: "İşlem değeri geçersiz." };
    }
    op = { type: "price", op: { mode: input.mode, direction: input.direction, value, round90: input.round90 } };
  } else if (input.type === "days") {
    if (input.stockShipDays === null && input.productionDays === null) return { error: "En az bir süre gir." };
    op = input;
  } else {
    op = input;
  }

  const result = await applyBulk(ids.data, op);
  if (!("error" in result) && result.changed > 0) {
    const label = { price: "Toplu fiyat işlemi", stock: "Toplu stok işlemi", status: "Toplu durum işlemi", days: "Toplu süre işlemi" }[op.type];
    await auditVariants(admin.name, ids.data, label);
  }
  revalidatePath("/admin/urunler");
  return result;
}

/** Seçilen satırların ürünlerini tek ürünün renkleri yapar. Ana ürün kalır, diğerleri ona taşınır. */
export async function mergeAsVariants(mainProductId: number, variantIds: number[], name: string): Promise<{ error: string } | { merged: number; productId: number }> {
  const admin = await requireAdmin("products");
  const main = id.safeParse(mainProductId);
  const ids = z.array(id).min(2).max(500).safeParse(variantIds);
  const cleanName = z.string().trim().min(2).max(200).safeParse(name);
  if (!main.success || !ids.success) return { error: "Birleştirmek için en az iki farklı ürün seç." };
  if (!cleanName.success) return { error: "Ürün adı en az 2 karakter olmalı." };
  const rows = await db.selectDistinct({ productId: variants.productId }).from(variants).where(inArray(variants.id, ids.data));
  const productIds = rows.map((row) => row.productId);
  if (!productIds.includes(main.data)) return { error: "Ana ürün seçili satırlardan biri olmalı." };
  const result = await mergeProductsAsVariants(main.data, productIds, cleanName.data);
  if ("error" in result) return result;
  await logAudit(db, admin.name, "product", result.productId, `${result.merged} ürün bu ürünün rengi olarak birleştirildi (${result.movedVariants} varyant taşındı)`);
  revalidatePath("/admin/urunler");
  revalidatePath(`/urun/${result.slug}`);
  return { merged: result.merged, productId: result.productId };
}
