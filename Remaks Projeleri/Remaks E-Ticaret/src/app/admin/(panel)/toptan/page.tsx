import { desc, eq, sql } from "drizzle-orm";
import { Building2, ChevronRight, ExternalLink, Inbox } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db";
import { wholesaleRequests } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { formatTry } from "@/lib/money";
import { quoteTotals, WHOLESALE_STATUS, wholesaleNumber, type WholesaleStatus } from "@/lib/wholesale";

export const metadata: Metadata = { title: "Toptan teklifler" };

const TABS: { key: WholesaleStatus | "tum"; label: string }[] = [
  { key: "new", label: "Yeni" },
  { key: "quoted", label: "Teklif gönderildi" },
  { key: "accepted", label: "Kabul edildi" },
  { key: "won", label: "Satışa döndü" },
  { key: "lost", label: "Olmadı" },
  { key: "tum", label: "Tümü" },
];

const date = (value: Date) => value.toLocaleDateString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

export default async function WholesaleListPage({ searchParams }: { searchParams: Promise<{ durum?: string }> }) {
  await requireAdmin("orders");
  const { durum } = await searchParams;
  const active = TABS.find((tab) => tab.key === durum)?.key ?? "new";
  const [rows, counts] = await Promise.all([
    db
      .select()
      .from(wholesaleRequests)
      .where(active === "tum" ? undefined : eq(wholesaleRequests.status, active))
      .orderBy(desc(wholesaleRequests.createdAt))
      .limit(200),
    db.select({ status: wholesaleRequests.status, n: sql<number>`count(*)::int` }).from(wholesaleRequests).groupBy(wholesaleRequests.status),
  ]);
  const countOf = (key: string) => (key === "tum" ? counts.reduce((sum, row) => sum + row.n, 0) : (counts.find((row) => row.status === key)?.n ?? 0));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Toptan teklifler</h1>
          <p className="mt-0.5 max-w-[75ch] text-[15px] text-muted">Firmalar sitedeki Toptan satış sayfasından fiyat ister. Talebi aç, birim fiyatları yaz, teklifi gönder.</p>
        </div>
        <a href="/toptan" target="_blank" rel="noreferrer" className="btn btn-ghost min-h-11"><ExternalLink aria-hidden className="size-4" /> Sitedeki sayfa</a>
      </div>

      <nav aria-label="Durum" className="flex flex-wrap gap-1.5">
        {TABS.map((tab) => (
          <Link
            key={tab.key}
            href={tab.key === "new" ? "/admin/toptan" : `/admin/toptan?durum=${tab.key}`}
            aria-current={tab.key === active ? "page" : undefined}
            className={`rounded-full px-4 py-2 text-sm font-medium ${tab.key === active ? "bg-ink text-white" : "border border-line bg-white hover:border-ink"}`}
          >
            {tab.label} <span className="price opacity-70">({countOf(tab.key)})</span>
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <div className="rounded-[20px] border border-dashed border-line bg-white p-12 text-center">
          <Inbox aria-hidden className="mx-auto size-8 text-muted" />
          <p className="mt-2 font-medium">Bu sekmede talep yok.</p>
          <p className="mt-1 text-sm text-muted">Yeni talep gelince burada ve Bildirimler&apos;de görünür.</p>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-[20px] border border-line bg-white">
          {rows.map((row) => {
            const status = WHOLESALE_STATUS[row.status as WholesaleStatus] ?? WHOLESALE_STATUS.new;
            const qty = row.items.reduce((sum, item) => sum + item.quantity, 0);
            const offered = row.quote ? quoteTotals(row.quote).totalKurus : null;
            return (
              <li key={row.id} className="border-b border-line last:border-b-0">
                <Link href={`/admin/toptan/${row.id}`} className="group grid items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-paper md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_140px_150px_auto]">
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4338ca]"><Building2 aria-hidden className="size-5" /></span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{row.company}</span>
                      <span className="price block text-[13px] text-muted">{wholesaleNumber(row.id)} · {row.contactName}{row.city ? ` · ${row.city}` : ""}</span>
                    </span>
                  </span>
                  <span className="min-w-0 text-[13px] text-ink/80">
                    <span className="block truncate">{row.items.map((item) => item.name).join(", ")}</span>
                    <span className="price text-muted">{row.items.length} ürün · {qty.toLocaleString("tr-TR")} adet</span>
                  </span>
                  <span className="price text-sm font-semibold">{offered !== null ? formatTry(offered) : <span className="font-normal text-muted">Teklif yok</span>}</span>
                  <span><span className={`inline-flex rounded-full px-2.5 py-1 text-[12px] font-semibold ${status.tone}`}>{status.label}</span><span className="block text-[12px] text-muted">{date(row.createdAt)}</span></span>
                  <ChevronRight aria-hidden className="hidden size-4 text-muted transition-transform group-hover:translate-x-0.5 md:block" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
