import { desc, eq } from "drizzle-orm";
import { Building2, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db";
import { wholesaleRequests } from "@/db/schema";
import { requireCustomer } from "@/lib/customer-auth";
import { formatTry } from "@/lib/money";
import { quoteExpired, quoteTotals, WHOLESALE_STATUS, wholesaleNumber, type WholesaleStatus } from "@/lib/wholesale";

export const metadata: Metadata = { title: "Toptan tekliflerim" };

const dateOf = (date: Date) => date.toLocaleDateString("tr-TR", { dateStyle: "long", timeZone: "Europe/Istanbul" });

/** Müşterinin toptan talepleri ve gelen teklifler; her biri teklif sayfasına açılır. */
export default async function MyWholesalePage() {
  const customer = await requireCustomer("/hesabim/toptan");
  const rows = await db.select().from(wholesaleRequests).where(eq(wholesaleRequests.customerId, customer.id)).orderBy(desc(wholesaleRequests.createdAt)).limit(100);

  return (
    <>
      <h1 className="font-display text-2xl font-semibold">Toptan tekliflerim</h1>
      <p className="mt-1 text-[15px] text-muted">Gönderdiğin toptan fiyat talepleri. Teklif hazır olunca e-posta da gönderiyoruz.</p>
      {rows.length === 0 ? (
        <div className="stage mt-4 p-6 text-[15px]">
          Henüz toptan talebin yok. <Link href="/toptan" className="font-medium underline">Toptan satış</Link> sayfasından 25 adetten itibaren fiyat isteyebilirsin.
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((row) => {
            const expired = row.quote ? quoteExpired(row.quote.validUntil) : false;
            const status = WHOLESALE_STATUS[row.status as WholesaleStatus] ?? WHOLESALE_STATUS.new;
            const total = row.quote ? quoteTotals(row.quote).totalKurus : null;
            const qty = row.items.reduce((sum, item) => sum + item.quantity, 0);
            const label = row.status === "quoted" && expired ? "Süresi doldu" : row.status === "new" ? "Teklif hazırlanıyor" : row.status === "quoted" ? "Teklifin hazır" : status.label;
            return (
              <li key={row.id}>
                <Link href={`/toptan/teklif/${row.token}`} className="group flex items-center gap-3 rounded-[20px] border border-line bg-white p-4 hover:border-ink">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent-tint text-accent"><Building2 aria-hidden className="size-5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="price font-semibold">{wholesaleNumber(row.id)}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${row.status === "quoted" && !expired ? "bg-stock text-white" : status.tone}`}>{label}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-sm text-ink/80">{row.items.map((item) => item.name).join(", ")}</span>
                    <span className="price block text-[13px] text-muted">{dateOf(row.createdAt)} · {qty.toLocaleString("tr-TR")} adet{total !== null ? ` · ${formatTry(total)}` : ""}</span>
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
