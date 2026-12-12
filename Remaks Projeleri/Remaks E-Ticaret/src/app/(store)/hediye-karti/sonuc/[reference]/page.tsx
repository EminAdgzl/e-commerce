import { eq } from "drizzle-orm";
import { CircleAlert, CircleCheck, Clock3, Share2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GiftCardVisual } from "@/components/gift-card-form";
import { db } from "@/db";
import { giftCards, pointsLedger } from "@/db/schema";
import { requireCustomer } from "@/lib/customer-auth";
import { formatTry } from "@/lib/money";
import { siteUrl } from "@/lib/site-url";

export const metadata: Metadata = { title: "Hediye kartı", robots: { index: false } };

/** Ödemeden dönüş: kartın ya da cüzdan yüklemesinin durumu. Yalnızca alan müşteri görür. */
export default async function GiftCardResultPage({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  const customer = await requireCustomer(`/hediye-karti/sonuc/${reference}`);
  const [card] = await db.select().from(giftCards).where(eq(giftCards.reference, reference.slice(0, 40))).limit(1);
  if (!card || card.buyerCustomerId !== customer.id) notFound();
  const paid = card.status === "paid" || card.status === "redeemed";
  // Kendi cüzdanına yükleme: alıcı e-postası ve ev listesi yok.
  const selfLoad = !card.recipientEmail && !card.registryId;
  const [bonusRow] = await db.select({ kurus: pointsLedger.deltaKurus }).from(pointsLedger).where(eq(pointsLedger.dedupeKey, `giftcard-bonus:${card.id}`)).limit(1);
  const bonus = bonusRow?.kurus ?? 0;
  const shareText = card.code ? `Sana ${formatTry(card.amountKurus)} değerinde Remaks hediye kartı: ${card.code}\nKullanmak için: ${siteUrl()}/hediye-karti/kullan?kod=${card.code}` : "";

  return (
    <div className="wrap-read py-10">
      {paid ? (
        <p className="flex items-center gap-2 rounded-2xl bg-green-50 p-4 text-[15px] font-medium text-stock"><CircleCheck aria-hidden className="size-5" /> {selfLoad ? `Ödemen alındı, cüzdanına ${formatTry(card.amountKurus + bonus)} yüklendi.` : "Ödemen alındı, hediye kartın hazır."}</p>
      ) : card.status === "failed" ? (
        <p className="flex items-center gap-2 rounded-2xl bg-red-50 p-4 text-[15px] font-medium text-danger"><CircleAlert aria-hidden className="size-5" /> Ödeme alınamadı{card.failureReason ? `: ${card.failureReason}` : ""}. Kartından para çekilmedi.</p>
      ) : (
        <p className="flex items-center gap-2 rounded-2xl bg-paper p-4 text-[15px] font-medium"><Clock3 aria-hidden className="size-5" /> Ödemenin sonucu bekleniyor. Birkaç dakika sonra sayfayı yenile.</p>
      )}

      <div className="mx-auto mt-6 max-w-md">
        <GiftCardVisual amountKurus={card.amountKurus} to={selfLoad ? "Kendi cüzdanım" : card.recipientName} from={card.buyerName} message={card.message} />
      </div>

      {paid && (
        <div className="mt-6 space-y-3 text-center">
          {selfLoad ? (
            <div className="space-y-3">
              <p className="price text-[15px]">
                {formatTry(card.amountKurus)} yükledin{bonus > 0 ? <>, Remaks&apos;tan <strong className="text-stock">+{formatTry(bonus)} bonus</strong> ekledik</> : null}. Toplam {formatTry(card.amountKurus + bonus)} RemiPara cüzdanında.
              </p>
              <Link href="/sepet" className="btn btn-primary min-h-12 px-6">Sepette kullan</Link>
            </div>
          ) : card.registryId ? (
            <p className="text-[15px]">Tutar ev listesinin sahibinin cüzdanına yüklendi; ona da e-posta gitti.</p>
          ) : (
            <>
              <p className="text-[15px]">{card.recipientEmail ? `${card.recipientName} adlı kişiye kodu e-postayla gönderdik.` : "Kodu alıcıya ilet."} İstersen kendin de iletebilirsin:</p>
              <p className="price mx-auto w-fit rounded-xl border-2 border-dashed border-accent px-5 py-2 font-display text-2xl font-semibold tracking-wider">{card.code}</p>
              <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer" className="btn btn-primary min-h-12 px-6">
                <Share2 aria-hidden className="size-4" /> WhatsApp ile gönder
              </a>
            </>
          )}
        </div>
      )}
      <div className="mt-8 flex flex-wrap justify-center gap-2">
        {card.status === "failed" && <Link href="/hediye-karti" className="btn btn-primary min-h-11">Tekrar dene</Link>}
        <Link href="/hesabim/puanlarim" className="btn btn-ghost min-h-11">{selfLoad ? "Cüzdanım" : "Hediye kartlarım"}</Link>
        <Link href="/" className="btn btn-ghost min-h-11">Alışverişe dön</Link>
      </div>
    </div>
  );
}
