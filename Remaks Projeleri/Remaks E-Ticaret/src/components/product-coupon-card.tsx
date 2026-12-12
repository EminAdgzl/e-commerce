"use client";

import { Check, Ticket } from "lucide-react";
import { formatTry } from "@/lib/money";
import { useCart } from "./cart-context";

/** Üründe geçerli kupon: sepette tek dokunuşla uygulanacak şekilde saklanır. */
export function ProductCouponCard({ code, title, savingKurus }: { code: string; title: string; savingKurus: number }) {
  const { coupon, setCoupon } = useCart();
  const applied = coupon === code;
  return (
    <section aria-label="Bu ürüne uygun kupon" className="rounded-2xl border border-dashed border-accent/60 bg-accent-tint p-3">
      <p className="flex items-center gap-1.5 text-[13px] font-semibold"><Ticket aria-hidden className="size-4 text-accent" /> Bu üründe kupon var</p>
      <p className="mt-1 font-mono text-[15px] font-semibold tracking-wide">{code}</p>
      <p className="text-[13px] text-ink/80">{title}</p>
      <p className="price text-[13px] font-semibold text-deal">{formatTry(savingKurus)} kazandırır</p>
      <button
        type="button"
        disabled={applied}
        onClick={() => setCoupon(code)}
        className={`btn mt-1.5 min-h-11 w-full text-sm ${applied ? "bg-green-100 text-stock" : "bg-brand text-white hover:bg-accent"}`}
      >
        {applied ? <><Check aria-hidden className="size-4" /> Sepetine işlendi</> : "Kuponu uygula"}
      </button>
    </section>
  );
}
