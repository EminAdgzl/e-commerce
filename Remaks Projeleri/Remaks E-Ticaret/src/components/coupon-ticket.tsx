"use client";

import { Check, Copy, ShoppingBag, Timer } from "lucide-react";
import { useState } from "react";
import { useCart } from "./cart-context";
import { useCountdown } from "./gift-popup";

/** Bilet biçiminde kişiye özel kupon/kampanya: kod, kopyala, sepete uygula ve kalan süre. */
export function CouponTicket({ name, description, code, endsAt }: { name: string; description: string; code: string | null; endsAt: string | null }) {
  const { coupon, setCoupon } = useCart();
  const [copied, setCopied] = useState(false);
  const time = useCountdown(endsAt);
  const applied = code !== null && coupon === code;
  const left = time ? (time.days > 0 ? `${time.days} gün ${time.hours} saat kaldı` : `${time.hours} saat ${time.minutes} dk kaldı`) : null;

  return (
    <li className="relative flex overflow-hidden rounded-[22px] bg-white ring-1 ring-line">
      {/* Bilet sapı: sol renkli şerit ve kesik delikler */}
      <span aria-hidden className="w-2.5 shrink-0 bg-[#e0a93b]" />
      <span aria-hidden className="absolute top-1/2 left-[-10px] size-5 -translate-y-1/2 rounded-full bg-paper ring-1 ring-line" />
      <div className="min-w-0 flex-1 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="min-w-0 font-semibold leading-snug">{name.replace(/^Çark ödülü: /, "Çark ödülün: ")}</p>
          {left && (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent-tint px-2 py-0.5 text-[12px] font-semibold text-accent" suppressHydrationWarning>
              <Timer aria-hidden className="size-3.5" /> {left}
            </span>
          )}
        </div>
        {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
        {code ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="rounded-xl border-2 border-dashed border-[#e0a93b] bg-[#fffbeb] px-3 py-1.5 font-display text-base font-semibold tracking-wider">{code}</code>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(code);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-ink/80 hover:bg-paper"
            >
              {copied ? <Check aria-hidden className="size-4 text-stock" /> : <Copy aria-hidden className="size-4" />} {copied ? "Kopyalandı" : "Kopyala"}
            </button>
            <button
              type="button"
              disabled={applied}
              onClick={() => setCoupon(code)}
              className="btn ml-auto min-h-10 bg-ink px-4 text-sm text-white hover:bg-ink/90 disabled:bg-stock disabled:opacity-100"
            >
              {applied ? <><Check aria-hidden className="size-4" /> Sepette</> : <><ShoppingBag aria-hidden className="size-4" /> Sepete uygula</>}
            </button>
          </div>
        ) : (
          <p className="mt-2 text-[13px] font-semibold text-stock">Kod gerekmez, sepette kendiliğinden uygulanır.</p>
        )}
      </div>
    </li>
  );
}
