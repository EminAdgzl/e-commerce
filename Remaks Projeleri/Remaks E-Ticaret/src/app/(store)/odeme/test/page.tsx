import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { giftCards, payments } from "@/db/schema";
import { formatTry } from "@/lib/money";
import { isTestPaymentAllowed, signTestPayment } from "@/lib/payments";

export const metadata: Metadata = { title: "Test ödemesi", robots: { index: false } };

type Props = { searchParams: Promise<{ ref?: string; siparis?: string }> };

function ResultButton({ reference, amount, result, label, primary }: { reference: string; amount: number; result: string; label: string; primary?: boolean }) {
  return (
    <form action="/api/odeme/bildirim/test" method="post">
      <input type="hidden" name="ref" value={reference} />
      <input type="hidden" name="tutar" value={amount} />
      <input type="hidden" name="sonuc" value={result} />
      <input type="hidden" name="imza" value={signTestPayment(reference, amount, result)} />
      <button type="submit" className={`btn w-full ${primary ? "btn-primary" : "btn-ghost"}`}>{label}</button>
    </form>
  );
}

/** Gerçek sağlayıcının ödeme sayfasının yerine geçen geliştirme ekranı. Yayında 404 döner. */
export default async function TestPaymentPage({ searchParams }: Props) {
  if (!isTestPaymentAllowed()) notFound();
  const { ref, siparis } = await searchParams;
  if (!ref) notFound();

  // Tutar adres çubuğundan değil, kayıttan okunur.
  const [orderPayment] = await db
    .select({ amountKurus: payments.amountKurus })
    .from(payments)
    .where(and(eq(payments.provider, "test"), eq(payments.reference, ref)))
    .limit(1);
  // Hediye kartı ödemesi siparişten ayrı tutulur.
  const [cardPayment] = orderPayment
    ? []
    : await db.select({ amountKurus: giftCards.amountKurus }).from(giftCards).where(and(eq(giftCards.provider, "test"), eq(giftCards.reference, ref))).limit(1);
  const payment = orderPayment ?? cardPayment;
  if (!payment) notFound();

  return (
    <div className="mx-auto max-w-md px-4 pt-12">
      <div className="rounded-[20px] border-2 border-dashed border-accent bg-accent-tint p-6">
        <h1 className="text-2xl font-medium">Test ödemesi</h1>
        <p className="mt-2 text-[15px]">
          Bu ekran geliştirme içindir. Gerçek para çekilmez, kart bilgisi istenmez. Gerçek sağlayıcı bağlanınca
          müşteri burada iyzico veya PayTR sayfasını görecek.
        </p>
        <dl className="price mt-4 space-y-1 text-[15px]">
          <div className="flex justify-between"><dt>Sipariş</dt><dd>{siparis}</dd></div>
          <div className="flex justify-between font-medium"><dt>Tutar</dt><dd>{formatTry(payment.amountKurus)}</dd></div>
        </dl>
        <div className="mt-5 space-y-2">
          <ResultButton reference={ref} amount={payment.amountKurus} result="basarili" label="Ödeme başarılı olsun" primary />
          <ResultButton reference={ref} amount={payment.amountKurus} result="basarisiz" label="Ödeme reddedilsin" />
        </div>
      </div>
    </div>
  );
}
