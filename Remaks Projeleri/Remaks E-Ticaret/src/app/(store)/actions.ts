"use server";

import { QTY_LIMIT } from "@/lib/quantity";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { addresses, customers } from "@/db/schema";
import {
  changePassword,
  getCurrentCustomer,
  loginCustomer,
  logoutCustomer,
  registerCustomer,
  requestPasswordReset,
  requireCustomer,
  resetPassword,
  safeReturnPath,
} from "@/lib/customer-auth";
import { placeOrder, type PlaceOrderResult } from "@/lib/orders/service";
import { clientIp, COUPON_BLOCKED, couponAttemptsBlocked, noteCouponResult } from "@/lib/promotions/attempts";
import { takeToken } from "@/lib/rate-limit";
import { cleanBirthDate } from "@/lib/rewards";
import { COUPON_NOT_FOUND } from "@/lib/promotions/load";

export type FormState = { error: string | null; done?: boolean };

const email = z.string().trim().email("Geçerli bir e-posta gir.").max(200);
const password = z.string().min(8, "Şifre en az 8 karakter olmalı.").max(200);
const phone = z.string().trim().regex(/^[+\d][\d\s()-]{9,19}$/, "Geçerli bir telefon gir. Örnek: 0532 123 45 67");
const name = (label: string) => z.string().trim().min(2, `${label} en az 2 karakter olmalı.`).max(100);

const field = (form: FormData, key: string) => String(form.get(key) ?? "");
const firstError = (error: z.ZodError) => error.issues[0]?.message ?? "Bilgileri kontrol et.";

export async function registerAction(_: FormState, form: FormData): Promise<FormState> {
  const parsed = z
    .object({ email, password, firstName: name("Ad"), lastName: name("Soyad") })
    .safeParse({
      email: field(form, "email"),
      password: field(form, "password"),
      firstName: field(form, "firstName"),
      lastName: field(form, "lastName"),
    });
  if (!parsed.success) return { error: firstError(parsed.error) };
  if (form.get("kvkk") !== "on") return { error: "Devam etmek için aydınlatma metnini onayla." };
  // Tek adresten toplu sahte hesap açmayı yavaşlatır (üyelik puanı, çark).
  if (!takeToken(`kayit:${clientIp(await headers()) ?? "bilinmiyor"}`, 5, 60 * 60 * 1000)) {
    return { error: "Bu bağlantıdan çok fazla hesap açıldı. Bir saat sonra tekrar dene." };
  }

  const error = await registerCustomer({
    ...parsed.data,
    phone: null,
    marketingConsent: form.get("marketing") === "on",
  });
  if (error) return { error };
  redirect(safeReturnPath(form.get("sonra")));
}

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  const error = await loginCustomer(field(form, "email"), field(form, "password"));
  if (error) return { error };
  revalidatePath("/", "layout");
  redirect(safeReturnPath(form.get("sonra")));
}

export async function logoutAction() {
  await logoutCustomer();
  revalidatePath("/", "layout");
  redirect("/");
}

export async function requestResetAction(_: FormState, form: FormData): Promise<FormState> {
  const parsed = email.safeParse(field(form, "email"));
  if (!parsed.success) return { error: firstError(parsed.error) };
  if (!takeToken(`sifre:${clientIp(await headers()) ?? "bilinmiyor"}`, 10, 60 * 60 * 1000)) {
    return { error: "Çok fazla istek yapıldı. Bir saat sonra tekrar dene." };
  }
  await requestPasswordReset(parsed.data);
  return { error: null, done: true };
}

export async function resetPasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const parsed = password.safeParse(field(form, "password"));
  if (!parsed.success) return { error: firstError(parsed.error) };
  const error = await resetPassword(field(form, "token"), parsed.data);
  if (error) return { error };
  // Oturumlar kapandı: üst menü de güncellensin.
  revalidatePath("/", "layout");
  redirect("/giris?yenilendi=1");
}

export async function updateProfileAction(_: FormState, form: FormData): Promise<FormState> {
  const customer = await requireCustomer("/hesabim/bilgilerim");
  const rawPhone = field(form, "phone").trim();
  const parsed = z
    .object({ firstName: name("Ad"), lastName: name("Soyad"), phone: phone.nullable() })
    .safeParse({ firstName: field(form, "firstName"), lastName: field(form, "lastName"), phone: rawPhone || null });
  if (!parsed.success) return { error: firstError(parsed.error) };

  const wantsMarketing = form.get("marketing") === "on";
  const rawBirth = field(form, "birthDate").trim();
  const birthDate = rawBirth ? cleanBirthDate(rawBirth) : null;
  if (rawBirth && !birthDate) return { error: "Doğum gününü kontrol et." };
  await db
    .update(customers)
    .set({
      ...parsed.data,
      birthDate,
      marketingConsentAt: wantsMarketing ? (customer.marketingConsentAt ?? new Date()) : null,
    })
    .where(eq(customers.id, customer.id));
  revalidatePath("/hesabim", "layout");
  return { error: null, done: true };
}

export async function changePasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const customer = await requireCustomer("/hesabim/bilgilerim");
  const parsed = password.safeParse(field(form, "next"));
  if (!parsed.success) return { error: firstError(parsed.error) };
  const error = await changePassword(customer.id, field(form, "current"), parsed.data);
  return error ? { error } : { error: null, done: true };
}

const addressSchema = z.object({
  title: z.string().trim().min(1, "Adres başlığı gir.").max(40),
  fullName: name("Ad soyad"),
  phone,
  city: z.string().trim().min(2, "İl gir.").max(60),
  district: z.string().trim().min(2, "İlçe gir.").max(60),
  line: z.string().trim().min(10, "Açık adresi mahalle, sokak ve numarayla yaz.").max(500),
});

export async function saveAddressAction(_: FormState, form: FormData): Promise<FormState> {
  const customer = await requireCustomer("/hesabim/adreslerim");
  const parsed = addressSchema.safeParse({
    title: field(form, "title"),
    fullName: field(form, "fullName"),
    phone: field(form, "phone"),
    city: field(form, "city"),
    district: field(form, "district"),
    line: field(form, "line"),
  });
  if (!parsed.success) return { error: firstError(parsed.error) };
  await db.insert(addresses).values({ ...parsed.data, customerId: customer.id });
  revalidatePath("/hesabim/adreslerim");
  return { error: null, done: true };
}

export async function deleteAddressAction(form: FormData) {
  const customer = await requireCustomer("/hesabim/adreslerim");
  const id = Number(form.get("id"));
  if (!Number.isSafeInteger(id)) return;
  // Müşteri kimliği koşulu: başkasının adresi silinemez.
  await db.delete(addresses).where(and(eq(addresses.id, id), eq(addresses.customerId, customer.id)));
  revalidatePath("/hesabim/adreslerim");
}

const checkoutSchema = z.object({
  checkoutKey: z.string().uuid(),
  cart: z
    .array(z.object({ variantId: z.number().int().positive().max(2_147_483_647), quantity: z.number().int().min(1).max(QTY_LIMIT) }))
    .min(1, "Sepetin boş.")
    .max(100),
  couponCode: z.string().max(60).nullable(),
  expectedTotalKurus: z.number().int().min(0),
  acceptedLegal: z.literal(true, { error: "Devam etmek için sözleşmeleri onayla." }),
  details: z.object({
    email,
    fullName: name("Ad soyad"),
    phone,
    city: z.string().trim().min(2, "İl gir.").max(60),
    district: z.string().trim().min(2, "İlçe gir.").max(60),
    addressLine: z.string().trim().min(10, "Açık adresi mahalle, sokak ve numarayla yaz.").max(500),
    note: z.string().trim().max(500),
    billingType: z.enum(["individual", "corporate"]),
    billingName: z.string().trim().max(160),
    billingTaxOffice: z.string().trim().max(80),
    billingTaxNumber: z.string().trim().max(11),
  }).superRefine((details, ctx) => {
    if (details.billingType !== "corporate") return;
    if (details.billingName.length < 2) ctx.addIssue({ code: "custom", message: "Firma ünvanını gir." });
    if (details.billingTaxOffice.length < 2) ctx.addIssue({ code: "custom", message: "Vergi dairesini gir." });
    if (!/^\d{10,11}$/.test(details.billingTaxNumber)) ctx.addIssue({ code: "custom", message: "Vergi numarası 10 veya 11 haneli olmalı." });
  }),
  paymentMethod: z.enum(["card", "bank_transfer"]),
  usePoints: z.boolean(),
  registryToken: z.string().max(64).nullish(),
});

/** Sipariş oluşturur ve ödeme adresini döner. Müşteri kimliği yalnızca oturumdan okunur. */
export async function placeOrderAction(input: unknown): Promise<PlaceOrderResult> {
  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
  const customer = await getCurrentCustomer();
  const { acceptedLegal: _accepted, ...data } = parsed.data;
  const ip = clientIp(await headers());
  if (data.couponCode?.trim() && (await couponAttemptsBlocked(ip))) return { ok: false, error: COUPON_BLOCKED };
  const result = await placeOrder({ ...data, customerId: customer?.id ?? null, clientIp: ip });
  if (data.couponCode?.trim() && !result.ok && result.error.includes(COUPON_NOT_FOUND)) await noteCouponResult(ip, COUPON_NOT_FOUND);
  return result;
}
