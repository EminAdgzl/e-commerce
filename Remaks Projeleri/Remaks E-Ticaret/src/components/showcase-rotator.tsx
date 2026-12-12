"use client";

import { Eye, PackageCheck, Star, TrendingUp, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ProductCardData } from "@/lib/catalog";
import type { ShowcaseLabel } from "@/lib/merchandising";
import { ProductVisual } from "./product-visual";

type Item = ProductCardData & { label: ShowcaseLabel };

const ICON: Record<ShowcaseLabel, LucideIcon> = { "En çok satan": TrendingUp, "En çok ziyaret edilen": Eye, "En çok değerlendirilen": Star };
// Telefonda küçük karelere sığsın diye kısa adlar.
const SHORT: Record<ShowcaseLabel, string> = { "En çok satan": "Çok satan", "En çok ziyaret edilen": "Çok bakılan", "En çok değerlendirilen": "Çok yorumlanan" };
const SLOTS = 3;
const EVERY_MS = 3200;

/**
 * Üç kareli kolaj: en çok satan, en çok ziyaret edilen ve en çok değerlendirilen ürünler arasında
 * sırayla birer kare değişir. Hareket azaltma tercihinde ve sekme arka plandayken durur.
 */
export function ShowcaseRotator({ items }: { items: Item[] }) {
  const [shown, setShown] = useState(() => items.slice(0, SLOTS).map((_, i) => i));
  const tick = useRef(0);
  // Havuzda en son gösterilen sıra: havuz baştan sona dolaşılır, sonra başa döner.
  const cursor = useRef(SLOTS - 1);

  useEffect(() => {
    if (items.length <= SLOTS) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      // Kareler sırayla değişir: büyük kare, sağ üst, sağ alt.
      const slot = tick.current % SLOTS;
      tick.current += 1;
      setShown((current) => {
        // Sıradaki ürün: ekranda olmayan ilk ürün, en son gösterilenden sonra.
        let next = (cursor.current + 1) % items.length;
        while (current.includes(next)) next = (next + 1) % items.length;
        cursor.current = next;
        const copy = [...current];
        copy[slot] = next;
        return copy;
      });
    }, EVERY_MS);
    return () => window.clearInterval(timer);
  }, [items.length]);

  if (items.length < SLOTS) return null;

  return (
    <div className="relative mx-auto grid w-full max-w-[640px] grid-cols-[1.25fr_1fr] grid-rows-2 gap-3 lg:mr-0">
      {shown.map((index, slot) => {
        const item = items[index];
        const variant = item.variants[0];
        const Icon = ICON[item.label];
        return (
          <Link
            key={slot}
            href={`/urun/${item.slug}`}
            className={`group relative block overflow-hidden rounded-[22px] bg-white ${slot === 0 ? "row-span-2" : "aspect-square"}`}
          >
            <span key={item.id} className="showcase-in absolute inset-0 block">
              <ProductVisual images={item.images} colorName={variant?.colorName ?? null} kind={item.artKind} colorHex={variant?.colorHex ?? "#ccc"} alt={item.name} className="block size-full transition-transform duration-700 group-hover:scale-[1.04]" />
            </span>
            <span className="absolute top-2 left-2 flex items-center gap-1.5 rounded-full bg-[#1c1917]/85 px-2.5 py-1 text-[12px] font-semibold whitespace-nowrap text-white backdrop-blur sm:top-3 sm:left-3">
              <Icon aria-hidden className="size-3.5 shrink-0 text-[#e0a93b]" />
              <span className="sm:hidden">{SHORT[item.label]}</span>
              <span className="hidden sm:inline">{item.label}</span>
            </span>
          </Link>
        );
      })}
      {/* Büyük karenin altına, kolajın içine hizalı. */}
      <span className="pointer-events-none absolute bottom-3 left-3 flex max-w-[calc(55%-24px)] items-center gap-3 rounded-2xl bg-white/95 px-3.5 py-2.5 text-ink shadow-xl shadow-black/25 backdrop-blur">
        <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-[#1c1917] text-[#e0a93b] sm:flex"><PackageCheck aria-hidden className="size-5" /></span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold">Karışık ürün olur</span>
          <span className="hidden text-[12px] leading-snug text-muted sm:block">Toplam adet kademeni belirler</span>
        </span>
      </span>
    </div>
  );
}
