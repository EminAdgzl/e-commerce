import { eq, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cache } from "react";
import { db } from "@/db";
import { settings, staff } from "@/db/schema";
import { loginGuard, verifyPassword } from "./customer-auth";
import { secureCookies } from "./site-url";
import { can, type Permission, type StaffRole } from "./permissions";

const COOKIE = "remaks_admin";
const SESSION_SECONDS = 12 * 60 * 60;
const OWNER_ID = 0;

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error("SESSION_SECRET en az 32 karakter olmalı");
  return value;
}

function sign(payload: string) {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function safeEqual(a: string, b: string) {
  const hashA = createHash("sha256").update(a).digest();
  const hashB = createHash("sha256").update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

export type LoginResult = "ok" | "wrong" | "locked";

const OWNER_SESSION_KEY = "owner_session";

/**
 * Sahip oturumu sürümü: veritabanındaki sayaç + ADMIN_PASSWORD parmak izi.
 * Çıkış sayacı artırır, şifre değişince parmak izi değişir; ikisi de eski çerezleri geçersiz kılar.
 */
async function ownerVersion(): Promise<string> {
  const [row] = await db.select().from(settings).where(eq(settings.key, OWNER_SESSION_KEY)).limit(1);
  const counter = Number((row?.value as { version?: number } | undefined)?.version ?? 1);
  const fingerprint = createHash("sha256").update(`sahip:${process.env.ADMIN_PASSWORD ?? ""}`).digest("hex").slice(0, 12);
  return `${counter}-${fingerprint}`;
}

async function bumpOwnerVersion() {
  await db
    .insert(settings)
    .values({ key: OWNER_SESSION_KEY, value: { version: 2 } })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: sql`jsonb_build_object('version', coalesce((${settings.value}->>'version')::int, 1) + 1)`, updatedAt: new Date() },
    });
}

/** E-posta boşsa sahip girişi (ortam şifresi), doluysa personel hesabı. */
export async function loginAdmin(rawEmail: string, password: string): Promise<LoginResult> {
  const email = rawEmail.trim().toLowerCase();
  // Kilit hesap + adres çiftine göre: başka biri sahibi kendi adresinden kilitleyemez.
  const guard = await loginGuard("panel", email || "sahip");
  if (await guard.locked()) return "locked";

  if (!email) {
    const expected = process.env.ADMIN_PASSWORD;
    if (!expected) throw new Error("ADMIN_PASSWORD tanımlı değil");
    if (!safeEqual(password, expected)) {
      await guard.failed();
      return "wrong";
    }
    await guard.succeeded();
    await createSession(OWNER_ID, await ownerVersion());
    return "ok";
  }

  const [member] = await db.select().from(staff).where(eq(staff.email, email)).limit(1);
  if (!member || !member.isActive || !(await verifyPassword(password, member.passwordHash))) {
    await guard.failed();
    return "wrong";
  }
  await guard.succeeded();
  await db.update(staff).set({ lastLoginAt: new Date() }).where(eq(staff.id, member.id));
  await createSession(member.id, member.sessionVersion);
  return "ok";
}

async function createSession(id: number, version: number | string) {
  const payload = `${id}.${version}.${Math.floor(Date.now() / 1000) + SESSION_SECONDS}`;
  (await cookies()).set(COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(),
    path: "/",
    maxAge: SESSION_SECONDS,
  });
}

/** Çıkış, kullanıcının tüm cihazlardaki oturumlarını kapatır (kopyalanmış çerez de geçersiz olur). */
export async function destroySession() {
  const admin = await getAdmin();
  if (admin?.id === OWNER_ID) await bumpOwnerVersion();
  else if (admin) await db.update(staff).set({ sessionVersion: sql`${staff.sessionVersion} + 1` }).where(eq(staff.id, admin.id));
  (await cookies()).delete(COOKIE);
}

export type AdminUser = { id: number; name: string; role: StaffRole };

/** Personel kaydı her istekte okunur: kapatılan hesap anında düşer. */
export const getAdmin = cache(async (): Promise<AdminUser | null> => {
  const value = (await cookies()).get(COOKIE)?.value;
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const [id, version, expires, signature] = parts;
  if (!safeEqual(signature, sign(`${id}.${version}.${expires}`))) return null;
  if (Number(expires) <= Date.now() / 1000) return null;

  if (Number(id) === OWNER_ID) {
    if (!safeEqual(version, await ownerVersion())) return null;
    return { id: OWNER_ID, name: "Sahip", role: "owner" };
  }
  const [member] = await db.select().from(staff).where(eq(staff.id, Number(id))).limit(1);
  if (!member || !member.isActive || member.sessionVersion !== Number(version)) return null;
  return { id: member.id, name: member.name, role: member.role };
});

export async function isAdmin(permission?: Permission): Promise<boolean> {
  const admin = await getAdmin();
  return Boolean(admin && (!permission || can(admin.role, permission)));
}

/** Her panel sayfası ve sunucu işlemi bunu çağırır. */
export async function requireAdmin(permission?: Permission): Promise<AdminUser> {
  const admin = await getAdmin();
  if (!admin) redirect("/admin/giris");
  if (permission && !can(admin.role, permission)) redirect("/admin?yetki=yok");
  return admin;
}
