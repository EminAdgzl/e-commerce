import { eq } from "drizzle-orm";
import { ArrowLeft, ExternalLink, Mail, MessageCircle, Phone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WholesaleQuoteEditor } from "@/components/admin/wholesale-quote-editor";
import { WholesaleSide } from "@/components/admin/wholesale-side";
import { db } from "@/db";
import { wholesaleRequests, type WholesaleQuote } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { WHOLESALE_STATUS, wholesaleNumber, type WholesaleStatus } from "@/lib/wholesale";
import { listPricesOf } from "@/lib/wholesale-service";

export const metadata: Metadata = { title: "Toptan talep" };

const date = (value: Date) => value.toLocaleString("tr-TR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

export default async function WholesaleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin("orders");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const [row] = await db.select().from(wholesaleRequests).where(eq(wholesaleRequests.id, id)).limit(1);
  if (!row) notFound();

  const prices = await listPricesOf(row.items.map((item) => item.productId).filter((pid): pid is number => pid !== null));
  // Daha önce teklif verildiyse o açılır; yoksa talepteki satırlar bugünkü site fiyatıyla önerilir.
  const initial: WholesaleQuote = row.quote ?? {
    lines: row.items.map((item) => ({
      productId: item.productId,
      name: item.name,
      color: item.color,
      quantity: item.quantity,
      unitPriceKurus: 0,
      listPriceKurus: item.productId !== null ? (prices.get(item.productId) ?? null) : null,
    })),
    shippingKurus: 0,
    validUntil: "",
    deliveryDays: 7,
    paymentTerms: "",
    message: "",
  };
  const status = (row.status in WHOLESALE_STATUS ? row.status : "new") as WholesaleStatus;
  const digits = row.phone.replace(/\D/g, "").replace(/^0/, "90");
  const qty = row.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="space-y-5">
      <Link href="/admin/toptan" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-muted hover:text-ink"><ArrowLeft aria-hidden className="size-4" /> Toptan teklifler</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="price text-sm text-muted">{wholesaleNumber(row.id)} · {date(row.createdAt)}</p>
          <h1 className="font-display text-3xl font-semibold">{row.company}</h1>
        </div>
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${WHOLESALE_STATUS[status].tone}`}>{WHOLESALE_STATUS[status].label}</span>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          <section className="grid gap-4 rounded-[20px] border border-line bg-white p-4 md:grid-cols-2 md:p-5">
            <div>
              <h2 className="text-[13px] font-semibold text-muted">İstenen ürünler ({row.items.length} ürün, {qty.toLocaleString("tr-TR")} adet)</h2>
              <ul className="mt-2 divide-y divide-line">
                {row.items.map((item, index) => (
                  <li key={index} className="flex justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0">
                      {item.productId !== null ? <span className="font-medium">{item.name}</span> : <span className="font-medium">{item.name} <span className="text-[12px] font-normal text-accent">(katalog dışı)</span></span>}
                      {item.color && <span className="block text-[12px] text-muted">{item.color}</span>}
                    </span>
                    <span className="price shrink-0 font-semibold">{item.quantity.toLocaleString("tr-TR")} adet</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="space-y-3 text-sm">
              <div>
                <h2 className="text-[13px] font-semibold text-muted">Yetkili</h2>
                <p className="mt-1 font-medium">{row.contactName}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <a href={`tel:${row.phone.replace(/\s/g, "")}`} className="btn btn-ghost !min-h-9 !px-3 text-[13px]"><Phone aria-hidden className="size-4" /> {row.phone}</a>
                  {digits.length >= 11 && <a href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer" className="btn btn-ghost !min-h-9 !px-3 text-[13px]"><MessageCircle aria-hidden className="size-4" /> WhatsApp</a>}
                  <a href={`mailto:${row.email}`} className="btn btn-ghost !min-h-9 !px-3 text-[13px]"><Mail aria-hidden className="size-4" /> {row.email}</a>
                </div>
              </div>
              {(row.city || row.taxInfo) && (
                <p className="text-ink/80">{[row.city, row.taxInfo].filter(Boolean).join(" · ")}</p>
              )}
              {row.note && <p className="whitespace-pre-line rounded-2xl bg-paper p-3">{row.note}</p>}
            </div>
          </section>

          <WholesaleQuoteEditor id={row.id} initial={initial} sentBefore={row.quote !== null} />
        </div>

        <aside className="space-y-3 xl:sticky xl:top-24">
          <WholesaleSide id={row.id} status={status} note={row.adminNote} />
          <a href={`/toptan/teklif/${row.token}`} target="_blank" rel="noreferrer" className="flex min-h-11 items-center justify-center gap-1.5 rounded-2xl border border-line bg-white text-sm font-semibold text-accent hover:border-accent">
            <ExternalLink aria-hidden className="size-4" /> Müşterinin gördüğü sayfa
          </a>
          {row.quotedAt && <p className="px-1 text-[13px] text-muted">Son teklif: {date(row.quotedAt)}{row.quotedBy ? `, ${row.quotedBy}` : ""}{row.respondedAt ? `. Müşteri ${date(row.respondedAt)} tarihinde onayladı.` : ""}</p>}
        </aside>
      </div>
    </div>
  );
}
