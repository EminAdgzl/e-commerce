import type { Metadata } from "next";
import Link from "next/link";
import { requireCustomer } from "@/lib/customer-auth";
import { customerQuestions } from "@/lib/engagement";

export const metadata: Metadata = { title: "Sorularım" };

const dateOf = (date: Date) => date.toLocaleDateString("tr-TR", { dateStyle: "long", timeZone: "Europe/Istanbul" });

/** Müşterinin ürünlere sorduğu sorular ve özel ölçü talepleri; cevaplar burada görünür. */
export default async function QuestionsPage() {
  const customer = await requireCustomer("/hesabim/sorularim");
  const rows = await customerQuestions(customer.id);

  return (
    <>
      <h1 className="font-display text-2xl font-semibold">Sorularım</h1>
      <p className="mt-1 text-[15px] text-muted">Ürünlere sorduğun sorular ve özel ölçü talepleri. Cevabımız buraya ve ürünün soru-cevap bölümüne düşer.</p>
      {rows.length === 0 ? (
        <div className="stage mt-4 p-6 text-[15px]">
          Henüz soru sormadın. Ürün sayfasındaki &quot;Soru sor&quot; bölümünden veya{" "}
          <Link href="/ozel-olcu-raf" className="font-medium underline">özel ölçü raf</Link> sayfasından sorabilirsin.
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((row) => (
            <li key={row.id} className="rounded-[20px] border border-line bg-white p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link href={`/urun/${row.productSlug}#bolum-sorular`} className="font-medium hover:underline">{row.productName}</Link>
                <span className="text-[13px] text-muted">{dateOf(row.createdAt)}</span>
              </div>
              <p className="mt-1.5 text-[15px]">{row.question}</p>
              {row.answer ? (
                <p className="mt-2 rounded-xl bg-green-50 p-3 text-[15px]">
                  <span className="font-semibold text-stock">Remaks: </span>
                  {row.answer}
                </p>
              ) : (
                <p className="mt-2 text-sm font-medium text-accent">{row.status === "rejected" ? "Bu soru yayınlanmadı." : "Cevap bekleniyor."}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
