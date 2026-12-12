"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { coupons, influencers, promotions } from "@/db/schema";
import { logAudit } from "@/lib/activity";
import { requireAdmin } from "@/lib/auth";
import { newPortalToken, recordPayout } from "@/lib/influencers";
import { parseTlToKurus } from "@/lib/money";
import { normalizeCode } from "@/lib/text";

const id = z.number().int().positive().max(2_147_483_647);
const COUPON_CODE = /^[A-Z0-9-]{3,40}$/;

function parsePercent(value: string) {
  const percent = Number(value.trim().replace(",", "."));
  return Number.isFinite(percent) && percent >= 0 && percent <= 100 ? Math.round(percent * 100) : null;
}

const refresh = (influencerId?: number) => {
  revalidatePath("/admin/influencerlar");
  if (influencerId) revalidatePath(`/admin/influencerlar/${influencerId}`);
};

export async function saveInfluencerAction(input: { id: number | null; name: string; contact: string; percent: string; isActive: boolean }): Promise<string | null> {
  const admin = await requireAdmin("promotions");
  const fields = z.object({ name: z.string().trim().min(2, "Ad en az 2 karakter olmalı.").max(100), contact: z.string().trim().max(200) }).safeParse(input);
  if (!fields.success) return fields.error.issues[0].message;
  const commissionBps = parsePercent(input.percent);
  if (commissionBps === null) return "Komisyon 0 ile 100 arasında olmalı. Örnek: 7,5";

  if (input.id) {
    if (!id.safeParse(input.id).success) return "Influencer bulunamadı.";
    await db.update(influencers).set({ ...fields.data, commissionBps, isActive: input.isActive }).where(eq(influencers.id, input.id));
    await logAudit(db, admin.name, "influencer", input.id, `Düzenlendi, komisyon %${commissionBps / 100}`);
    refresh(input.id);
    return null;
  }
  const [created] = await db.insert(influencers).values({ ...fields.data, commissionBps, portalToken: newPortalToken() }).returning({ id: influencers.id });
  redirect(`/admin/influencerlar/${created.id}`);
}

/** Bağlantı sızarsa yenilenir, eskisi anında çalışmaz olur. */
export async function rotatePortalAction(influencerId: number): Promise<void> {
  const admin = await requireAdmin("promotions");
  if (!id.safeParse(influencerId).success) return;
  await db.update(influencers).set({ portalToken: newPortalToken() }).where(eq(influencers.id, influencerId));
  await logAudit(db, admin.name, "influencer", influencerId, "Satış ekranı bağlantısı yenilendi");
  refresh(influencerId);
}

/** Kod varsa influencera bağlanır, yoksa seçilen kampanyada açılır. */
export async function attachCouponAction(influencerId: number, promotionId: number | null, rawCode: string): Promise<string | null> {
  await requireAdmin("promotions");
  if (!id.safeParse(influencerId).success) return "Influencer bulunamadı.";
  const code = normalizeCode(rawCode);
  if (!COUPON_CODE.test(code)) return "Kod 3-40 karakter olmalı; harf, rakam ve tire kullan.";

  const [existing] = await db.select().from(coupons).where(eq(coupons.code, code)).limit(1);
  if (existing) {
    if (existing.influencerId && existing.influencerId !== influencerId) return "Bu kod başka bir influencera bağlı.";
    await db.update(coupons).set({ influencerId }).where(eq(coupons.id, existing.id));
  } else {
    if (!promotionId) return "Bu kod yok. Yeni kod açmak için kampanya seç.";
    const [promotion] = await db.select({ kind: promotions.kind }).from(promotions).where(eq(promotions.id, promotionId)).limit(1);
    if (promotion?.kind !== "coupon") return "Seçilen kampanya kuponlu olmalı.";
    await db.insert(coupons).values({ promotionId, code, influencerId });
  }
  refresh(influencerId);
  return null;
}

/** Bağ kalkar; geçmiş siparişlerin komisyonu kaydında kalır. */
export async function detachCouponAction(influencerId: number, couponId: number): Promise<void> {
  await requireAdmin("promotions");
  if (!id.safeParse(couponId).success) return;
  await db.update(coupons).set({ influencerId: null }).where(eq(coupons.id, couponId));
  refresh(influencerId);
}

export async function payoutAction(influencerId: number, amount: string, note: string): Promise<string | null> {
  const admin = await requireAdmin("promotions");
  if (!id.safeParse(influencerId).success) return "Influencer bulunamadı.";
  const kurus = parseTlToKurus(amount);
  if (!kurus) return "Tutar geçersiz. Örnek: 1.250,50";
  const error = await recordPayout(influencerId, kurus, note.trim().slice(0, 300), admin.name);
  refresh(influencerId);
  return error;
}
