import { Clock, FileText } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Logo } from "@/components/store-header";
import { WholesaleQuoteActions } from "@/components/wholesale-quote-actions";
import { formatTry } from "@/lib/money";
import { getSiteSettings } from "@/lib/settings";
import { discountOf, quoteExpired, quoteTotals, WHOLESALE_STATUS, wholesaleNumber } from "@/lib/wholesale";
import { wholesaleByToken } from "@/lib/wholesale-service";

export const metadata: Metadata = { title: "Toptan teklif", robots: { index: false, follow: false } };

const date = (value: Date | string) => new Date(value).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" });

/** Müşterinin teklif sayfası: bağlantıyı bilen görür (giriş gerekmez), yazdırılabilir, tek tıkla onaylanır. */
export default async function WholesaleQuotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [row, site] = await Promise.all([wholesaleByToken(token), getSiteSettings()]);
  if (!row) notFound();
  const quote = row.quote;
  const totals = quote ? quoteTotals(quote) : null;
  const expired = quote ? quoteExpired(quote.validUntil) : false;
  const status = WHOLESALE_STATUS[row.status as keyof typeof WHOLESALE_STATUS] ?? WHOLESALE_STATUS.new;

  return (
    <div className="print-doc wrap max-w-5xl py-[clamp(24px,3vw,56px)]">
      {/* Yalnızca basılı/PDF teklifte: antet, satıcı ve alıcı bilgileri. */}
      <div className="mb-6 hidden items-start justify-between gap-6 border-b-2 border-ink pb-4 print:flex">
        <div>
          <Logo className="h-9" />
          <p className="mt-2 max-w-[44ch] text-[11px] leading-snug text-ink/80">
            {[site.company.legalName, site.company.address].filter(Boolean).join(" · ")}
            <br />
            {[site.company.phone, site.company.email, site.company.taxOffice && site.company.taxNumber ? `${site.company.taxOffice} VD ${site.company.taxNumber}` : ""].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="text-right text-[11px] leading-snug">
          <p className="text-[13px] font-bold">Sayın {row.company}</p>
          <p>{row.contactName}</p>
          <p>{[row.email, row.phone].join(" · ")}</p>
          {(row.city || row.taxInfo) && <p>{[row.city, row.taxInfo].filter(Boolean).join(" · ")}</p>}
        </div>
      </div>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
        <div>
          <p className="price text-sm font-semibold text-muted">{wholesaleNumber(row.id)} · {date(row.createdAt)}</p>
          <h1 className="mt-1 font-display text-[clamp(28px,2.6vw,44px)] leading-tight font-semibold">{quote ? "Toptan fiyat teklifi" : "Toptan talebin alındı"}</h1>
          <p className="mt-1 text-[15px] text-ink/75">{row.company} · {row.contactName}{row.city ? ` · ${row.city}` : ""}</p>
        </div>
        <div className="text-right">
          <span className={`inline-flex rounded-full px-3 py-1 text-sm font-semibold print:hidden ${expired && row.status === "quoted" ? "bg-red-50 text-danger" : status.tone}`}>
            {expired && row.status === "quoted" ? "Süresi doldu" : status.label}
          </span>
          {site.company.legalName && <p className="mt-2 text-[13px] text-muted print:hidden">{site.company.legalName}</p>}
        </div>
      </header>

      {!quote || !totals ? (
        <section className="mt-6 rounded-[20px] bg-accent-tint p-5">
          <Clock aria-hidden className="size-7 text-accent" />
          <h2 className="card-title mt-2">Teklifin hazırlanıyor</h2>
          <p className="mt-1 max-w-[60ch] text-[15px] text-ink/80">En geç 1 iş günü içinde fiyatı {row.email} adresine göndereceğiz. Hazır olunca bu sayfada da görünecek.</p>
          <ul className="mt-4 divide-y divide-[#f1dfb0] rounded-2xl bg-white/70">
            {row.items.map((item, index) => (
              <li key={index} className="flex justify-between gap-3 px-4 py-2.5 text-[15px]">
                <span className="min-w-0">{item.name}{item.color ? <span className="text-muted"> · {item.color}</span> : null}</span>
                <span className="price shrink-0 font-semibold">{item.quantity.toLocaleString("tr-TR")} adet</span>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <>
          <div className="mt-6 overflow-x-auto rounded-[20px] border border-line bg-white print:overflow-visible print:rounded-none">
            <table className="price w-full min-w-[640px] text-[15px] print:text-[12px]">
              <thead className="bg-paper text-left text-[13px] text-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">Ürün</th>
                  <th className="px-3 py-3 text-right font-medium">Adet</th>
                  <th className="px-3 py-3 text-right font-medium">Site fiyatı</th>
                  <th className="px-3 py-3 text-right font-medium">Toptan birim</th>
                  <th className="px-4 py-3 text-right font-medium">Tutar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {totals.lines.map((line, index) => {
                  const off = discountOf(line.listPriceKurus, line.unitPriceKurus);
                  return (
                    <tr key={index}>
                      <td className="px-4 py-3">
                        <span className="font-medium">{line.name}</span>
                        {line.color && <span className="block text-[13px] text-muted">{line.color}</span>}
                      </td>
                      <td className="px-3 py-3 text-right">{line.quantity.toLocaleString("tr-TR")}</td>
                      <td className="px-3 py-3 text-right text-muted">{line.listPriceKurus ? <s>{formatTry(line.listPriceKurus)}</s> : "–"}</td>
                      <td className="px-3 py-3 text-right font-semibold">
                        {formatTry(line.unitPriceKurus)}
                        {off !== null && <span className="mt-0.5 block text-[12px] text-stock">%{off.toLocaleString("tr-TR")} indirimli</span>}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold">{formatTry(line.totalKurus)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="print-keep mt-5 grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(300px,38%)] print:grid-cols-[1fr_300px]">
            <div className="space-y-3 text-[15px]">
              {quote.message && <p className="whitespace-pre-line rounded-2xl bg-paper p-4">{quote.message}</p>}
              <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                <div><dt className="text-[13px] text-muted">Geçerlilik</dt><dd className="font-semibold">{date(quote.validUntil)} tarihine kadar</dd></div>
                <div><dt className="text-[13px] text-muted">Teslim süresi</dt><dd className="font-semibold">{quote.deliveryDays > 0 ? `Onaydan sonra ${quote.deliveryDays} iş günü` : "Stoktan hemen"}</dd></div>
                {quote.paymentTerms && <div className="sm:col-span-2"><dt className="text-[13px] text-muted">Ödeme</dt><dd className="font-semibold">{quote.paymentTerms}</dd></div>}
              </dl>
            </div>
            <div className="price space-y-1.5 rounded-[20px] border border-line bg-white p-4">
              <div className="flex justify-between"><span>Ürünler ({totals.quantity.toLocaleString("tr-TR")} adet)</span><span>{formatTry(totals.productsKurus)}</span></div>
              <div className="flex justify-between"><span>Kargo</span><span>{quote.shippingKurus ? formatTry(quote.shippingKurus) : <span className="font-medium text-stock">Bedava</span>}</span></div>
              <div className="flex items-baseline justify-between border-t border-line pt-2"><span className="font-medium">Toplam (KDV dahil)</span><span className="font-display text-2xl font-semibold">{formatTry(totals.totalKurus)}</span></div>
              {totals.savingKurus > 0 && (
                <p className="rounded-xl bg-green-50 px-3 py-2 text-[15px] font-semibold text-stock">Site fiyatına göre kazancın: {formatTry(totals.savingKurus)}</p>
              )}
              <WholesaleQuoteActions token={token} canAccept={row.status === "quoted" && !expired} accepted={row.status === "accepted" || row.status === "won"} />
            </div>
          </div>
        </>
      )}
      {quote && (
        <p className="mt-8 hidden border-t border-line pt-3 text-[10px] leading-snug text-ink/70 print:block">
          Fiyatlara KDV dahildir. Bu teklif {date(quote.validUntil)} tarihine kadar geçerlidir. Teklif numarası {wholesaleNumber(row.id)} ile ödeme ve sevkiyat için bize ulaşabilirsiniz.
        </p>
      )}
      <p className="mt-6 flex items-center gap-2 text-[13px] text-muted print:hidden">
        <FileText aria-hidden className="size-4" /> Sorun olursa bu sayfanın bağlantısıyla bize yaz: {site.company.phone || site.company.email || "iletişim sayfası"}.
      </p>
    </div>
  );
}
