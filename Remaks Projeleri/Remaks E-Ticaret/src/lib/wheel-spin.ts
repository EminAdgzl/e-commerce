// Çarkı çevirme: ödülü sunucu seçer, kişiye özel tek kullanımlık kupon açar, kaydı tutar.
import { createHash, randomInt } from "node:crypto";
import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { coupons, promotions, walletGifts, wheelSpins } from "@/db/schema";
import { giftExpiry } from "./gift-lots";
import { grantPoints } from "./points";
import { getStorefront } from "./storefront";
import { pickPrize, prizeTerms, wheelTotalWeight, type WheelPrize } from "./wheel";

const DAY = 24 * 60 * 60 * 1000;
// Aynı ağdan günde en fazla bu kadar çevirme: e-posta uydurarak kupon toplanmasın.
export const SPINS_PER_IP_PER_DAY = 5;
// Karışan harfler (O-0, I-1) kodda kullanılmaz.
const CODE_ALPHABET = "ABCDEFGHJKLMNPRSTUVYZ23456789";

// Bir üye bu kadar sürede bir çevirebilir.
export const SPIN_COOLDOWN_MS = DAY;

export type SpinResult =
  | { ok: true; already: boolean; prizeId: string; label: string; terms: string; code: string | null; expiresAt: string | null; used: boolean; nextSpinAt: string; wallet: boolean }
  | { ok: false; error: string; status: number };

export function hashIp(ip: string | null) {
  return createHash("sha256").update(`remaks-cark:${ip ?? "bilinmiyor"}`).digest("hex").slice(0, 32);
}

function newCode() {
  return `CARK-${Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("")}`;
}

/** Üyenin son 24 saat içindeki çevirmesi (varsa): ödülü ve bir sonraki çevirme zamanı yeniden gösterilir. */
export async function recentSpin(customerId: number, conn: Pick<typeof db, "select"> = db): Promise<SpinResult | null> {
  const [row] = await conn
    .select({ spin: wheelSpins, code: coupons.code, usedCount: coupons.usedCount, endsAt: promotions.endsAt, description: promotions.description })
    .from(wheelSpins)
    .leftJoin(coupons, eq(coupons.id, wheelSpins.couponId))
    .leftJoin(promotions, eq(promotions.id, coupons.promotionId))
    .where(and(eq(wheelSpins.customerId, customerId), gte(wheelSpins.createdAt, new Date(Date.now() - SPIN_COOLDOWN_MS))))
    .orderBy(desc(wheelSpins.createdAt))
    .limit(1);
  if (!row) return null;
  return {
    ok: true,
    already: true,
    prizeId: row.spin.prizeId,
    label: row.spin.prizeLabel,
    terms: row.description ?? "",
    code: row.code,
    expiresAt: row.endsAt?.toISOString() ?? null,
    used: (row.usedCount ?? 0) > 0,
    nextSpinAt: new Date(row.spin.createdAt.getTime() + SPIN_COOLDOWN_MS).toISOString(),
    // Kuponsuz çevirme: ödül RemiPara olarak cüzdana yüklenmiştir.
    wallet: row.spin.couponId === null,
  };
}

export async function spinWheel(input: { customerId: number; email: string; ip: string | null }): Promise<SpinResult> {
  const { wheel } = await getStorefront();
  if (!wheel.enabled) return { ok: false, error: "Çark şu an kapalı.", status: 404 };
  const email = input.email.trim().toLocaleLowerCase("tr");

  // Son 24 saatte çevirdiyse yeni ödül yok, o ödül ve bir sonraki çevirme zamanı gösterilir.
  const before = await recentSpin(input.customerId);
  if (before) return before;

  const ipHash = hashIp(input.ip);
  const [recent] = await db
    .select({ n: count() })
    .from(wheelSpins)
    .where(and(eq(wheelSpins.ipHash, ipHash), gte(wheelSpins.createdAt, new Date(Date.now() - DAY))));
  if (recent.n >= SPINS_PER_IP_PER_DAY) return { ok: false, error: "Bu bağlantıdan bugün çok fazla çevrildi. Yarın tekrar dene.", status: 429 };

  const prize: WheelPrize = pickPrize(wheel.prizes, randomInt(wheelTotalWeight(wheel.prizes)));
  const endsAt = new Date(Date.now() + wheel.validityDays * DAY);
  const terms = prizeTerms(prize);

  const result = await db.transaction(async (tx) => {
    // Üye başına kilit: aynı anda iki istek gelse de yalnızca biri çevirir, diğeri onun sonucunu görür.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`cark:${input.customerId}`}))`);
    if (await recentSpin(input.customerId, tx)) return null;
    const [spin] = await tx
      .insert(wheelSpins)
      .values({ email, customerId: input.customerId, ipHash, prizeId: prize.id, prizeLabel: prize.label })
      .returning({ id: wheelSpins.id, createdAt: wheelSpins.createdAt });

    // RemiPara ödülü: kupon açılmaz, tutar doğrudan cüzdana yüklenir (aynı çevirme iki kez yüklenmez).
    if (prize.kind === "wallet") {
      await grantPoints(tx, { customerId: input.customerId, kurus: prize.value, reason: `Çark ödülü: ${prize.label}`, dedupeKey: `wheel:${spin.id}` });
      await tx.insert(walletGifts).values({ customerId: input.customerId, amountKurus: prize.value, remainingKurus: prize.value, expiresAt: giftExpiry(), message: "Çarktan kazandın", source: "wheel", seenAt: new Date() });
      return { code: null, at: spin.createdAt };
    }

    const [promotion] = await tx
      .insert(promotions)
      .values({
        name: prize.kind === "gift" ? `Hediye: ${prize.label}` : `Çark ödülü: ${prize.label}`,
        description: terms,
        kind: "coupon",
        discountType: prize.kind,
        value: prize.kind === "percent" || prize.kind === "fixed" ? prize.value : 0,
        maxDiscountKurus: prize.kind === "percent" ? prize.maxDiscountKurus : null,
        minCartKurus: prize.minCartKurus,
        stackable: false,
        endsAt,
      })
      .returning({ id: promotions.id });

    let code = "";
    for (let attempt = 0; attempt < 5 && !code; attempt++) {
      const candidate = newCode();
      const [created] = await tx
        .insert(coupons)
        .values({ promotionId: promotion.id, code: candidate, usageLimit: 1, perCustomerLimit: 1, customerId: input.customerId })
        .onConflictDoNothing({ target: coupons.code })
        .returning({ id: coupons.id });
      if (created) {
        code = candidate;
        await tx.update(wheelSpins).set({ couponId: created.id }).where(eq(wheelSpins.id, spin.id));
      }
    }
    if (!code) throw new Error("Çark kuponu için kod üretilemedi");
    return { code: code as string | null, at: spin.createdAt };
  });

  if (result === null) return (await recentSpin(input.customerId)) ?? { ok: false, error: "Çark çevrilemedi. Tekrar dene.", status: 409 };
  const wallet = prize.kind === "wallet";
  return { ok: true, already: false, prizeId: prize.id, label: prize.label, terms, code: result.code, expiresAt: wallet ? null : endsAt.toISOString(), used: false, nextSpinAt: new Date(result.at.getTime() + SPIN_COOLDOWN_MS).toISOString(), wallet };
}
