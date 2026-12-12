import { desc } from "drizzle-orm";
import { ExternalLink, Gift } from "lucide-react";
import type { Metadata } from "next";
import { db } from "@/db";
import { giftCards } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { giftCardStats } from "@/lib/gift-cards";
import { formatTry } from "@/lib/money";

export const metadata: Metadata = { title: "Hediye kartları" };

const STATUS: Record<string, { label: string; tone: string }> = {
  initiated: { label: "Ödeme bekleniyor", tone: "bg-paper text-muted" },
  failed: { label: "Ödenmedi", tone: "bg-red-50 text-danger" },
  paid: { label: "Gönderildi, kullanılmadı", tone: "bg-amber-50 text-[#a16207]" },
  redeemed: { label: "Kullanıldı", tone: "bg-green-50 text-stock" },
};

const date = (value: Date | null) => (value ? value.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" }) : "—");

export default async function GiftCardsAdminPage() {
  await requireAdmin("customers");
  const [rows, stats] = await Promise.all([db.select().from(giftCards).orderBy(desc(giftCards.createdAt)).limit(300), giftCardStats()]);
  const cards = [
    { label: "Satılan kart", value: String(stats.count) },
    { label: "Toplam satış", value: formatTry(stats.sold) },
    { label: "Henüz kullanılmayan", value: formatTry(stats.open), hint: "Müşteriye borcun: kod kullanılınca cüzdana geçer." },
  ];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Hediye kartları</h1>
          <p className="mt-0.5 max-w-[75ch] text-[15px] text-muted">Sitede satılan dijital hediye kartları. Ödeme alınınca kod alıcıya e-postayla gider; kod kullanılınca tutar müşterinin RemiPara cüzdanına yüklenir.</p>
        </div>
        <a href="/hediye-karti" target="_blank" rel="noreferrer" className="btn btn-ghost min-h-11"><ExternalLink aria-hidden className="size-4" /> Sitedeki sayfa</a>
      </div>
      <dl className="grid gap-3 sm:grid-cols-3">
        {cards.map((card) => (
          <div key={card.label} className="rounded-2xl border border-line bg-white p-4">
            <dt className="text-sm text-muted">{card.label}</dt>
            <dd className="price mt-1 font-display text-2xl font-semibold">{card.value}</dd>
            {card.hint && <dd className="mt-0.5 text-[12px] text-muted">{card.hint}</dd>}
          </div>
        ))}
      </dl>
      {rows.length === 0 ? (
        <div className="rounded-2xl border border-line bg-white p-10 text-center text-muted">
          <Gift aria-hidden className="mx-auto size-8" />
          <p className="mt-2">Henüz hediye kartı satılmadı.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-paper text-[13px] text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Tarih</th>
                <th className="px-3 py-2 font-medium">Alan</th>
                <th className="px-3 py-2 font-medium">Alıcı</th>
                <th className="px-3 py-2 text-right font-medium">Tutar</th>
                <th className="px-3 py-2 font-medium">Kod</th>
                <th className="px-3 py-2 font-medium">Durum</th>
                <th className="px-3 py-2 font-medium">Kullanım</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="price px-3 py-2 whitespace-nowrap">{date(row.createdAt)}</td>
                  <td className="px-3 py-2">{row.buyerName}<span className="block text-[12px] text-muted">{row.buyerEmail}</span></td>
                  <td className="px-3 py-2">{row.registryId ? `Ev listesi: ${row.recipientName}` : row.recipientName}<span className="block text-[12px] text-muted">{row.recipientEmail ?? ""}</span></td>
                  <td className="price px-3 py-2 text-right font-semibold">{formatTry(row.amountKurus)}</td>
                  <td className="price px-3 py-2">{row.code ?? "—"}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${STATUS[row.status].tone}`}>{STATUS[row.status].label}</span></td>
                  <td className="price px-3 py-2 whitespace-nowrap">{date(row.redeemedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
