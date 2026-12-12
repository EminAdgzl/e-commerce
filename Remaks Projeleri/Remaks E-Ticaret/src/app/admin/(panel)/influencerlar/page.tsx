import type { Metadata } from "next";
import Link from "next/link";
import { InfluencerForm } from "@/components/admin/influencer-forms";
import { requireAdmin } from "@/lib/auth";
import { listInfluencersWithStats } from "@/lib/influencers";
import { formatTry } from "@/lib/money";

export const metadata: Metadata = { title: "Influencerlar" };

export default async function InfluencersPage() {
  await requireAdmin("promotions");
  const rows = await listInfluencersWithStats();
  return (
    <>
      <h1 className="font-display text-3xl font-semibold">Influencerlar</h1>
      <p className="mt-1 max-w-[70ch] text-[15px] text-muted">
        Influencer aç, kupon kodu bağla. Kodla gelen siparişlerden komisyon hesaplanır; cayma süresi dolunca kesinleşir.
      </p>
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="overflow-x-auto rounded-[20px] border border-line bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b border-line bg-paper text-left text-[13px] text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Influencer</th>
                <th className="px-4 py-2.5 text-right font-medium">Sipariş</th>
                <th className="px-4 py-2.5 text-right font-medium">Satış</th>
                <th className="px-4 py-2.5 text-right font-medium">Bekleyen</th>
                <th className="px-4 py-2.5 text-right font-medium">Ödenecek</th>
              </tr>
            </thead>
            <tbody className="price divide-y divide-line">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-2.5">
                    <Link href={`/admin/influencerlar/${row.id}`} className="font-medium hover:underline">{row.name}</Link>
                    <span className="block text-[13px] text-muted">%{(row.commissionBps / 100).toString().replace(".", ",")} komisyon{row.isActive ? "" : ", kapalı"}</span>
                  </td>
                  <td className="px-4 py-2.5 text-right">{row.summary.orders}</td>
                  <td className="px-4 py-2.5 text-right">{formatTry(row.summary.revenueKurus)}</td>
                  <td className="px-4 py-2.5 text-right">{formatTry(row.summary.pendingKurus)}</td>
                  <td className="px-4 py-2.5 text-right font-medium">{formatTry(row.summary.balanceKurus)}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={5} className="px-4 py-14 text-center text-muted">Henüz influencer yok. Yandan ilk hesabı aç.</td></tr>}
            </tbody>
          </table>
        </div>
        <InfluencerForm />
      </div>
    </>
  );
}
