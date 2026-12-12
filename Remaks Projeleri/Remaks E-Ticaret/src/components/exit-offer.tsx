"use client";

import { ShoppingBag, Tag, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useCart } from "./cart-context";

const SEEN_KEY = "remaks-cikis-gosterildi";
const MIN_TIME_MS = 8000;

export type ExitCoupon = { title: string; text: string; code: string };

/**
 * Masaüstünde fare sekmeye doğru çıkınca oturumda bir kez açılır.
 * Sepette ürün varsa onu hatırlatır, yoksa yalnızca panelde tanımlı gerçek bir kuponu gösterir.
 * İkisi de yoksa hiç açılmaz. Geri düğmesine ve kapatmaya engel olmaz.
 */
export function ExitOffer({ coupon }: { coupon: ExitCoupon | null }) {
  const { count, ready, setCoupon, drawerOpen } = useCart();
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const [applied, setApplied] = useState(false);
  const blocked = !ready || drawerOpen || pathname.startsWith("/odeme") || pathname.startsWith("/sepet") || pathname.startsWith("/siparis");
  const hasMessage = count > 0 || coupon !== null;

  useEffect(() => {
    if (blocked || !hasMessage) return;
    const startedAt = Date.now();
    const leave = (event: MouseEvent) => {
      if (event.clientY > 0 || Date.now() - startedAt < MIN_TIME_MS) return;
      if (sessionStorage.getItem(SEEN_KEY) || document.querySelector("dialog[open]")) return;
      sessionStorage.setItem(SEEN_KEY, "1");
      dialog.current?.showModal();
    };
    document.documentElement.addEventListener("mouseleave", leave);
    return () => document.documentElement.removeEventListener("mouseleave", leave);
  }, [blocked, hasMessage]);

  const close = () => dialog.current?.close();

  return (
    <dialog
      ref={dialog}
      aria-label={count > 0 ? "Sepetin seni bekliyor" : "Kupon teklifi"}
      onClick={(event) => {
        if (event.target === dialog.current) close();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-[20px] bg-white p-0 text-ink backdrop:bg-black/50"
    >
      <div className="relative p-6">
        <button type="button" onClick={close} aria-label="Kapat" className="absolute top-3 right-3 flex size-11 items-center justify-center rounded-full hover:bg-paper">
          <X aria-hidden className="size-5" />
        </button>

        {count > 0 ? (
          <>
            <ShoppingBag aria-hidden className="size-8 text-accent" />
            <h2 className="mt-3 pr-8 text-2xl font-medium">Sepetin seni bekliyor</h2>
            <p className="price mt-1 text-muted">Sepetinde {count} ürün var. Tarayıcında saklı, istediğin zaman kaldığın yerden devam edebilirsin.</p>
          </>
        ) : (
          coupon && (
            <>
              <Tag aria-hidden className="size-8 text-accent" />
              <h2 className="mt-3 pr-8 text-2xl font-medium">{coupon.title}</h2>
              <p className="mt-1 text-muted">{coupon.text}</p>
            </>
          )
        )}

        {coupon && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-dashed border-accent bg-accent-tint p-3">
            <code className="font-display text-lg font-semibold">{coupon.code}</code>
            <button
              type="button"
              disabled={applied}
              onClick={() => {
                setCoupon(coupon.code);
                setApplied(true);
              }}
              className="btn btn-ghost !min-h-10 disabled:opacity-60"
            >
              {applied ? "Sepetine eklendi" : "Kuponu kullan"}
            </button>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2">
          {count > 0 ? (
            <Link href="/sepet" onClick={close} className="btn btn-primary min-h-[52px] text-base">Sepetime dön</Link>
          ) : (
            <Link href="/arama" onClick={close} className="btn btn-primary min-h-[52px] text-base">Ürünlere bak</Link>
          )}
          <button type="button" onClick={close} className="min-h-11 text-sm text-muted underline">Şimdilik kalsın</button>
        </div>
      </div>
    </dialog>
  );
}
