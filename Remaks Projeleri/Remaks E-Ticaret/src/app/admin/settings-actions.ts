"use server";

import { asc, eq, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { categories, notifications, products, redirects, STAFF_ROLES, staff } from "@/db/schema";
import { logAudit } from "@/lib/activity";
import { requireAdmin } from "@/lib/auth";
import { hashPassword } from "@/lib/customer-auth";
import { saveSiteSettings, siteSettingsSchema } from "@/lib/settings";
import { slugify } from "@/lib/text";

export async function saveSettingsAction(input: unknown): Promise<string | null> {
  const admin = await requireAdmin("settings");
  const parsed = siteSettingsSchema.safeParse(input);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Ayarlar geçersiz.";
  for (const carrier of parsed.data.carriers) {
    if (carrier.trackingUrl && !/^https:\/\/\S+$/.test(carrier.trackingUrl)) return `${carrier.name}: takip bağlantısı https ile başlamalı.`;
  }
  for (const account of parsed.data.bankTransfer.accounts) {
    if (!/^TR\d{24}$/.test(account.iban.replace(/\s/g, ""))) return `${account.bank}: IBAN TR ile başlayıp 26 karakter olmalı.`;
  }
  if (parsed.data.bankTransfer.enabled && parsed.data.bankTransfer.accounts.length === 0) return "Havale için en az bir banka hesabı gir.";
  await saveSiteSettings(parsed.data);
  await logAudit(db, admin.name, "settings", null, "Ayarlar güncellendi");
  revalidatePath("/", "layout");
  return null;
}

// ---------- Personel ----------

const staffSchema = z.object({
  id: z.number().int().positive().nullable(),
  name: z.string().trim().min(2, "Ad en az 2 karakter olmalı.").max(100),
  email: z.string().trim().toLowerCase().email("Geçerli bir e-posta gir.").max(200),
  role: z.enum(STAFF_ROLES),
  password: z.string().max(200),
  isActive: z.boolean(),
});

export async function saveStaffAction(input: unknown): Promise<string | null> {
  const admin = await requireAdmin("staff");
  const parsed = staffSchema.safeParse(input);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Bilgiler geçersiz.";
  const { id, password, ...fields } = parsed.data;
  if (password && password.length < 10) return "Şifre en az 10 karakter olmalı.";
  if (!id && !password) return "Yeni hesap için şifre gir.";

  const [taken] = await db.select({ id: staff.id }).from(staff).where(eq(staff.email, fields.email)).limit(1);
  if (taken && taken.id !== id) return "Bu e-posta başka bir personelde kullanılıyor.";

  if (id) {
    await db
      .update(staff)
      .set({
        ...fields,
        ...(password ? { passwordHash: await hashPassword(password) } : {}),
        // Şifre değişti veya hesap kapandıysa açık oturumlar düşer.
        ...(password || !fields.isActive ? { sessionVersion: sql`${staff.sessionVersion} + 1` } : {}),
      })
      .where(eq(staff.id, id));
  } else {
    await db.insert(staff).values({ ...fields, passwordHash: await hashPassword(password) });
  }
  await logAudit(db, admin.name, "staff", id, `${fields.email} hesabı ${id ? "güncellendi" : "açıldı"}`);
  revalidatePath("/admin/personel");
  return null;
}

// ---------- Kategori ----------

const categorySchema = z.object({
  id: z.number().int().positive().nullable(),
  name: z.string().trim().min(2, "Kategori adı en az 2 karakter olmalı.").max(80),
  parentId: z.number().int().positive().nullable(),
  artKind: z.string().max(30),
  sortOrder: z.number().int().min(-1000).max(1000),
});

export async function saveCategoryAction(input: unknown): Promise<string | null> {
  const admin = await requireAdmin("products");
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Kategori bilgileri geçersiz.";
  const { id, ...fields } = parsed.data;

  if (fields.parentId) {
    if (fields.parentId === id) return "Kategori kendisinin altına alınamaz.";
    const [parent] = await db.select().from(categories).where(eq(categories.id, fields.parentId)).limit(1);
    if (!parent) return "Üst kategori bulunamadı.";
    if (parent.parentId) return "Yalnızca iki seviye kategori kullanılabilir.";
    if (id) {
      const [child] = await db.select({ id: categories.id }).from(categories).where(eq(categories.parentId, id)).limit(1);
      if (child) return "Alt kategorisi olan kategori başka birinin altına alınamaz.";
    }
  }

  if (id) {
    // Adresi bozmamak için bağlantı (slug) değişmez.
    await db.update(categories).set(fields).where(eq(categories.id, id));
  } else {
    const base = slugify(fields.name) || "kategori";
    let slug = base;
    for (let n = 2; ; n++) {
      const [row] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, slug)).limit(1);
      if (!row) break;
      slug = `${base}-${n}`;
    }
    await db.insert(categories).values({ ...fields, slug });
  }
  await logAudit(db, admin.name, "category", id, `${fields.name} kategorisi kaydedildi`);
  revalidatePath("/", "layout");
  return null;
}

export async function deleteCategoryAction(id: number): Promise<string | null> {
  const admin = await requireAdmin("products");
  if (!Number.isSafeInteger(id)) return "Kategori bulunamadı.";
  const [{ used }] = await db.select({ used: sql<number>`count(*)::int` }).from(products).where(eq(products.categoryId, id));
  if (used > 0) return `Bu kategoride ${used} ürün var. Önce ürünleri taşı.`;
  const [child] = await db.select({ id: categories.id }).from(categories).where(eq(categories.parentId, id)).limit(1);
  if (child) return "Önce alt kategorileri sil.";
  await db.delete(categories).where(eq(categories.id, id));
  await logAudit(db, admin.name, "category", id, "Kategori silindi");
  revalidatePath("/", "layout");
  return null;
}

// ---------- Bildirim ----------

export async function markNotificationsRead() {
  await requireAdmin();
  await db.update(notifications).set({ readAt: new Date() }).where(isNull(notifications.readAt));
  revalidatePath("/admin", "layout");
}

// ---------- Yönlendirme ----------

// Tek "/" ile başlar; "//" veya "/\" başka siteye yönlendirir, kabul edilmez.
const path = z.string().trim().regex(/^\/(?![/\\])[^\s\\]*$/, "Adres / ile başlamalı, boşluk içermemeli.").max(300);

export async function saveRedirectAction(from: string, to: string): Promise<string | null> {
  const admin = await requireAdmin("settings");
  const parsed = z.object({ from: path, to: path }).safeParse({ from, to });
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Adres geçersiz.";
  if (parsed.data.from === parsed.data.to) return "Kaynak ve hedef aynı olamaz.";
  await db
    .insert(redirects)
    .values({ fromPath: parsed.data.from, toPath: parsed.data.to })
    .onConflictDoUpdate({ target: redirects.fromPath, set: { toPath: parsed.data.to } });
  await logAudit(db, admin.name, "redirect", null, `${parsed.data.from} -> ${parsed.data.to}`);
  revalidatePath("/admin/ayarlar");
  return null;
}

export async function deleteRedirectAction(id: number) {
  await requireAdmin("settings");
  if (Number.isSafeInteger(id)) await db.delete(redirects).where(eq(redirects.id, id));
  revalidatePath("/admin/ayarlar");
}

export async function listRedirects() {
  await requireAdmin("settings");
  return db.select().from(redirects).orderBy(asc(redirects.fromPath));
}
