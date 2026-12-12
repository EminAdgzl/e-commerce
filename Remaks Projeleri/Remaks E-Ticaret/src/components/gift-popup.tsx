"use client";

import { Timer, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { markGiftsSeenAction } from "@/app/(store)/engagement-actions";
import { RemiCheer } from "./mascot-art";
import { PointsIcon } from "./points-icon";

type Gift = { id: number; remainingKurus: number; message: string; expiresAt: string };

const fmt = (kurus: number) => (kurus / 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
const GIFT_MS = 7 * 24 * 60 * 60 * 1000;

// Kartın arkasında süzülen küçük paralar: konumları sabit, hareket CSS ile (hareket azaltmada durur).
const COINS = [
  { left: "8%", delay: "0s", size: 22 },
  { left: "30%", delay: "1.1s", size: 16 },
  { left: "52%", delay: "0.5s", size: 24 },
  { left: "72%", delay: "1.6s", size: 18 },
  { left: "90%", delay: "0.8s", size: 20 },
];

/** Bitişe kalan süre: gün, saat, dakika, saniye. Saniyede bir yenilenir. */
export function useCountdown(until: string | null) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!until) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  if (!until || now === null) return null;
  const left = Math.max(new Date(until).getTime() - now, 0);
  const s = Math.floor(left / 1000);
  return { left, days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60 };
}

/** Geri sayım kutucukları: 6 gün 23 sa 59 dk 12 sn. */
export function CountdownBoxes({ until, tone = "dark", totalMs = GIFT_MS }: { until: string; tone?: "dark" | "light"; totalMs?: number | null }) {
  const time = useCountdown(until);
  const cells = time
    ? [
        { value: time.days, label: "gün" },
        { value: time.hours, label: "saat" },
        { value: time.minutes, label: "dk" },
        { value: time.seconds, label: "sn" },
      ]
    : [{ value: 0, label: "gün" }, { value: 0, label: "saat" }, { value: 0, label: "dk" }, { value: 0, label: "sn" }];
  const percent = time && totalMs ? Math.min(Math.max((time.left / totalMs) * 100, 0), 100) : 100;
  const box = tone === "dark" ? "bg-white/10 text-white" : "bg-white text-ink ring-1 ring-line";
  return (
    <div>
      <div className="grid grid-cols-4 gap-1.5" role="timer" aria-label={time ? `${time.days} gün ${time.hours} saat ${time.minutes} dakika kaldı` : "Süre hesaplanıyor"}>
        {cells.map((cell) => (
          <span key={cell.label} className={`rounded-xl px-1 py-1.5 text-center ${box}`}>
            <span className="price block font-display text-xl leading-none font-bold tabular-nums" suppressHydrationWarning>{String(cell.value).padStart(2, "0")}</span>
            <span className={`block text-[11px] ${tone === "dark" ? "text-white/60" : "text-muted"}`}>{cell.label}</span>
          </span>
        ))}
      </div>
      {totalMs ? (
        <div className={`mt-2 h-1.5 overflow-hidden rounded-full ${tone === "dark" ? "bg-white/15" : "bg-line"}`}>
          <div className="h-full rounded-full bg-[#facc15] transition-[width] duration-1000" style={{ width: `${percent}%` }} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Hediye RemiPara penceresi: panelden hediye tanımlanan müşteri siteye girince bir kez görür.
 * Remi tutarı parmağıyla gösterir; hediyenin 7 günlük süresi canlı sayılır.
 */
export function GiftPopup({ gifts, firstName, reminder = false }: { gifts: Gift[]; firstName: string; reminder?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const total = gifts.reduce((sum, gift) => sum + gift.remainingKurus, 0);
  const message = gifts.find((gift) => gift.message)?.message;
  const soonest = [...gifts].sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))[0]?.expiresAt ?? null;

  useEffect(() => {
    if (!gifts.length) return;
    // Sayfa açılır açılmaz değil, kısa bir an sonra: müşteri önce nerede olduğunu görsün.
    const timer = setTimeout(() => dialog.current?.showModal(), 900);
    return () => clearTimeout(timer);
  }, [gifts.length]);

  if (!gifts.length) return null;
  const close = () => {
    dialog.current?.close();
    void markGiftsSeenAction();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="hediye-baslik"
      onCancel={() => void markGiftsSeenAction()}
      className="gift-pop m-auto w-[min(460px,calc(100vw-24px))] overflow-visible bg-transparent p-0 backdrop:bg-[#052e16]/60 backdrop:backdrop-blur-sm"
    >
      <div className="relative overflow-hidden rounded-[28px] bg-[#14532d] px-5 pt-6 pb-6 text-white shadow-2xl sm:px-7">
        <span aria-hidden className="absolute -top-28 right-0 size-72 rounded-full bg-[#facc15]/15 blur-2xl" />
        {COINS.map((coin, index) => (
          <span key={index} aria-hidden className="gift-coin absolute top-full block" style={{ left: coin.left, animationDelay: coin.delay, width: coin.size, height: coin.size }}>
            <PointsIcon className="size-full opacity-60" />
          </span>
        ))}
        <button type="button" onClick={close} aria-label="Kapat" className="absolute top-3 right-3 z-10 flex size-10 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white">
          <X aria-hidden className="size-5" />
        </button>

        <p className="relative text-sm font-semibold text-[#fde68a]">{reminder ? "Remi hatırlatıyor" : "Remi'den sana hediye"}</p>
        <h2 id="hediye-baslik" className="relative mt-0.5 font-display text-2xl leading-tight font-semibold">
          {reminder ? (firstName ? `${firstName}, cüzdanında hediye` : "Cüzdanında hediye") : firstName ? `${firstName}, cüzdanına` : "Cüzdanına"}
        </h2>

        {/* Remi solda, parmağıyla sağdaki tutarı gösteriyor */}
        <div className="relative mt-3 grid grid-cols-[112px_minmax(0,1fr)] items-center gap-2 sm:grid-cols-[132px_minmax(0,1fr)]">
          <RemiCheer className="block h-auto w-full drop-shadow-[0_10px_18px_rgba(0,0,0,0.35)]" />
          <div className="min-w-0">
            <p className="price font-display leading-none font-bold text-white">
              <span className="text-[clamp(46px,12vw,60px)]">{fmt(total)}</span>
              <span className="ml-1.5 text-[22px] text-white/90">RemiPara</span>
            </p>
            <p className="mt-1 font-display text-[28px] leading-none font-bold text-[#facc15]">{reminder ? "seni bekliyor!" : "yükledik!"}</p>
            <p className="mt-2 text-[13px] leading-snug text-white/75">1 RemiPara = 1 TL. Sepette indirim olarak kullan.</p>
          </div>
        </div>

        {soonest && (
          <div className="relative mt-4 rounded-2xl bg-black/20 p-3">
            <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-[#fde68a]">
              <Timer aria-hidden className="size-4" /> Hediyen 7 gün geçerli, sonra silinir
            </p>
            <CountdownBoxes until={soonest} />
          </div>
        )}

        {message && <p className="relative mx-auto mt-3 rounded-2xl bg-white/10 px-4 py-2.5 text-center text-[15px] italic">“{message}”</p>}

        <Link href="/sepet" onClick={close} className="btn relative mt-5 min-h-[52px] w-full bg-[#facc15] text-base text-[#14532d] hover:bg-[#fde047]">
          Hemen kullan
        </Link>
        <Link href="/hesabim/puanlarim" onClick={close} className="relative mt-1 flex min-h-11 items-center justify-center text-sm font-medium text-white/80 underline">
          Cüzdanımı gör
        </Link>
      </div>
    </dialog>
  );
}
