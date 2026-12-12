import { asc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InfluencerReport } from "@/components/influencer-report";
import { Logo } from "@/components/store-header";
import { db } from "@/db";
import { coupons, influencers } from "@/db/schema";
import { commissionLines, paidTotals, summarize } from "@/lib/influencers";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Satışlarım", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** Influencerın kendi rakamları. Gizli bağlantıyla açılır, salt okunur, müşteri bilgisi yok. */
export default async function PartnerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-f0-9]{32,64}$/.test(token)) notFound();
  const [influencer] = await db.select().from(influencers).where(eq(influencers.portalToken, token)).limit(1);
  if (!influencer) notFound();

  const [lines, paid, codes] = await Promise.all([
    commissionLines([influencer.id]),
    paidTotals([influencer.id]),
    db.select({ code: coupons.code }).from(coupons).where(eq(coupons.influencerId, influencer.id)).orderBy(asc(coupons.code)),
  ]);

  return (
    <main className="mx-auto max-w-[1100px] px-4 py-6">
      <Logo />
      <h1 className="mt-5 text-3xl font-medium">Merhaba {influencer.name}</h1>
      <p className="mt-1 text-[15px] text-muted">
        Komisyon oranın %{(influencer.commissionBps / 100).toString().replace(".", ",")}.
        {codes.length > 0 && ` Kodların: ${codes.map((row) => row.code).join(", ")}.`}
      </p>
      <div className="mt-4"><InfluencerReport lines={lines} summary={summarize(lines, paid.get(influencer.id) ?? 0)} /></div>
    </main>
  );
}
