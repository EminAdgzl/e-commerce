"use client";

import { SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useProductCount } from "./fit-finder";

// Sayıya etki etmeyen alanlar: sıralama ve sayfa.
const IGNORED = new Set(["sirala", "sayfa"]);

/**
 * Ürün listesi filtreleri. Masaüstünde solda sabit panel; telefonda "Filtrele" ile alttan açılan panel.
 * Seçim değiştikçe kaç ürün kalacağı canlı hesaplanır ("128 ürünü göster"); uygulayınca sayfa yenilenir.
 */
export function FilterPanel({ total, activeCount, clearHref, countBase, children }: { total: number; activeCount: number; clearHref: string; countBase: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  // Kullanıcı bir şey değiştirene kadar null: sayfadaki toplam gösterilir, istek atılmaz.
  const [query, setQuery] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const live = useProductCount(query);
  const count = query === null ? total : live;

  // Formdaki seçimlerden sorgu: sunucudaki sayıyla aynı filtre adları.
  const readForm = useCallback(() => {
    const form = panelRef.current?.closest("form");
    if (!form) return;
    const params = new URLSearchParams();
    for (const [key, value] of new FormData(form)) {
      if (!IGNORED.has(key) && typeof value === "string" && value.trim()) params.append(key, value.trim());
    }
    if (countBase) for (const [key, value] of new URLSearchParams(countBase)) params.set(key, value);
    setQuery(params.toString());
  }, [countBase]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    if (window.matchMedia("(max-width: 1023px)").matches) document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  const label = count === null ? "Gösteriliyor..." : count === 0 ? "Bu seçimle ürün yok" : `${count} ürünü göster`;

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)} className="btn btn-ghost min-h-12 w-full lg:hidden" aria-expanded={open} aria-controls="filtre-paneli">
        <SlidersHorizontal aria-hidden className="size-4" /> Filtrele
        {activeCount > 0 && <span className="price rounded-full bg-ink px-2 text-[12px] leading-5 font-semibold text-white">{activeCount}</span>}
      </button>

      {open && <button type="button" aria-label="Filtreleri kapat" onClick={() => setOpen(false)} className="fixed inset-0 z-[55] bg-black/45 lg:hidden" />}

      <div
        id="filtre-paneli"
        ref={panelRef}
        onChange={readForm}
        onInput={readForm}
        className={`${open ? "fixed inset-x-0 bottom-0 z-[60] flex max-h-[86dvh] flex-col rounded-t-[24px] bg-white shadow-2xl" : "hidden"} lg:sticky lg:top-32 lg:flex lg:max-h-[calc(100dvh-150px)] lg:flex-col lg:rounded-[20px] lg:border lg:border-line lg:bg-white lg:shadow-none`}
        role={open ? "dialog" : undefined}
        aria-modal={open ? true : undefined}
        aria-label="Filtreler"
      >
        <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-3 lg:hidden">
          <span aria-hidden className="absolute top-1.5 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-line" />
          <p className="font-display text-lg font-semibold">Filtrele</p>
          <button type="button" onClick={() => setOpen(false)} aria-label="Kapat" className="flex size-11 items-center justify-center rounded-full hover:bg-paper"><X aria-hidden className="size-5" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-4 lg:p-5">{children}</div>
        <div className="flex gap-2 border-t border-line bg-white px-5 py-3 pb-[calc(12px+env(safe-area-inset-bottom))] lg:rounded-b-[20px] lg:pb-3">
          <Link href={clearHref} className="btn btn-ghost min-h-12 shrink-0">Temizle</Link>
          <button type="submit" disabled={count === 0} aria-live="polite" className="btn btn-primary price min-h-12 flex-1 disabled:opacity-60">
            {label}
          </button>
        </div>
      </div>
    </div>
  );
}
