import { eq, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "@/db/schema";
import { customers, pointsLedger } from "@/db/schema";

// 1 puan = 1 TL. Bakiye kuruş olarak tutulur (yüzdelik kazanımlarda küsurat kaybolmasın diye).
export const KURUS_PER_POINT = 100;

type Tx = Pick<NodePgDatabase<typeof schema>, "insert" | "update">;

/** Cüzdan para biriminin adı: müşteri her yerde bu adı görür. 1 RemiPara = 1 TL. */
export const WALLET_NAME = "RemiPara";

/** Bakiyeyi ekranda gösterir: 1250 kuruş -> "12,5 RemiPara". */
export function formatPoints(kurus: number) {
  return `${(kurus / KURUS_PER_POINT).toLocaleString("tr-TR", { maximumFractionDigits: 2 })} ${WALLET_NAME}`;
}

export type EarnTier = { upToKurus: number | null; percent: number };
type LoyaltyRules = { earnPercent: number; signupPoints: number; firstOrderPoints: number; perOrderPoints: number; earnTiers: EarnTier[] };

const tl = (kurus: number) => (kurus / 100).toLocaleString("tr-TR", { minimumFractionDigits: kurus % 100 ? 2 : 0, maximumFractionDigits: 2 });

/** Tutarın düştüğü kademenin yüzdesi. Kademe yoksa tek oran (earnPercent) geçerlidir. */
export function earnPercentFor(baseKurus: number, loyalty: Pick<LoyaltyRules, "earnPercent" | "earnTiers">) {
  if (!loyalty.earnTiers.length) return loyalty.earnPercent;
  const sorted = [...loyalty.earnTiers].sort((a, b) => (a.upToKurus ?? Infinity) - (b.upToKurus ?? Infinity));
  return (sorted.find((tier) => tier.upToKurus === null || baseKurus <= tier.upToKurus) ?? sorted[sorted.length - 1]).percent;
}

/**
 * Bir siparişin kazandıracağı puan (kuruş). Taban, kargo hariç ödenen ürün tutarıdır; tutarın düştüğü
 * kademenin yüzdesi tutarın tamamına uygulanır. Teslimde yüklenen puan ile sepette/ürün sayfasında
 * gösterilen tahmin aynı formülden gelir.
 */
export function orderEarnKurus(baseKurus: number, loyalty: Pick<LoyaltyRules, "earnPercent" | "perOrderPoints" | "earnTiers">) {
  if (baseKurus <= 0) return 0;
  return Math.floor((baseKurus * earnPercentFor(baseKurus, loyalty)) / 100) + loyalty.perOrderPoints * KURUS_PER_POINT;
}

/** Kademeleri okunur metne çevirir: "999,90 TL'ye kadar %3, 1.000–2.999,90 TL %2, 3.000 TL ve üzeri %1". */
export function tierText(tiers: EarnTier[]) {
  const sorted = [...tiers].sort((a, b) => (a.upToKurus ?? Infinity) - (b.upToKurus ?? Infinity));
  let from = 0;
  return sorted
    .map((tier) => {
      const text =
        tier.upToKurus === null
          ? `${tl(from)} TL ve üzeri %${tier.percent}`
          : from === 0
            ? `${tl(tier.upToKurus)} TL'ye kadar %${tier.percent}`
            : `${tl(from)}–${tl(tier.upToKurus)} TL %${tier.percent}`;
      // 999,90 sınırından sonra 1.000 TL başlar; kuruşlu olmayan sınırda bir sonraki kuruş.
      from = (tier.upToKurus ?? 0) + (tier.upToKurus !== null && tier.upToKurus % 100 === 90 ? 10 : 1);
      return text;
    })
    .join(", ");
}

/** Müşteriye anlatılan kazanım kuralları; sıfır olan kalem yazılmaz. */
export function earnRules(loyalty: LoyaltyRules) {
  const percentText = loyalty.earnTiers.length ? `sepet tutarına göre RemiPara (${tierText(loyalty.earnTiers)})` : loyalty.earnPercent > 0 ? `tutarın %${loyalty.earnPercent}'i kadar RemiPara` : null;
  const perOrder = [loyalty.perOrderPoints > 0 ? `${loyalty.perOrderPoints} RemiPara` : null, percentText].filter(Boolean);
  return [
    loyalty.signupPoints > 0 ? `Üye olunca ${loyalty.signupPoints} RemiPara hediye.` : null,
    loyalty.firstOrderPoints > 0 ? `İlk alışverişine ek ${loyalty.firstOrderPoints} RemiPara.` : null,
    perOrder.length ? `Her alışverişte ${perOrder.join(" + ")}; sipariş teslim edilince yüklenir.` : null,
  ].filter((rule): rule is string => Boolean(rule));
}

/**
 * Puan yükler. Aynı olay (dedupeKey) iki kez işlenmez: kayıt yazılmadıysa bakiye de artmaz.
 * Böylece sipariş durumu iki kez "teslim edildi" yapılsa da puan bir kez verilir.
 */
export async function grantPoints(
  tx: Tx,
  input: { customerId: number; kurus: number; reason: string; dedupeKey: string; orderId?: number | null },
) {
  if (input.kurus <= 0) return false;
  const [row] = await tx
    .insert(pointsLedger)
    .values({ customerId: input.customerId, orderId: input.orderId ?? null, deltaKurus: input.kurus, reason: input.reason, dedupeKey: input.dedupeKey })
    .onConflictDoNothing({ target: pointsLedger.dedupeKey })
    .returning({ id: pointsLedger.id });
  if (!row) return false;
  await tx.update(customers).set({ pointsKurus: sql`${customers.pointsKurus} + ${input.kurus}` }).where(eq(customers.id, input.customerId));
  return true;
}
