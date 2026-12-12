// Müşteriye önerilen kuponlar. Yalnızca panelde "Müşteriye göster" işaretli olanlar ve
// o müşteriye özel tanımlananlar çıkar; influencer kodu hiçbir zaman önerilmez.
import { and, desc, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { coupons, promotions } from "@/db/schema";
import { buildQuote } from "./checkout/quote";
import { resolveCoupon, type CouponContext } from "./promotions/load";

export type OfferedCoupon = {
  code: string;
  title: string;
  description: string;
  // Bu sepette gerçekten kazandırdığı tutar; kargo indirimi dahil.
  savingKurus: number;
  // Koşul tutmuyorsa nedeni; kupon yine görünür, müşteri ne kadar kaldığını bilir.
  problem: string | null;
};

const OUT_OF_SCOPE = "Sepetindeki ürünler bu indirim kapsamında değil.";
const MAX_CANDIDATES = 8;

export async function offeredCoupons(items: { variantId: number; quantity: number }[], context: CouponContext): Promise<OfferedCoupon[]> {
  if (items.length === 0) return [];
  const now = new Date();
  const candidates = await db
    .select({ code: coupons.code, title: promotions.name, description: promotions.description })
    .from(coupons)
    .innerJoin(promotions, eq(promotions.id, coupons.promotionId))
    .where(
      and(
        eq(coupons.isActive, true),
        eq(promotions.isActive, true),
        eq(promotions.kind, "coupon"),
        isNull(coupons.influencerId),
        or(isNull(promotions.startsAt), lte(promotions.startsAt, now)),
        or(isNull(promotions.endsAt), gt(promotions.endsAt, now)),
        or(isNull(coupons.usageLimit), sql`${coupons.usedCount} < ${coupons.usageLimit}`),
        context.customerId
          ? or(eq(coupons.customerId, context.customerId), and(isNull(coupons.customerId), eq(coupons.showToCustomers, true)))
          : and(isNull(coupons.customerId), eq(coupons.showToCustomers, true)),
      ),
    )
    .orderBy(desc(coupons.createdAt), desc(coupons.id))
    .limit(MAX_CANDIDATES);
  if (candidates.length === 0) return [];

  const base = await buildQuote(items, null, context);
  const offers: OfferedCoupon[] = [];
  for (const candidate of candidates) {
    // Kişiye bağlı kural (ilk sipariş, kullanım hakkı, grup) tutmuyorsa hiç gösterilmez.
    const { problem } = await resolveCoupon(candidate.code, context);
    if (problem) continue;
    const quote = await buildQuote(items, candidate.code, context);
    if (quote.couponCode) {
      const savingKurus = base.totalKurus - quote.totalKurus;
      if (savingKurus > 0) offers.push({ ...candidate, savingKurus, problem: null });
    } else if (quote.couponProblem && quote.couponProblem !== OUT_OF_SCOPE) {
      offers.push({ ...candidate, savingKurus: 0, problem: quote.couponProblem });
    }
  }
  return offers.sort((a, b) => b.savingKurus - a.savingKurus).slice(0, 4);
}
