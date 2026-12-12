"use server";

import { and, eq, inArray, ne } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { categories, packages, priceHistory, productImages, products, stockMovements, variants } from "@/db/schema";
import { logAudit } from "@/lib/activity";
import { DOCUMENT_NAME } from "@/lib/document-name";
import { IMAGE_NAME } from "@/lib/media-url";
import { videoEmbedUrl } from "@/lib/video";
import { destroySession, loginAdmin, requireAdmin } from "@/lib/auth";
import { parseTlToKurus } from "@/lib/money";
import { changeVariantPrice, uniqueSlug } from "@/lib/products/service";
import { normalizeTr, slugify } from "@/lib/text";
import { USAGE_AREAS } from "@/lib/usage-areas";

export type FormState = { error: string | null };

export async function login(_: FormState, formData: FormData): Promise<FormState> {
  const result = await loginAdmin(String(formData.get("email") ?? ""), String(formData.get("password") ?? ""));
  if (result === "locked") return { error: "Çok fazla hatalı deneme yapıldı. 15 dakika sonra tekrar dene." };
  if (result === "wrong") return { error: "Şifre yanlış." };
  redirect("/admin");
}

export async function logout() {
  await destroySession();
  redirect("/admin/giris");
}

const optionalCm = z.number().int().min(1).max(5000).nullable();

const productSchema = z.object({
  id: z.number().int().positive().nullable(),
  name: z.string().trim().min(2, "Ürün adı en az 2 karakter olmalı.").max(200),
  modelCode: z.string().trim().max(80),
  categoryId: z.number({ error: "Kategori seç." }).int().positive("Kategori seç."),
  description: z.string().trim().max(10_000),
  artKind: z.string().max(30),
  material: z.string().trim().max(300),
  doorCount: z.number().int().min(0).max(100).nullable(),
  shelfCount: z.number().int().min(0).max(100).nullable(),
  usageAreas: z.array(z.enum(USAGE_AREAS)).max(USAGE_AREAS.length),
  isFlatPack: z.boolean(),
  widthCm: optionalCm,
  depthCm: optionalCm,
  heightCm: optionalCm,
  stockShipDays: z.number().int().min(0).max(365),
  productionDays: z.number().int().min(0).max(365),
  vatRate: z.number().int().min(0).max(100),
  status: z.enum(["draft", "active", "archived"]),
  variants: z
    .array(
      z.object({
        id: z.number().int().positive().nullable(),
        sku: z.string().trim().min(1, "Her varyantın stok kodu olmalı.").max(80),
        barcode: z.string().trim().max(32),
        colorName: z.string().trim().min(1, "Her varyantın renk adı olmalı.").max(60),
        colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Renk kodu geçersiz."),
        sizeLabel: z.string().trim().max(40),
        price: z.string(),
        comparePrice: z.string().max(30).default(""),
        stock: z.number().int("Stok tam sayı olmalı.").min(0, "Stok eksi olamaz.").max(1_000_000),
      }),
    )
    .min(1, "En az bir varyant ekle.")
    .max(200),
  packages: z
    .array(
      z.object({
        label: z.string().trim().min(1, "Koli adı boş olamaz.").max(60),
        widthCm: z.number({ error: "Koli eni sayı olmalı." }).int("Koli ölçüleri tam cm olmalı.").min(1, "Koli ölçüleri 0'dan büyük olmalı.").max(5000, "Koli ölçüsü çok büyük."),
        depthCm: z.number({ error: "Koli boyu sayı olmalı." }).int("Koli ölçüleri tam cm olmalı.").min(1, "Koli ölçüleri 0'dan büyük olmalı.").max(5000, "Koli ölçüsü çok büyük."),
        heightCm: z.number({ error: "Koli yüksekliği sayı olmalı." }).int("Koli ölçüleri tam cm olmalı.").min(1, "Koli ölçüleri 0'dan büyük olmalı.").max(5000, "Koli ölçüsü çok büyük."),
        weightKg: z.number({ error: "Koli ağırlığı sayı olmalı." }).positive("Koli ağırlığı 0'dan büyük olmalı.").max(5000, "Koli ağırlığı çok büyük."),
      }),
    )
    .max(30),
  images: z
    .array(
      z.object({
        path: z.string().regex(IMAGE_NAME, "Görsel adı geçersiz."),
        colorName: z.string().trim().max(60),
        // "Evine yerleştir" dekupe çizgisi: 0-1 arası noktalar.
        cutout: z.array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])).min(3).max(200).nullish(),
      }),
    )
    // İçe aktarılan bazı ürünlerde 30'a kadar görsel var; sınır onları da kaydedebilecek kadar.
    .max(40, "Bir üründe en fazla 40 görsel olabilir."),
  seoTitle: z.string().trim().max(70, "SEO başlığı en fazla 70 karakter olabilir."),
  seoDescription: z.string().trim().max(170, "SEO açıklaması en fazla 170 karakter olabilir."),
  videoUrl: z.string().trim().max(300),
  assemblyMinutes: z.number().int().min(1, "Kurulum süresi en az 1 dakika olmalı.").max(1440).nullable().default(null),
  assemblyPeople: z.number().int().min(1).max(6, "Kurulum için en fazla 6 kişi yazılabilir.").nullable().default(null),
  assemblyDocPath: z.string().regex(DOCUMENT_NAME).nullable(),
});

const CHANGE_LABELS: Record<string, string> = {
  name: "ad",
  modelCode: "model kodu",
  categoryId: "kategori",
  description: "açıklama",
  material: "malzeme",
  doorCount: "kapak sayısı",
  shelfCount: "raf sayısı",
  usageAreas: "kullanım alanı",
  isFlatPack: "kurulum",
  widthCm: "ölçü",
  depthCm: "ölçü",
  heightCm: "ölçü",
  stockShipDays: "stoktan kargo süresi",
  productionDays: "üretim süresi",
  vatRate: "KDV",
  status: "yayın durumu",
  seoTitle: "SEO başlığı",
  seoDescription: "SEO açıklaması",
  videoUrl: "video",
  assemblyDocPath: "montaj şeması",
};

class UserError extends Error {}

export async function saveProduct(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("products");

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("payload") ?? ""));
  } catch {
    return { error: "Form okunamadı. Sayfayı yenileyip tekrar dene." };
  }
  const parsed = productSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Form bilgileri geçersiz." };
  const input = parsed.data;
  if (input.videoUrl && !videoEmbedUrl(input.videoUrl)) return { error: "Video adresi YouTube veya Vimeo bağlantısı olmalı." };

  const prices = new Map<number, number>();
  const comparePrices = new Map<number, number>();
  for (const [index, variant] of input.variants.entries()) {
    const kurus = parseTlToKurus(variant.price);
    if (kurus === null) return { error: `${variant.sku || index + 1}: fiyat geçersiz. Örnek: 12500 veya 12.500,50` };
    prices.set(index, kurus);
    if (variant.comparePrice.trim()) {
      const before = parseTlToKurus(variant.comparePrice);
      if (before === null) return { error: `${variant.sku || index + 1}: eski fiyat geçersiz. Örnek: 15000 veya 15.000,00` };
      if (before <= kurus) return { error: `${variant.sku || index + 1}: eski fiyat, satış fiyatından yüksek olmalı. İndirim yoksa boş bırak.` };
      comparePrices.set(index, before);
    }
  }

  const skus = input.variants.map((v) => v.sku);
  const duplicate = skus.find((sku, index) => skus.indexOf(sku) !== index);
  if (duplicate) return { error: `${duplicate} stok kodu birden fazla varyantta kullanılmış.` };

  const combos = input.variants.map((v) => `${v.colorName}|${v.sizeLabel}`);
  if (new Set(combos).size !== combos.length) {
    return { error: "Aynı renk ve ölçüde iki varyant olamaz." };
  }

  const [category] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, input.categoryId)).limit(1);
  if (!category) return { error: "Seçilen kategori bulunamadı." };

  const usedSku = await db
    .select({ sku: variants.sku })
    .from(variants)
    .where(
      input.id
        ? and(inArray(variants.sku, skus), ne(variants.productId, input.id))
        : inArray(variants.sku, skus),
    )
    .limit(1);
  if (usedSku[0]) return { error: `${usedSku[0].sku} stok kodu başka bir üründe kullanılıyor.` };

  const barcodes = input.variants.map((v) => v.barcode).filter(Boolean);
  const duplicateBarcode = barcodes.find((code, index) => barcodes.indexOf(code) !== index);
  if (duplicateBarcode) return { error: `${duplicateBarcode} barkodu birden fazla varyantta kullanılmış.` };
  if (barcodes.length) {
    const [usedBarcode] = await db
      .select({ barcode: variants.barcode })
      .from(variants)
      .where(
        input.id
          ? and(inArray(variants.barcode, barcodes), ne(variants.productId, input.id))
          : inArray(variants.barcode, barcodes),
      )
      .limit(1);
    if (usedBarcode) return { error: `${usedBarcode.barcode} barkodu başka bir üründe kullanılıyor.` };
  }

  const searchText = normalizeTr(
    `${input.name} ${input.modelCode} ${input.material} ${input.usageAreas.join(" ")} ${skus.join(" ")} ${barcodes.join(" ")}`,
  );
  const fields = {
    name: input.name,
    modelCode: input.modelCode || null,
    categoryId: input.categoryId,
    description: input.description,
    artKind: input.artKind,
    material: input.material,
    doorCount: input.doorCount,
    shelfCount: input.shelfCount,
    usageAreas: input.usageAreas,
    isFlatPack: input.isFlatPack,
    widthCm: input.widthCm,
    depthCm: input.depthCm,
    heightCm: input.heightCm,
    stockShipDays: input.stockShipDays,
    productionDays: input.productionDays,
    vatRate: input.vatRate,
    status: input.status,
    seoTitle: input.seoTitle || null,
    seoDescription: input.seoDescription || null,
    videoUrl: input.videoUrl || null,
    assemblyDocPath: input.assemblyDocPath,
    assemblyMinutes: input.assemblyMinutes,
    assemblyPeople: input.assemblyPeople,
    searchText,
    updatedAt: new Date(),
  };

  const slug = input.id ? null : await uniqueSlug(db, input.name);
  let productId: number;

  try {
    productId = await db.transaction(async (tx) => {
      let id = input.id;
      if (id) {
        const [before] = await tx.select().from(products).where(eq(products.id, id)).for("update");
        if (!before) throw new UserError("Bu ürün artık yok.");
        await tx.update(products).set(fields).where(eq(products.id, id));
        const changed = new Set(
          Object.keys(CHANGE_LABELS)
            .filter((key) => JSON.stringify(before[key as keyof typeof before]) !== JSON.stringify(fields[key as keyof typeof fields]))
            .map((key) => CHANGE_LABELS[key]),
        );
        if (changed.size) await logAudit(tx, admin.name, "product", id, `Değiştirildi: ${[...changed].join(", ")}`);
      } else {
        const [created] = await tx.insert(products).values({ ...fields, slug: slug! }).returning({ id: products.id });
        id = created.id;
        await logAudit(tx, admin.name, "product", id, "Ürün oluşturuldu");
      }
      const currentProductId = id;

      const existing = await tx
        .select()
        .from(variants)
        .where(eq(variants.productId, currentProductId))
        .for("update");
      const existingById = new Map(existing.map((v) => [v.id, v]));
      const keptIds = new Set(input.variants.flatMap((v) => (v.id ? [v.id] : [])));
      const removed = existing.filter((v) => !keptIds.has(v.id)).map((v) => v.id);
      if (removed.length) await tx.delete(variants).where(inArray(variants.id, removed));

      for (const [index, variant] of input.variants.entries()) {
        const price = prices.get(index)!;
        const values = {
          sku: variant.sku,
          barcode: variant.barcode || null,
          colorName: variant.colorName,
          colorHex: variant.colorHex,
          sizeLabel: variant.sizeLabel || null,
          stock: variant.stock,
          sortOrder: index,
        };

        if (variant.id) {
          const current = existingById.get(variant.id);
          if (!current) throw new UserError("Bir varyant başka bir yerde değiştirilmiş. Sayfayı yenile.");

          await tx.update(variants).set(values).where(eq(variants.id, current.id));
          await changeVariantPrice(tx, current, price);
          // Eski fiyat elle değiştirildiyse o geçerli; dokunulmadıysa fiyat düşüşünde otomatik hesaplanan kalır.
          const wantedCompare = comparePrices.get(index) ?? null;
          if (wantedCompare !== current.comparePriceKurus) {
            await tx.update(variants).set({ comparePriceKurus: wantedCompare }).where(eq(variants.id, current.id));
          }
          if (current.stock !== variant.stock) {
            await tx.insert(stockMovements).values({
              variantId: current.id,
              delta: variant.stock - current.stock,
              reason: "Panelden düzeltme",
            });
          }
        } else {
          const [created] = await tx
            .insert(variants)
            .values({ ...values, productId: currentProductId, priceKurus: price, comparePriceKurus: comparePrices.get(index) ?? null })
            .returning({ id: variants.id });
          await tx.insert(priceHistory).values({ variantId: created.id, priceKurus: price });
          if (variant.stock > 0) {
            await tx.insert(stockMovements).values({
              variantId: created.id,
              delta: variant.stock,
              reason: "İlk stok girişi",
            });
          }
        }
      }

      await tx.delete(productImages).where(eq(productImages.productId, currentProductId));
      if (input.images.length) {
        await tx.insert(productImages).values(
          input.images.map((image, index) => ({
            productId: currentProductId,
            path: image.path,
            // Silinmiş bir renge bağlı kalan görsel tüm renklerde gösterilir.
            colorName: input.variants.some((v) => v.colorName === image.colorName) ? image.colorName : null,
            cutout: image.cutout ?? null,
            sortOrder: index,
          })),
        );
      }

      await tx.delete(packages).where(eq(packages.productId, currentProductId));
      if (input.packages.length) {
        await tx.insert(packages).values(
          input.packages.map((p) => ({
            productId: currentProductId,
            label: p.label,
            widthCm: p.widthCm,
            depthCm: p.depthCm,
            heightCm: p.heightCm,
            weightGrams: Math.round(p.weightKg * 1000),
          })),
        );
      }
      return currentProductId;
    });
  } catch (error) {
    if (error instanceof UserError) return { error: error.message };
    throw error;
  }

  redirect(`/admin/urunler/${productId}?kaydedildi=1`);
}
