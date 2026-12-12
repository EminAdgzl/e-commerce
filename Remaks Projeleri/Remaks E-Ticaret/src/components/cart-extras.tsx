"use client";

import { Check, PiggyBank, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { Quote } from "@/lib/checkout/quote";
import type { ProductCardData } from "@/lib/catalog";
import { imageUrl, pickImages } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import { useCart } from "./cart-context";

/**
 * "Bu sepette kazancın": liste indirimi, kampanya/kupon, kargo ve RemiPara tek kutuda. Kazanılacak
 * RemiPara ayrıca yazar. Hiç kazanç yoksa kutu çıkmaz.
 */
export function SavingsCard({ quote }: { quote: Quote }) {
  const listSaving = quote.lines.reduce((sum, line) => sum + Math.max((line.comparePriceKurus ?? 0) - line.unitPriceKurus, 0) * line.quantity, 0);
  const shippingSaving = Math.max(quote.shippingBeforeDiscountKurus - quote.shippingKurus, 0);
  const rows = [
    { label: "Ürün indirimleri", kurus: listSaving },
    { label: "Kampanya ve kupon", kurus: quote.discountKurus },
    { label: "Kargo", kurus: shippingSaving },
    { label: "RemiPara", kurus: quote.pointsUsedKurus },
    { label: "Havale indirimi", kurus: quote.transferDiscountKurus },
  ].filter((row) => row.kurus > 0);
  const total = rows.reduce((sum, row) => sum + row.kurus, 0);
  // RemiPara yalnızca üyelere yüklenir: misafire "kazanacaksın" denmez (alttaki kart "üye olursan" der).
  const earn = quote.loyalty && quote.loyalty.balanceKurus !== null ? quote.loyalty.earnKurus + quote.loyalty.firstOrderBonusKurus : 0;
  if (total <= 0 && earn <= 0) return null;

  return (
    <section aria-label="Bu sepette kazancın" className="rounded-2xl bg-[#14532d] p-3.5 text-white">
      {total > 0 && (
        <>
          <p className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[14px] font-semibold"><PiggyBank aria-hidden className="size-5 text-[#facc15]" /> Bu sepette kazancın</span>
            <span className="price font-display text-2xl leading-none font-semibold text-[#facc15]">{formatTry(total)}</span>
          </p>
          <ul className="price mt-2 space-y-0.5 text-[13px] text-white/80">
            {rows.map((row) => (
              <li key={row.label} className="flex justify-between gap-2">
                <span>{row.label}</span>
                <span className="font-medium text-white">−{formatTry(row.kurus)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {earn > 0 && (
        <p className={`price text-[13px] text-white/85 ${total > 0 ? "mt-2 border-t border-white/15 pt-2" : ""}`}>
          Teslimde <strong className="text-[#facc15]">+{formatTry(earn)} RemiPara</strong> da kazanacaksın.
        </p>
      )}
    </section>
  );
}

/** "Bunu da ekle": sepete uyan birkaç ürün, tek dokunuşla stoktaki renk sepete girer. */
export function AddOnStrip({ products }: { products: ProductCardData[] }) {
  const { add } = useCart();
  const [added, setAdded] = useState<number[]>([]);
  if (!products.length) return null;
  return (
    <section aria-labelledby="bunu-da-ekle" className="rounded-[20px] border border-line bg-white p-3 md:p-4">
      <h2 id="bunu-da-ekle" className="text-[15px] font-semibold">Bunu da ekle</h2>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
        {products.map((product) => {
          const variant = product.variants.find((v) => v.stock > 0) ?? product.variants[0];
          if (!variant) return null;
          const image = pickImages(product.images, variant.colorName)[0]?.path ?? null;
          const done = added.includes(variant.id);
          return (
            <li key={product.id} className="flex items-center gap-3 rounded-xl bg-paper/60 p-2">
              <Link href={`/urun/${product.slug}?renk=${encodeURIComponent(variant.colorName)}`} className="block size-14 shrink-0 overflow-hidden rounded-lg bg-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {image && <img src={imageUrl(image, true)} alt="" loading="lazy" className="size-full object-contain" />}
              </Link>
              <span className="min-w-0 flex-1">
                <Link href={`/urun/${product.slug}`} className="line-clamp-2 text-[13px] leading-snug font-medium hover:underline">{product.name}</Link>
                <span className="price text-[14px] font-semibold">{formatTry(variant.priceKurus)}</span>
              </span>
              <button
                type="button"
                disabled={done}
                onClick={() => {
                  add(variant.id, 1, false);
                  setAdded((current) => [...current, variant.id]);
                }}
                aria-label={`${product.name} sepete ekle`}
                className={`flex size-11 shrink-0 items-center justify-center rounded-full transition-colors ${done ? "bg-stock text-white" : "bg-ink text-white hover:bg-accent"}`}
              >
                {done ? <Check aria-hidden className="size-5" /> : <Plus aria-hidden className="size-5" />}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
