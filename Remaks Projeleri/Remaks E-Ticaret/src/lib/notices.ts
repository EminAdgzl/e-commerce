// Müşteriye ara ara gösterilen pencereler: hediye RemiPara ve kişiye özel kampanyalar.
// İlk kez hemen, sonra hediye/kampanya sürdükçe birkaç saatte bir; bitişe yaklaştıkça daha sık. "Gösterildi"
// yalnızca pencere kapatılınca yazılır: teknik bir aksilikle görünmezse sonraki girişte yine çıkar.
import { and, asc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { coupons, customerGroupMembers, customerNotices, promotions, walletGifts } from "@/db/schema";

const HOUR = 60 * 60 * 1000;

/**
 * Hatırlatma aralığı: müşteriyi bıktırmadan unutturmamak için bitişe kalan süreye göre.
 * Arada Remi kendi küçük balonuyla da hatırlatır (bkz. ShopMascot).
 */
export function noticeEvery(kind: "gift" | "campaign", expiresAt: Date | null, now = Date.now()) {
  const left = expiresAt ? expiresAt.getTime() - now : Infinity;
  if (kind === "gift") return left <= 24 * HOUR ? 2 * HOUR : 6 * HOUR;
  return left <= 24 * HOUR ? 3 * HOUR : 8 * HOUR;
}

/** Pencerede gösterilecek hediyeler: süresi dolmamış, kalanı olan; hiç gösterilmemiş ya da hatırlatma zamanı gelmiş. */
export async function dueGiftNotice(customerId: number) {
  const now = new Date();
  const lots = await db
    .select({ id: walletGifts.id, amountKurus: walletGifts.amountKurus, remainingKurus: walletGifts.remainingKurus, message: walletGifts.message, expiresAt: walletGifts.expiresAt, seenAt: walletGifts.seenAt, source: walletGifts.source })
    .from(walletGifts)
    .where(and(eq(walletGifts.customerId, customerId), isNull(walletGifts.expiredAt), gt(walletGifts.expiresAt, now), gt(walletGifts.remainingKurus, 0)))
    .orderBy(asc(walletGifts.expiresAt));
  if (!lots.length) return null;
  // Hiç görülmemiş bir hediye varsa hemen; yoksa en son gösterimden 24 saat geçtiyse hatırlatma.
  const fresh = lots.some((lot) => lot.seenAt === null && lot.source === "admin");
  const lastShown = Math.max(...lots.map((lot) => lot.seenAt?.getTime() ?? 0));
  if (!fresh && now.getTime() - lastShown < noticeEvery("gift", lots[0].expiresAt, now.getTime())) return null;
  return { reminder: !fresh, lots };
}

export async function markGiftNoticeShown(customerId: number) {
  await db
    .update(walletGifts)
    .set({ seenAt: new Date() })
    .where(and(eq(walletGifts.customerId, customerId), isNull(walletGifts.expiredAt), gt(walletGifts.remainingKurus, 0)));
}

export type PersonalCampaign = {
  key: string;
  promotionId: number;
  name: string;
  description: string;
  code: string | null;
  endsAt: string | null;
  automatic: boolean;
};

/**
 * Müşteriye özel, şu an geçerli kampanyalar: üyesi olduğu gruba tanımlı kampanyalar ve kişiye
 * tanımlı, kullanılmamış kuponlar (çark kuponu dahil).
 */
export async function personalCampaigns(customerId: number): Promise<PersonalCampaign[]> {
  const now = new Date();
  const live = and(eq(promotions.isActive, true), or(isNull(promotions.startsAt), lt(promotions.startsAt, now)), or(isNull(promotions.endsAt), gt(promotions.endsAt, now)));
  const groups = await db.select({ id: customerGroupMembers.groupId }).from(customerGroupMembers).where(eq(customerGroupMembers.customerId, customerId));
  const groupIds = groups.map((row) => row.id);

  const [groupPromos, ownCoupons] = await Promise.all([
    groupIds.length
      ? db
          .select({ promotion: promotions, code: sql<string | null>`(select c.code from coupons c where c.promotion_id = ${promotions.id} and c.is_active and c.customer_id is null order by c.id limit 1)` })
          .from(promotions)
          .where(and(live, inArray(promotions.customerGroupId, groupIds)))
      : Promise.resolve([]),
    db
      .select({ promotion: promotions, code: coupons.code })
      .from(coupons)
      .innerJoin(promotions, eq(promotions.id, coupons.promotionId))
      .where(and(live, eq(coupons.customerId, customerId), eq(coupons.isActive, true), sql`(${coupons.usageLimit} is null or ${coupons.usedCount} < ${coupons.usageLimit})`)),
  ]);

  const list: PersonalCampaign[] = [...groupPromos, ...ownCoupons].map(({ promotion, code }) => ({
    key: `kampanya:${promotion.id}`,
    promotionId: promotion.id,
    name: promotion.name,
    description: promotion.description,
    code: promotion.kind === "coupon" ? code : null,
    endsAt: promotion.endsAt?.toISOString() ?? null,
    automatic: promotion.kind === "automatic",
  }));
  // Aynı kampanya iki yoldan gelirse bir kez; bitişi yakın olan önce.
  const unique = [...new Map(list.map((item) => [item.key, item])).values()];
  return unique.sort((a, b) => (a.endsAt ?? "9999").localeCompare(b.endsAt ?? "9999")).slice(0, 4);
}

/** Pencerede gösterilmesi gereken kampanyalar: hiç gösterilmemiş ya da hatırlatma zamanı gelmiş olanlar. */
export async function dueCampaignNotice(customerId: number) {
  const campaigns = await personalCampaigns(customerId);
  if (!campaigns.length) return null;
  const shown = await db
    .select()
    .from(customerNotices)
    .where(and(eq(customerNotices.customerId, customerId), inArray(customerNotices.key, campaigns.map((c) => c.key))));
  const lastOf = new Map(shown.map((row) => [row.key, row.lastShownAt.getTime()]));
  const now = Date.now();
  const due = campaigns.filter((campaign) => now - (lastOf.get(campaign.key) ?? 0) >= noticeEvery("campaign", campaign.endsAt ? new Date(campaign.endsAt) : null, now));
  if (!due.length) return null;
  return { reminder: due.every((campaign) => lastOf.has(campaign.key)), campaigns: due };
}

export async function markCampaignNoticeShown(customerId: number, keys: string[]) {
  const clean = keys.filter((key) => /^kampanya:\d{1,10}$/.test(key)).slice(0, 10);
  for (const key of clean) {
    await db
      .insert(customerNotices)
      .values({ customerId, key })
      .onConflictDoUpdate({ target: [customerNotices.customerId, customerNotices.key], set: { lastShownAt: new Date(), timesShown: sql`${customerNotices.timesShown} + 1` } });
  }
}
