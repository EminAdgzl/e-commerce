import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AttachCouponForm, DetachCouponButton, InfluencerForm, PayoutForm, PortalLink } from "@/components/admin/influencer-forms";
import { InfluencerReport } from "@/components/influencer-report";
import { db } from "@/db";
import { coupons, influencerPayouts, influencers, promotions } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { commissionLines, summarize } from "@/lib/influencers";
import { formatTry } from "@/lib/money";
import { siteUrl } from "@/lib/site-url";

export const metadata: Metadata = { title: "Influencer" };

export default async function InfluencerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin("promotions");
  const id = Number.parseInt((await params).id, 10);
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647) notFound();
  const [influencer] = await db.select().from(influencers).where(eq(influencers.id, id)).limit(1);
  if (!influencer) notFound();

  const [lines, payouts, codes, campaigns] = await Promise.all([
    commissionLines([id]),
    db.select().from(influencerPayouts).where(eq(influencerPayouts.influencerId, id)).orderBy(desc(influencerPayouts.id)),
    db.select({ id: coupons.id, code: coupons.code, usedCount: coupons.usedCount, campaign: promotions.name }).from(coupons).innerJoin(promotions, eq(promotions.id, coupons.promotionId)).where(eq(coupons.influencerId, id)).orderBy(asc(coupons.code)),
    db.select({ id: promotions.id, name: promotions.name }).from(promotions).where(and(eq(promotions.kind, "coupon"), eq(promotions.isActive, true), sql`${promotions.customerGroupId} is null`)).orderBy(asc(promotions.name)),
  ]);
  const paid = payouts.reduce((sum, payout) => sum + payout.amountKurus, 0);

  return (
    <>
      <Link href="/admin/influencerlar" className="text-sm underline">Influencerlara dön</Link>
      <h1 className="mb-4 font-display text-3xl font-semibold">{influencer.name}</h1>

      <InfluencerReport lines={lines} summary={summarize(lines, paid)} />

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <section className="rounded-[20px] border border-line bg-white p-5">
            <h2 className="text-lg font-medium">Kupon kodları</h2>
            {codes.length > 0 && (
              <ul className="my-2 divide-y divide-line text-sm">
                {codes.map((code) => (
                  <li key={code.id} className="flex items-center justify-between gap-3 py-2">
                    <span><span className="price font-medium">{code.code}</span><span className="block text-[13px] text-muted">{code.campaign}, {code.usedCount} kullanım</span></span>
                    <DetachCouponButton influencerId={id} couponId={code.id} />
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3"><AttachCouponForm influencerId={id} campaigns={campaigns} /></div>
          </section>

          <section className="rounded-[20px] border border-line bg-white p-5">
            <h2 className="mb-3 text-lg font-medium">Ödemeler</h2>
            <PayoutForm influencerId={id} />
            {payouts.length > 0 && (
              <ul className="mt-3 divide-y divide-line text-[13px]">
                {payouts.map((payout) => (
                  <li key={payout.id} className="flex flex-wrap justify-between gap-x-4 py-2">
                    <span>{payout.note || "Ödeme"}<span className="text-muted">, {payout.createdBy}, {payout.createdAt.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</span></span>
                    <span className="price font-medium">{formatTry(payout.amountKurus)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="space-y-4">
          <InfluencerForm
            key={`${influencer.name}-${influencer.commissionBps}-${influencer.isActive}`}
            value={{ id, name: influencer.name, contact: influencer.contact, percent: String(influencer.commissionBps / 100).replace(".", ","), isActive: influencer.isActive }}
          />
          <section className="rounded-[20px] border border-line bg-white p-5">
            <h2 className="text-lg font-medium">Satış ekranı</h2>
            <p className="mt-1 text-[13px] text-muted">Bu bağlantıyla kendi satışını ve komisyonunu görür, müşteri bilgilerini göremez. Şifre istemez; yalnızca kendisiyle paylaş.</p>
            <PortalLink key={influencer.portalToken} influencerId={id} url={`${siteUrl()}/ortak/${influencer.portalToken}`} />
          </section>
        </div>
      </div>
    </>
  );
}
