import { eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { StorefrontForm } from "@/components/admin/storefront-form";
import { db } from "@/db";
import { coupons, wheelSpins } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { getStorefront } from "@/lib/storefront";
import { SectionReport } from "@/components/admin/section-report";
import { sectionReport } from "@/lib/home-sections";

export const metadata: Metadata = { title: "Vitrin" };

/** Çarkta hangi ödül kaç kez çıktı ve kaçı siparişte kullanıldı: oranların bizi ne kadar tuttuğu buradan izlenir. */
async function wheelStats() {
  return db
    .select({ prizeId: wheelSpins.prizeId, spins: sql<number>`count(*)::int`, used: sql<number>`count(*) filter (where ${coupons.usedCount} > 0)::int` })
    .from(wheelSpins)
    .leftJoin(coupons, eq(coupons.id, wheelSpins.couponId))
    .groupBy(wheelSpins.prizeId);
}

export default async function StorefrontPage() {
  await requireAdmin("settings");
  return (
    <>
      <h1 className="font-display text-3xl font-semibold">Vitrin</h1>
      <p className="mt-0.5 mb-5 text-[15px] text-muted">Müşterinin ana sayfada gördüğü her şey: duyuru, banner, bilgi kutuları, çark ve maskot Remi. Kaydedince sitede hemen görünür.</p>
      <SectionReport rows={await sectionReport(30)} />
      <StorefrontForm initial={await getStorefront()} wheelStats={await wheelStats()} />
    </>
  );
}
