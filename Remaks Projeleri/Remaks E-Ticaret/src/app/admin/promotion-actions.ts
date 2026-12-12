"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { db } from "@/db";
import { coupons, customerGroups, customers, promotionCategories, promotionProducts, promotions, variants } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { parseTlToKurus } from "@/lib/money";
import { normalizeCode } from "@/lib/text";

export type FormState = { error: string | null; done?: string };

const schema = z.object({
  id: z.number().int().positive().nullable(),
  name: z.string().trim().min(2, "Kampanya adı en az 2 karakter olmalı.").max(120),
  description: z.string().trim().max(400),
  imagePath: z.string().regex(/^[a-f0-9]{32}\.webp$/, "Görsel geçersiz.").nullable(),
  kind: z.enum(["automatic", "coupon"]),
  discountType: z.enum(["percent", "fixed", "free_shipping", "buy_x_get_y", "bundle"]),
  percent: z.number().int().min(0).max(100),
  fixedAmount: z.string().max(20),
  maxDiscount: z.string().max(20),
  minCart: z.string().max(20),
  minQuantity: z.number().int().min(0).max(1000),
  buyQuantity: z.number().int().min(0).max(100),
  getQuantity: z.number().int().min(0).max(100),
  appliesTo: z.enum(["all", "categories", "products"]),
  categoryIds: z.array(z.number().int().positive()).max(200),
  productSkus: z.string().max(20_000),
  excludeDiscounted: z.boolean(),
  stackable: z.boolean(),
  priority: z.number().int().min(-1000).max(1000),
  isActive: z.boolean(),
  startsAt: z.string().max(20),
  endsAt: z.string().max(20),
  // Yalnızca yeni kuponlu kampanyada: ilk kupon kampanyayla birlikte açılır.
  couponCode: z.string().max(40),
  couponUsageLimit: z.string().max(10),
  couponPerCustomer: z.string().max(10),
  couponFirstOrder: z.boolean(),
  couponShow: z.boolean(),
  customerGroupId: z.number().int().positive().nullable(),
});

const COUPON_CODE = /^[A-Z0-9-]{3,40}$/;

function optionalPositive(value: string): number | null | "invalid" {
  if (!value.trim()) return null;
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : "invalid";
}

/** Formdaki tarih Türkiye saatidir (UTC+3, yaz saati uygulaması yok). */
function parseLocal(value: string): Date | null | "invalid" {
  if (!value) return null;
  const date = new Date(`${value}:00+03:00`);
  return Number.isNaN(date.getTime()) ? "invalid" : date;
}

function optionalKurus(value: string): number | null | "invalid" {
  if (!value.trim()) return null;
  return parseTlToKurus(value) ?? "invalid";
}

export async function savePromotion(_: FormState, form: FormData): Promise<FormState> {
  await requireAdmin("promotions");
  let raw: unknown;
  try {
    raw = JSON.parse(String(form.get("payload") ?? ""));
  } catch {
    return { error: "Form okunamadı. Sayfayı yenileyip tekrar dene." };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Form bilgileri geçersiz." };
  const input = parsed.data;

  let value = 0;
  if (input.discountType === "percent") {
    if (input.percent < 1) return { error: "İndirim yüzdesi 1 ile 100 arasında olmalı." };
    value = input.percent;
  } else if (input.discountType === "fixed") {
    const amount = parseTlToKurus(input.fixedAmount);
    if (!amount) return { error: "İndirim tutarını gir. Örnek: 250 veya 250,50" };
    value = amount;
  } else if (input.discountType === "bundle") {
    if (input.percent < 1 || input.percent > 50) return { error: "Set indirimi yüzdesi 1 ile 50 arasında olmalı." };
    if (input.appliesTo !== "products") return { error: "Set indirimi için kapsamdan \"Seçili ürünler\"i seçip setin stok kodlarını yaz." };
    value = input.percent;
  } else if (input.discountType === "buy_x_get_y") {
    if (input.buyQuantity < 1 || input.getQuantity < 1) return { error: "Al ve öde adetlerini gir. Örnek: 2 al 1 bedava." };
    if (input.percent < 1) return { error: "Hediye ürünlerdeki indirim yüzdesini gir. Bedava için 100." };
    value = input.percent;
  }

  const maxDiscount = optionalKurus(input.maxDiscount);
  const minCart = optionalKurus(input.minCart);
  if (maxDiscount === "invalid") return { error: "Azami indirim tutarı geçersiz." };
  if (minCart === "invalid") return { error: "Asgari sepet tutarı geçersiz." };

  const startsAt = parseLocal(input.startsAt);
  const endsAt = parseLocal(input.endsAt);
  if (startsAt === "invalid" || endsAt === "invalid") return { error: "Tarih geçersiz." };
  if (startsAt && endsAt && startsAt >= endsAt) return { error: "Bitiş tarihi başlangıçtan sonra olmalı." };

  if (input.appliesTo === "categories" && input.categoryIds.length === 0) return { error: "En az bir kategori seç." };

  let productIds: number[] = [];
  if (input.appliesTo === "products") {
    const skus = [...new Set(input.productSkus.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
    if (skus.length === 0) return { error: "En az bir stok kodu yaz." };
    const found = await db.select({ sku: variants.sku, productId: variants.productId }).from(variants).where(inArray(variants.sku, skus));
    const missing = skus.filter((sku) => !found.some((row) => row.sku === sku));
    if (missing.length) return { error: `Bulunamayan stok kodları: ${missing.slice(0, 5).join(", ")}` };
    productIds = [...new Set(found.map((row) => row.productId))];
  }

  if (input.discountType === "bundle" && productIds.length < 2) return { error: "Sette en az 2 farklı ürün olmalı." };

  if (input.customerGroupId) {
    const [group] = await db.select({ id: customerGroups.id }).from(customerGroups).where(eq(customerGroups.id, input.customerGroupId)).limit(1);
    if (!group) return { error: "Seçilen müşteri grubu artık yok." };
  }

  const isNewCoupon = !input.id && input.kind === "coupon";
  const firstCode = normalizeCode(input.couponCode);
  const firstLimit = optionalPositive(input.couponUsageLimit);
  const firstPerCustomer = optionalPositive(input.couponPerCustomer);
  if (isNewCoupon) {
    if (!COUPON_CODE.test(firstCode)) return { error: "Kupon kodunu gir: 3-40 karakter; harf, rakam ve tire kullanabilirsin." };
    if (firstLimit === "invalid" || firstPerCustomer === "invalid") return { error: "Kullanım limitleri pozitif tam sayı olmalı." };
    const [taken] = await db.select({ id: coupons.id }).from(coupons).where(eq(coupons.code, firstCode)).limit(1);
    if (taken) return { error: `${firstCode} kodu başka bir kuponda kullanılıyor.` };
  }

  const values = {
    name: input.name,
    description: input.description,
    imagePath: input.imagePath,
    kind: input.kind,
    discountType: input.discountType,
    value,
    maxDiscountKurus: input.discountType === "free_shipping" ? null : maxDiscount,
    minCartKurus: minCart ?? 0,
    minQuantity: input.minQuantity,
    buyQuantity: input.discountType === "buy_x_get_y" ? input.buyQuantity : 0,
    getQuantity: input.discountType === "buy_x_get_y" ? input.getQuantity : 0,
    appliesTo: input.appliesTo,
    excludeDiscounted: input.excludeDiscounted,
    stackable: input.stackable,
    priority: input.priority,
    customerGroupId: input.customerGroupId,
    isActive: input.isActive,
    startsAt,
    endsAt,
  };

  const id = await db.transaction(async (tx) => {
    let promotionId = input.id;
    if (promotionId) {
      const updated = await tx.update(promotions).set(values).where(eq(promotions.id, promotionId)).returning({ id: promotions.id });
      if (updated.length === 0) return null;
    } else {
      const [created] = await tx.insert(promotions).values(values).returning({ id: promotions.id });
      promotionId = created.id;
      if (isNewCoupon) {
        await tx.insert(coupons).values({
          promotionId,
          code: firstCode,
          usageLimit: firstLimit === "invalid" ? null : firstLimit,
          perCustomerLimit: firstPerCustomer === "invalid" ? null : firstPerCustomer,
          firstOrderOnly: input.couponFirstOrder,
          showToCustomers: input.couponShow,
        });
      }
    }
    const currentId = promotionId;
    await tx.delete(promotionCategories).where(eq(promotionCategories.promotionId, currentId));
    await tx.delete(promotionProducts).where(eq(promotionProducts.promotionId, currentId));
    if (input.appliesTo === "categories") {
      await tx.insert(promotionCategories).values(input.categoryIds.map((categoryId) => ({ promotionId: currentId, categoryId })));
    }
    if (input.appliesTo === "products") {
      await tx.insert(promotionProducts).values(productIds.map((productId) => ({ promotionId: currentId, productId })));
    }
    return currentId;
  });
  if (id === null) return { error: "Bu kampanya artık yok." };
  redirect(`/admin/kampanyalar/${id}?kaydedildi=1`);
}

// Karışan harf ve rakamlar (0/O, 1/I) kullanılmaz.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randomCode(prefix: string) {
  const body = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return prefix ? `${prefix}-${body}` : body;
}

const couponSchema = z.object({
  promotionId: z.coerce.number().int().positive(),
  mode: z.enum(["single", "bulk"]),
  code: z.string().max(40),
  count: z.coerce.number().int().min(0).max(5000),
  prefix: z.string().max(20),
  usageLimit: z.string().max(10),
  perCustomerLimit: z.string().max(10),
  customerEmail: z.string().trim().max(200),
});

export async function createCoupons(_: FormState, form: FormData): Promise<FormState> {
  await requireAdmin("promotions");
  const parsed = couponSchema.safeParse({
    promotionId: form.get("promotionId"),
    mode: form.get("mode"),
    code: form.get("code") ?? "",
    count: form.get("count") || 0,
    prefix: form.get("prefix") ?? "",
    usageLimit: form.get("usageLimit") ?? "",
    perCustomerLimit: form.get("perCustomerLimit") ?? "",
    customerEmail: form.get("customerEmail") ?? "",
  });
  if (!parsed.success) return { error: "Kupon bilgileri geçersiz." };
  const input = parsed.data;

  const usageLimit = optionalPositive(input.usageLimit);
  const perCustomerLimit = optionalPositive(input.perCustomerLimit);
  if (usageLimit === "invalid" || perCustomerLimit === "invalid") return { error: "Kullanım limitleri pozitif tam sayı olmalı." };

  const [promotion] = await db.select().from(promotions).where(eq(promotions.id, input.promotionId)).limit(1);
  if (!promotion) return { error: "Kampanya bulunamadı." };
  if (promotion.kind !== "coupon") return { error: "Bu kampanya otomatik uygulanıyor, kupon eklenemez." };

  let customerId: number | null = null;
  if (input.customerEmail) {
    const [customer] = await db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.email, input.customerEmail.toLowerCase()))
      .limit(1);
    if (!customer) return { error: "Bu e-posta ile kayıtlı müşteri yok." };
    customerId = customer.id;
  }

  const common = {
    promotionId: promotion.id,
    usageLimit,
    perCustomerLimit,
    customerId,
    firstOrderOnly: form.get("firstOrderOnly") === "on",
    // Özel müşteri kuponu ona zaten gösterilir; herkese göster işareti tek kodlu kupon içindir.
    showToCustomers: input.mode === "single" && !customerId && form.get("showToCustomers") === "on",
  };

  if (input.mode === "single") {
    const code = normalizeCode(input.code);
    if (!COUPON_CODE.test(code)) return { error: "Kod 3-40 karakter olmalı; harf, rakam ve tire kullan." };
    const inserted = await db.insert(coupons).values({ ...common, code }).onConflictDoNothing({ target: coupons.code }).returning({ id: coupons.id });
    if (inserted.length === 0) return { error: `${code} kodu zaten kullanılıyor.` };
    revalidatePath(`/admin/kampanyalar/${promotion.id}`);
    return { error: null, done: `${code} kuponu eklendi.` };
  }

  if (input.count < 1) return { error: "Üretilecek kupon adedini gir." };
  const prefix = normalizeCode(input.prefix);
  if (prefix && !/^[A-Z0-9]{1,20}$/.test(prefix)) return { error: "Ön ek yalnızca harf (Türkçe karakter hariç) ve rakam içerebilir." };
  const codes = new Set<string>();
  while (codes.size < input.count) codes.add(randomCode(prefix));
  const inserted = await db
    .insert(coupons)
    .values([...codes].map((code) => ({ ...common, code })))
    .onConflictDoNothing({ target: coupons.code })
    .returning({ id: coupons.id });
  revalidatePath(`/admin/kampanyalar/${promotion.id}`);
  return { error: null, done: `${inserted.length} kupon üretildi.` };
}

/** Rastgele bir kupon kodu önerir; formdaki "Kod üret" düğmesi kullanır. */
export async function suggestCouponCode() {
  await requireAdmin("promotions");
  return randomCode("");
}

export async function togglePromotion(form: FormData) {
  await requireAdmin("promotions");
  const id = Number(form.get("id"));
  if (!Number.isSafeInteger(id)) return;
  await db.update(promotions).set({ isActive: form.get("active") === "1" }).where(eq(promotions.id, id));
  revalidatePath("/admin/kampanyalar");
}

/** Kampanya silinir; geçmiş siparişlerdeki indirim kayıtları ve tutarları aynen kalır. */
export async function deletePromotion(form: FormData) {
  await requireAdmin("promotions");
  const id = Number(form.get("id"));
  if (!Number.isSafeInteger(id)) return;
  await db.delete(promotions).where(eq(promotions.id, id));
  revalidatePath("/admin/kampanyalar");
}

export async function updateCouponLimits(_: FormState, form: FormData): Promise<FormState> {
  await requireAdmin("promotions");
  const id = Number(form.get("id"));
  if (!Number.isSafeInteger(id) || id <= 0) return { error: "Kupon bulunamadı." };
  const usageLimit = optionalPositive(String(form.get("usageLimit") ?? ""));
  const perCustomerLimit = optionalPositive(String(form.get("perCustomerLimit") ?? ""));
  if (usageLimit === "invalid" || perCustomerLimit === "invalid") return { error: "Limitler pozitif tam sayı olmalı." };
  const [coupon] = await db.select().from(coupons).where(eq(coupons.id, id)).limit(1);
  if (!coupon) return { error: "Kupon bulunamadı." };
  if (usageLimit !== null && usageLimit < coupon.usedCount) {
    return { error: `Limit kullanılan adetten (${coupon.usedCount}) az olamaz.` };
  }
  await db.update(coupons).set({ usageLimit, perCustomerLimit }).where(eq(coupons.id, id));
  revalidatePath(`/admin/kampanyalar/${coupon.promotionId}`);
  return { error: null, done: "Kaydedildi." };
}

/** Kuponu sepette ve ürün sayfasında müşteriye önerme ayarı. Influencer kodları açılamaz. */
export async function toggleCouponVisibility(form: FormData) {
  await requireAdmin("promotions");
  const id = Number(form.get("id"));
  const promotionId = Number(form.get("promotionId"));
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(promotionId)) return;
  await db.update(coupons).set({ showToCustomers: form.get("show") === "1" }).where(and(eq(coupons.id, id), isNull(coupons.influencerId)));
  revalidatePath(`/admin/kampanyalar/${promotionId}`);
}

export async function toggleCoupon(form: FormData) {
  await requireAdmin("promotions");
  const id = Number(form.get("id"));
  const promotionId = Number(form.get("promotionId"));
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(promotionId)) return;
  await db.update(coupons).set({ isActive: form.get("active") === "1" }).where(eq(coupons.id, id));
  revalidatePath(`/admin/kampanyalar/${promotionId}`);
}
