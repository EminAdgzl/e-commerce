"use client";

import { Check, Layers, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { formatTry } from "@/lib/money";
import { useCart } from "./cart-context";
import { ProductVisual } from "./product-visual";

type Item = { id: number; name: string; slug: string; variantId: number; priceKurus: number; image: string | null; artKind: string; colorHex: string };

/**
 * "Takımı tamamla" kartı: setin ürünleri, ayrı ayrı ve set fiyatı, eksik parçaları tek dokunuşla sepete ekleme.
 * İndirim sepette kampanya motorunca uygulanır; buradaki rakam aynı yüzdeyle hesaplanan tahmindir.
 */
export function BundleCard({ items, currentId, percent, need, endsAt }: { items: Item[]; currentId: number; percent: number; need: number; endsAt: string | null }) {
  const { items: cart, add } = useCart();
  const [added, setAdded] = useState(false);
  const ordered = [...items].sort((a, b) => Number(b.id === currentId) - Number(a.id === currentId));
  const total = ordered.reduce((sum, item) => sum + item.priceKurus, 0);
  const saving = Math.round((total * percent) / 100);
  const others = ordered.filter((item) => item.id !== currentId);
  const all = need >= items.length;

  return (
    <section aria-labelledby="takim-baslik" className="rounded-2xl border-2 border-[#e0a93b] bg-[#fffbeb] p-3">
      <p id="takim-baslik" className="flex items-center gap-2 text-[15px] font-semibold 2xl:text-base">
        <Layers aria-hidden className="size-4 text-accent" /> Takımı tamamla, %{percent} kazan
      </p>
      <p className="mt-0.5 text-[13px] text-muted">
        {all ? "Setin tamamını birlikte alınca" : `Setten ${need} farklı ürün alınca`} hepsinde %{percent} indirim{endsAt ? `, ${new Date(endsAt).toLocaleDateString("tr-TR", { day: "numeric", month: "long" })} tarihine kadar` : ""}.
      </p>
      <ul className="mt-2.5 space-y-1.5">
        {ordered.map((item) => {
          const inCart = Object.keys(cart).some((key) => Number(key) === item.variantId);
          return (
            <li key={item.id} className="flex items-center gap-2.5 rounded-xl bg-white p-1.5 pr-2.5 ring-1 ring-[#fde68a]">
              <span className="block size-12 shrink-0 overflow-hidden rounded-lg bg-paper">
                <ProductVisual images={item.image ? [{ path: item.image, colorName: null }] : []} colorName={null} kind={item.artKind} colorHex={item.colorHex} thumbnail className="block size-full" />
              </span>
              <span className="min-w-0 flex-1">
                {item.id === currentId ? (
                  <span className="line-clamp-2 text-[13px] leading-snug font-medium">{item.name}</span>
                ) : (
                  <Link href={`/urun/${item.slug}`} className="line-clamp-2 text-[13px] leading-snug font-medium hover:underline">{item.name}</Link>
                )}
                <span className="price text-[12px] text-muted">{item.id === currentId ? "Bu ürün · " : inCart ? "Sepette · " : ""}{formatTry(item.priceKurus)}</span>
              </span>
              {inCart && <Check aria-label="Sepette" className="size-4 shrink-0 text-stock" />}
            </li>
          );
        })}
      </ul>
      <div className="price mt-3 flex items-baseline justify-between gap-2">
        <span className="text-[13px] text-muted">Set fiyatı <s>{formatTry(total)}</s></span>
        <span className="font-display text-xl font-bold text-deal">{formatTry(total - saving)}</span>
      </div>
      <p className="price text-right text-[12px] font-semibold text-deal">{formatTry(saving)} kazanırsın</p>
      <button
        type="button"
        onClick={() => {
          for (const item of ordered) if (!cart[item.variantId]) add(item.variantId, 1, item === ordered[ordered.length - 1]);
          setAdded(true);
        }}
        className="btn mt-2.5 min-h-11 w-full bg-accent text-sm text-white hover:bg-[#86500a]"
      >
        {added ? <><Check aria-hidden className="size-4" /> Takım sepette</> : <><ShoppingBag aria-hidden className="size-4" /> {others.length ? "Takımı sepete ekle" : "Sepete ekle"}</>}
      </button>
      <p className="mt-1.5 text-[12px] text-muted">İndirim sepette kendiliğinden düşer. Renk ve ölçüyü ürün sayfasından değiştirebilirsin.</p>
    </section>
  );
}
