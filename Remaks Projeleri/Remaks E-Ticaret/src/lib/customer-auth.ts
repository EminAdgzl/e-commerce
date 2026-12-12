import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { cache } from "react";
import { promisify } from "node:util";
import { db } from "@/db";
import { customers, customerSessions, loginAttempts, passwordResetTokens } from "@/db/schema";
import { flushEmailOutbox, queueEmail } from "@/lib/mail";
import { attachReferral } from "@/lib/rewards";
import { grantPoints, KURUS_PER_POINT } from "@/lib/points";
import { getSiteSettings } from "@/lib/settings";
import { clientIp, sameSitePath, secureCookies, siteUrl } from "@/lib/site-url";

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

const COOKIE = "remaks_oturum";
const SESSION_DAYS = 30;
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;
// Aynı adresten tüm hesaplara yapılan hatalı deneme sınırı (şifre deneme taraması).
const MAX_FAILURES_PER_IP = 30;
const MAX_FAILURES_PER_ACCOUNT = 100;
// Aynı hesaba art arda şifre yenileme e-postası gönderilmez.
const RESET_COOLDOWN_MS = 2 * 60 * 1000;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** Davet bağlantısından gelen kod bu çerezde 30 gün tutulur. */
export const REFERRAL_COOKIE = "remaks-davet";

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [, salt, hash] = stored.split("$");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = await scrypt(password, Buffer.from(salt, "base64"), expected.length);
  return timingSafeEqual(actual, expected);
}

// Olmayan hesapta da aynı sürede cevap vermek için.
const DUMMY_HASH = hashPassword(randomBytes(16).toString("hex"));

async function createSession(customerId: number) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await db.insert(customerSessions).values({ tokenHash: sha256(token), customerId, expiresAt });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(),
    path: "/",
    expires: expiresAt,
  });
}

/** Aynı istekte tekrar tekrar sorgu atmamak için önbelleklidir. */
export const getCurrentCustomer = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({
      id: customers.id,
      email: customers.email,
      firstName: customers.firstName,
      lastName: customers.lastName,
      phone: customers.phone,
      marketingConsentAt: customers.marketingConsentAt,
      pointsKurus: customers.pointsKurus,
    })
    .from(customerSessions)
    .innerJoin(customers, eq(customers.id, customerSessions.customerId))
    .where(and(eq(customerSessions.tokenHash, sha256(token)), gt(customerSessions.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
});

export async function requireCustomer(returnTo: string) {
  const customer = await getCurrentCustomer();
  if (!customer) redirect(`/giris?sonra=${encodeURIComponent(returnTo)}`);
  return customer;
}

/** Açık yönlendirmeyi engeller: yalnızca site içi yollar kabul edilir. */
export function safeReturnPath(value: unknown, fallback = "/hesabim") {
  return sameSitePath(value, fallback);
}

/**
 * Hatalı giriş sayacı hesap + adres çiftine göre tutulur: başkası hesabını kendi adresinden
 * kilitleyemez. Ayrıca tek adresten çok hesaba deneme (tarama) ayrıca sınırlanır.
 */
export async function loginGuard(prefix: string, account: string) {
  const ip = clientIp(await headers()) ?? "bilinmiyor";
  const ipHash = sha256(ip);
  const accountKey = `${prefix}:${sha256(account)}:${ipHash}`;
  const ipKey = `${prefix}-adres:${ipHash}`;
  // Adres başlığı taklit edilse bile tek hesaba sınırsız deneme yapılamaz; eşik yüksek
  // tutulur ki tek bir saldırgan hesabı kolayca kilitleyemesin.
  const globalKey = `${prefix}-hesap:${sha256(account)}`;
  return {
    locked: async () =>
      (await isLoginLocked(accountKey)) || (await isLoginLocked(ipKey, MAX_FAILURES_PER_IP)) || (await isLoginLocked(globalKey, MAX_FAILURES_PER_ACCOUNT)),
    failed: async () => {
      await recordLoginFailure(accountKey);
      await recordLoginFailure(ipKey);
      await recordLoginFailure(globalKey);
    },
    succeeded: () => clearLoginFailures(accountKey),
  };
}

export type RegisterInput = {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  marketingConsent: boolean;
};

export async function registerCustomer(input: RegisterInput): Promise<string | null> {
  const email = normalizeEmail(input.email);
  const passwordHash = await hashPassword(input.password);
  const [created] = await db
    .insert(customers)
    .values({
      email,
      passwordHash,
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone,
      marketingConsentAt: input.marketingConsent ? new Date() : null,
    })
    .onConflictDoNothing({ target: customers.email })
    .returning({ id: customers.id });
  if (!created) return "Bu e-posta ile bir hesap var. Giriş yapmayı veya şifreni yenilemeyi dene.";
  const site = await getSiteSettings();
  if (site.loyalty.enabled && site.loyalty.signupPoints > 0) {
    await grantPoints(db, { customerId: created.id, kurus: site.loyalty.signupPoints * KURUS_PER_POINT, reason: "Üyelik hoş geldin hediyesi", dedupeKey: `signup:${created.id}` });
  }
  // Davet bağlantısıyla geldiyse (çerez) davet eden kaydedilir.
  await attachReferral(created.id, (await cookies()).get(REFERRAL_COOKIE)?.value);
  await createSession(created.id);
  return null;
}

export async function isLoginLocked(key: string, maxFailures = MAX_FAILURES) {
  const [row] = await db.select().from(loginAttempts).where(eq(loginAttempts.key, key)).limit(1);
  return Boolean(row && row.failures >= maxFailures && Date.now() - row.windowStart.getTime() < FAILURE_WINDOW_MS);
}

export async function recordLoginFailure(key: string) {
  const windowExpired = new Date(Date.now() - FAILURE_WINDOW_MS);
  await db
    .insert(loginAttempts)
    .values({ key, failures: 1 })
    .onConflictDoUpdate({
      target: loginAttempts.key,
      set: {
        failures: sql`case when ${loginAttempts.windowStart} < ${windowExpired.toISOString()}::timestamptz then 1 else ${loginAttempts.failures} + 1 end`,
        windowStart: sql`case when ${loginAttempts.windowStart} < ${windowExpired.toISOString()}::timestamptz then now() else ${loginAttempts.windowStart} end`,
      },
    });
}

export async function clearLoginFailures(key: string) {
  await db.delete(loginAttempts).where(eq(loginAttempts.key, key));
}

export async function loginCustomer(rawEmail: string, password: string): Promise<string | null> {
  const email = normalizeEmail(rawEmail);
  const guard = await loginGuard("musteri", email);
  if (await guard.locked()) return "Çok fazla hatalı deneme yapıldı. 15 dakika sonra tekrar dene.";

  const [customer] = await db.select().from(customers).where(eq(customers.email, email)).limit(1);
  const valid = await verifyPassword(password, customer?.passwordHash ?? (await DUMMY_HASH));
  if (!customer || !valid) {
    await guard.failed();
    return "E-posta veya şifre yanlış.";
  }
  await guard.succeeded();
  await createSession(customer.id);
  return null;
}

export async function logoutCustomer() {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (token) await db.delete(customerSessions).where(eq(customerSessions.tokenHash, sha256(token)));
  store.delete(COOKIE);
}

/**
 * Hesap var mı yok mu belli etmez; link yalnızca kayıtlı e-postaya gider.
 * Bağlantının adresi istekten değil APP_URL'den gelir: sahte Host başlığıyla link başka siteye yönlendirilemez.
 */
export async function requestPasswordReset(rawEmail: string) {
  const email = normalizeEmail(rawEmail);
  const [customer] = await db.select({ id: customers.id }).from(customers).where(eq(customers.email, email)).limit(1);
  if (!customer) return;
  const token = randomBytes(32).toString("base64url");
  await db.transaction(async (tx) => {
    // Son birkaç dakikada link gönderildiyse yenisi gönderilmez (posta kutusu doldurma engeli).
    const [recent] = await tx
      .select({ tokenHash: passwordResetTokens.tokenHash })
      .from(passwordResetTokens)
      .where(and(eq(passwordResetTokens.customerId, customer.id), gt(passwordResetTokens.expiresAt, new Date(Date.now() + RESET_TTL_MS - RESET_COOLDOWN_MS))))
      .limit(1);
    if (recent) return;
    // Yeni link eskilerini geçersiz kılar.
    await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.customerId, customer.id), isNull(passwordResetTokens.usedAt)));
    await tx.insert(passwordResetTokens).values({
      tokenHash: sha256(token),
      customerId: customer.id,
      expiresAt: new Date(Date.now() + RESET_TTL_MS),
    });
    await queueEmail(
      tx,
      `password-reset:${sha256(token)}`,
      email,
      "Remaks şifre yenileme",
      `Şifreni yenilemek için bir saat içinde bu bağlantıyı aç:\n${siteUrl()}/sifre-yenile?t=${token}`,
    );
  });
  await flushEmailOutbox();
}

export async function resetPassword(token: string, password: string): Promise<string | null> {
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(passwordResetTokens.tokenHash, sha256(token)),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, new Date()),
        ),
      )
      .returning({ customerId: passwordResetTokens.customerId });
    if (!claimed) return "Bu bağlantı geçersiz veya süresi dolmuş. Yeni bağlantı iste.";
    await tx.update(customers).set({ passwordHash }).where(eq(customers.id, claimed.customerId));
    // Kalan diğer yenileme linkleri de geçersiz olur.
    await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.customerId, claimed.customerId), isNull(passwordResetTokens.usedAt)));
    // Şifre değişince açık oturumlar kapanır.
    await tx.delete(customerSessions).where(eq(customerSessions.customerId, claimed.customerId));
    return null;
  });
}

export async function changePassword(customerId: number, current: string, next: string): Promise<string | null> {
  const [customer] = await db.select().from(customers).where(eq(customers.id, customerId)).limit(1);
  if (!customer || !(await verifyPassword(current, customer.passwordHash))) return "Mevcut şifren yanlış.";
  await db.update(customers).set({ passwordHash: await hashPassword(next) }).where(eq(customers.id, customerId));
  await db.delete(customerSessions).where(eq(customerSessions.customerId, customerId));
  await createSession(customerId);
  return null;
}
