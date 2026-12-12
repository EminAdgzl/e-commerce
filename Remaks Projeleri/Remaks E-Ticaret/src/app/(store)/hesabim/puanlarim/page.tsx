import { desc, eq } from "drizzle-orm";
import { Gift } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PointsIcon } from "@/components/points-icon";
import { db } from "@/db";
import { customers, pointsLedger } from "@/db/schema";
import { GiftLotList } from "@/components/gift-lot-list";
import { RedeemGiftCard } from "@/components/gift-card-form";
import { giftCardsOf } from "@/lib/gift-cards";
import { requireCustomer } from "@/lib/customer-auth";
import { activeGiftLots, expireGifts } from "@/lib/gift-lots";
import { formatTry } from "@/lib/money";
import { earnRules, formatPoints, WALLET_NAME } from "@/lib/points";
import { getSiteSettings } from "@/lib/settings";

export const metadata: Metadata = { title: `${WALLET_NAME} cüzdanım` };

// Eski kayıtlar "puanı" diye yazılmıştı; ekranda yeni adla gösterilir.
const reasonText = (reason: string) => reason.replace(/ puanı$/, " kazancı").replace(/puanı/g, "hediyesi").replace(/\bpuan\b/g, WALLET_NAME);

// Cüzdan: bakiye, para yükleme (bonuslu), hediye kartı ve hareketler.
export default async function WalletPage() {
  const customer = await requireCustomer("/hesabim/puanlarim");
  // Süresi dolan hediye önce silinir: bakiye her zaman güncel görünür.
  const expired = await expireGifts(customer.id);
  const balance = expired ? (await db.select({ p: customers.pointsKurus }).from(customers).where(eq(customers.id, customer.id)))[0]?.p ?? 0 : customer.pointsKurus;
  const gifts = await activeGiftLots(customer.id);
  const earned = Math.max(balance - gifts.totalKurus, 0);
  const [site, rows, sentCards] = await Promise.all([
    getSiteSettings(),
    db.select().from(pointsLedger).where(eq(pointsLedger.customerId, customer.id)).orderBy(desc(pointsLedger.id)).limit(100),
    giftCardsOf(customer.id),
  ]);
  const paidCards = sentCards.filter((card) => card.status === "paid" || card.status === "redeemed");

  return (
    <>
      <h1 className="font-display text-2xl font-semibold">{WALLET_NAME} cüzdanım</h1>
      {/* Tek cüzdan: toplam bakiye, içinde hediye ve kazanılan kısım ayrı gösterilir. */}
      <div className="relative mt-4 overflow-hidden rounded-[24px] bg-[#14532d] p-6 text-white md:p-8">
        <span aria-hidden className="absolute -top-16 -right-10 size-56 rounded-full bg-white/5" />
        <span aria-hidden className="absolute -bottom-20 right-24 size-40 rounded-full bg-[#facc15]/10" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <PointsIcon className="size-16 shrink-0 drop-shadow" />
            <div>
              <p className="text-sm text-white/70">Cüzdan bakiyen</p>
              <p className="price font-display text-[clamp(36px,4vw,52px)] leading-none font-semibold">{formatPoints(balance)}</p>
              <p className="price mt-1 text-[15px] text-[#bbf7d0]">= {formatTry(balance)} indirim · 1 {WALLET_NAME} = 1 TL</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {site.loyalty.enabled && (
              <Link href="/hediye-karti?yukle=1" className="btn min-h-11 border border-white/30 px-5 text-white hover:bg-white/10">
                Para yükle{site.loyalty.giftCardBonusPercent > 0 ? ` · +%${site.loyalty.giftCardBonusPercent.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} bonus` : ""}
              </Link>
            )}
            {balance > 0 && <Link href="/sepet" className="btn min-h-11 bg-[#facc15] px-6 text-[#14532d] hover:bg-[#fde047]">Sepette kullan</Link>}
          </div>
        </div>

        {balance > 0 && (
          <div className="relative mt-5 border-t border-white/15 pt-4">
            {/* Bakiyenin dağılımı: hediye (süreli) ve kazanılan (süresiz) */}
            <div className="flex h-2.5 overflow-hidden rounded-full bg-white/15" aria-hidden>
              <span className="h-full bg-[#facc15]" style={{ width: `${(gifts.totalKurus / balance) * 100}%` }} />
              <span className="h-full bg-[#86efac]" style={{ width: `${(earned / balance) * 100}%` }} />
            </div>
            <dl className="price mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="flex items-center gap-2 text-white/75"><span aria-hidden className="size-3 rounded-full bg-[#facc15]" /> Hediye</dt>
                <dd className="mt-0.5 font-display text-xl font-semibold whitespace-nowrap">{formatPoints(gifts.totalKurus)}</dd>
                <dd className="text-[12px] text-white/60">7 gün geçerli, sepette önce bu harcanır</dd>
              </div>
              <div>
                <dt className="flex items-center gap-2 text-white/75"><span aria-hidden className="size-3 rounded-full bg-[#86efac]" /> Kalıcı bakiye</dt>
                <dd className="mt-0.5 font-display text-xl font-semibold whitespace-nowrap">{formatPoints(earned)}</dd>
                <dd className="text-[12px] text-white/60">Alışveriş kazancı, yükleme ve hediye kartı; süresi dolmaz</dd>
              </div>
            </dl>
            {gifts.lots.length > 0 && (
              <GiftLotList lots={gifts.lots.map((lot) => ({ id: lot.id, remainingKurus: lot.remainingKurus, amountKurus: lot.amountKurus, expiresAt: lot.expiresAt.toISOString(), message: lot.message, source: lot.source }))} />
            )}
          </div>
        )}
      </div>

      <div className="stage mt-4 p-5">
        {site.loyalty.enabled ? (
          <ul className="space-y-1 text-[15px] text-muted">
            {earnRules(site.loyalty).map((rule) => <li key={rule}>{rule}</li>)}
            <li>Çarktan ve hediye olarak da {WALLET_NAME} kazanabilirsin.</li>
            <li>Sepette &quot;Cüzdanım&quot; kartından tek dokunuşla indirim olarak kullanırsın.</li>
          </ul>
        ) : (
          <p className="text-[15px] text-muted">{WALLET_NAME} kazanımı şu an kapalı; bakiyeni sepette yine kullanabilirsin.</p>
        )}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <RedeemGiftCard />
        <div className="rounded-[20px] border border-line bg-white p-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Gift aria-hidden className="size-5 text-accent" /> Hediye kartı gönder</h2>
          {paidCards.length ? (
            <ul className="mt-2 divide-y divide-line text-[14px]">
              {paidCards.slice(0, 5).map((card) => (
                <li key={card.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0 truncate">{card.recipientName} <span className="text-muted">· {card.status === "redeemed" ? "kullanıldı" : "kullanılmadı"}</span></span>
                  <Link href={`/hediye-karti/sonuc/${card.reference}`} className="price shrink-0 font-semibold underline">{formatTry(card.amountKurus)}</Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-0.5 text-[14px] text-muted">Taşınan, evlenen bir yakının mı var? Kart e-postayla anında gider, istediğini kendisi seçer.</p>
          )}
          <Link href="/hediye-karti?yukle=0" className="btn btn-ghost mt-3 min-h-11">Hediye kartı al</Link>
        </div>
      </div>

      {rows.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-[20px] border border-line bg-white">
          {rows.map((row) => {
            const gift = row.dedupeKey.startsWith("gift:") || row.dedupeKey.startsWith("wheel:") || row.dedupeKey.startsWith("giftcard:");
            return (
              <li key={row.id} className="flex items-center justify-between gap-3 px-4 py-3 text-[15px]">
                <span className="flex min-w-0 items-center gap-2.5">
                  {gift && <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#fef9c3] text-[#a16207]"><Gift aria-hidden className="size-4" /></span>}
                  <span className="min-w-0">
                    {reasonText(row.reason)}
                    <span className="block text-[13px] text-muted">{row.createdAt.toLocaleDateString("tr-TR", { dateStyle: "long", timeZone: "Europe/Istanbul" })}</span>
                  </span>
                </span>
                <span className={`price shrink-0 font-medium ${row.deltaKurus > 0 ? "text-stock" : ""}`}>
                  {row.deltaKurus > 0 ? "+" : "-"}{formatPoints(Math.abs(row.deltaKurus))}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
