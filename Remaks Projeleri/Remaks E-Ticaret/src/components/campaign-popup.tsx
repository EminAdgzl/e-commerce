"use client";

import { BadgePercent, Check, Timer, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { markCampaignsSeenAction } from "@/app/(store)/engagement-actions";
import type { PersonalCampaign } from "@/lib/notices";
import { useCart } from "./cart-context";
import { CountdownBoxes } from "./gift-popup";
import { RemiCheer } from "./mascot-art";

/**
 * Müşteriye özel kampanya penceresi: grubuna tanımlı kampanyalar ve kişiye özel kuponlar.
 * Hediye penceresiyle aynı tarz; kampanya sürdükçe günde en fazla bir kez hatırlatılır.
 */
export function CampaignPopup({ campaigns, firstName, reminder }: { campaigns: PersonalCampaign[]; firstName: string; reminder: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { coupon, setCoupon } = useCart();
  const [applied, setApplied] = useState<string | null>(null);
  const keys = campaigns.map((campaign) => campaign.key);

  useEffect(() => {
    if (!campaigns.length) return;
    const timer = setTimeout(() => dialog.current?.showModal(), 900);
    return () => clearTimeout(timer);
  }, [campaigns.length]);

  if (!campaigns.length) return null;
  const close = () => {
    dialog.current?.close();
    void markCampaignsSeenAction(keys);
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="kampanya-baslik"
      onCancel={() => void markCampaignsSeenAction(keys)}
      className="gift-pop m-auto max-h-[calc(100dvh-1rem)] w-[min(480px,calc(100vw-24px))] overflow-y-auto bg-transparent p-0 backdrop:bg-black/60 backdrop:backdrop-blur-sm"
    >
      <div className="relative overflow-hidden rounded-[28px] bg-[#1c1917] px-5 pt-6 pb-6 text-white shadow-2xl sm:px-7">
        <span aria-hidden className="absolute -top-28 right-0 size-72 rounded-full bg-[#e0a93b]/20 blur-2xl" />
        <button type="button" onClick={close} aria-label="Kapat" className="absolute top-3 right-3 z-10 flex size-10 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white">
          <X aria-hidden className="size-5" />
        </button>

        <div className="relative grid grid-cols-[96px_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[112px_minmax(0,1fr)]">
          <RemiCheer className="block h-auto w-full drop-shadow-[0_10px_18px_rgba(0,0,0,0.45)]" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#e0a93b]">{reminder ? "Remi hatırlatıyor" : "Remi'den haber var"}</p>
            <h2 id="kampanya-baslik" className="mt-0.5 font-display text-[26px] leading-tight font-semibold">
              {firstName ? `${firstName}, ` : ""}
              <span className="text-[#facc15]">sana özel {campaigns.length > 1 ? `${campaigns.length} kampanya` : "kampanya"}</span> var!
            </h2>
          </div>
        </div>

        <ul className="relative mt-4 space-y-2.5">
          {campaigns.map((campaign) => {
            const isApplied = campaign.code !== null && (coupon === campaign.code || applied === campaign.code);
            return (
              <li key={campaign.key} className="rounded-2xl bg-white/[0.07] p-3.5 ring-1 ring-white/10">
                <div className="flex items-start gap-2.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#e0a93b] text-[#1c1917]"><BadgePercent aria-hidden className="size-5" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold leading-snug">{campaign.name.replace(/^Çark ödülü: /, "Çark ödülün: ")}</p>
                    {campaign.description && <p className="mt-0.5 text-[13px] text-white/70">{campaign.description}</p>}
                  </div>
                </div>
                {campaign.code ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <code className="rounded-lg bg-white px-3 py-1.5 font-display text-base font-semibold tracking-wider text-[#1c1917]">{campaign.code}</code>
                    <button
                      type="button"
                      disabled={isApplied}
                      onClick={() => {
                        setCoupon(campaign.code as string);
                        setApplied(campaign.code);
                      }}
                      className="btn min-h-10 bg-[#facc15] px-4 text-sm text-[#1c1917] hover:bg-[#fde047] disabled:opacity-80"
                    >
                      {isApplied ? <><Check aria-hidden className="size-4" /> Sepetine eklendi</> : "Sepetime uygula"}
                    </button>
                  </div>
                ) : (
                  <p className="mt-2 text-[13px] font-semibold text-[#bbf7d0]">Sepette kendiliğinden uygulanır, kod gerekmez.</p>
                )}
                {campaign.endsAt && (
                  <div className="mt-3">
                    <p className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#fde68a]"><Timer aria-hidden className="size-3.5" /> Bitmesine kalan</p>
                    <CountdownBoxes until={campaign.endsAt} totalMs={null} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        <Link href="/sepet" onClick={close} className="btn relative mt-5 min-h-[52px] w-full bg-[#e0a93b] text-base text-[#1c1917] hover:bg-[#f0bb4d]">
          Alışverişe başla
        </Link>
        <Link href="/kampanyalar" onClick={close} className="relative mt-1 flex min-h-11 items-center justify-center text-sm font-medium text-white/80 underline">
          Tüm kampanyalar
        </Link>
      </div>
    </dialog>
  );
}
