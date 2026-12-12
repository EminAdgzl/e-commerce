"use client";

import { Check, ChevronLeft, ChevronRight, Eye, Plus, Ruler, ShoppingBag, Truck } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { availabilityOf } from "@/lib/availability";
import type { ProductCardData } from "@/lib/catalog";
import { formatTry } from "@/lib/money";
import { imageUrl, pickImages } from "@/lib/media-url";
import { QuickView } from "./quick-view";
import { bestInstallment, discountPercent } from "@/lib/pricing";
import { useCart } from "./cart-context";
import { imageAlt } from "@/lib/seo";
import { BadgeStack } from "./product-badges";
import { ProductVisual } from "./product-visual";
import { RatingStars } from "./rating";
import { useStoreConfig } from "./store-config";
import { CompareButton, FavoriteButton } from "./store-lists";

const LOW_STOCK = 5;
const MAX_SWATCHES = 5;

export function ProductCard({ product }: { product: ProductCardData }) {
  const { add } = useCart();
  const config = useStoreConfig();
  const [added, setAdded] = useState(false);
  const [quick, setQuick] = useState(false);
  const colors = useMemo(() => {
    const seen = new Map<string, ProductCardData["variants"][number]>();
    for (const variant of product.variants) {
      if (!seen.has(variant.colorName)) seen.set(variant.colorName, variant);
    }
    return [...seen.values()];
  }, [product.variants]);

  // Kart, varsa stoktaki bir renkle açılır; "yalnızca stoktakiler" filtresiyle tutarlı olur.
  const [selected, setSelected] = useState(colors.find((c) => c.stock > 0) ?? colors[0]);
  if (!selected) return null;

  const stock = product.variants.filter((v) => v.colorName === selected.colorName).reduce((sum, v) => sum + v.stock, 0);
  const availability = availabilityOf(stock, product.stockShipDays, product.productionDays);
  const discount = discountPercent(selected.priceKurus, selected.comparePriceKurus);
  const hasSizes = product.variants.some((v) => v.sizeLabel);
  const installment = bestInstallment(config.installments);
  const freeShipping = config.freeShipMinKurus > 0 && selected.priceKurus >= config.freeShipMinKurus;
  // Fareyle üstüne gelince ürünün ikinci fotoğrafı (arka, iç, ortam) görünür.
  const second = pickImages(product.images, selected.colorName)[1];
  const dimensions = product.widthCm && product.depthCm && product.heightCm ? `${product.widthCm} x ${product.depthCm} x ${product.heightCm} cm` : null;

  return (
    <article className="group flex flex-col">
      <div className="stage relative @container">
        <Link href={`/urun/${product.slug}`} className="block aspect-[2/3]" tabIndex={-1} aria-hidden>
          <ProductVisual
            images={product.images}
            colorName={selected.colorName}
            kind={product.artKind}
            colorHex={selected.colorHex}
            alt={imageAlt(product.name, selected.colorName)}
            thumbnail
            scene
            className={`block size-full transition-transform duration-300 ${second ? "" : "group-hover:scale-[1.04]"}`}
          />
          {second && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageUrl(second.path, true)}
              alt=""
              loading="lazy"
              decoding="async"
              className="pointer-events-none absolute inset-0 hidden size-full bg-paper object-contain opacity-0 transition-opacity duration-300 group-hover:opacity-100 md:block"
            />
          )}
        </Link>

        <div className="pointer-events-none absolute top-2 left-2 flex max-w-[calc(100%-3.25rem)] md:max-w-[calc(100%-3.75rem)] flex-col items-start gap-1 md:top-3 md:left-3">
          <BadgeStack badges={product.badges} />
          {discount !== null && <span className="price inline-flex h-6 items-center rounded-full bg-deal-strong px-2.5 text-[11px] font-bold text-white shadow-sm md:text-xs">%{discount} indirim</span>}
          {stock > 0 && stock <= LOW_STOCK && <span className="price inline-flex h-6 items-center rounded-full bg-white px-2.5 text-[11px] font-bold text-danger shadow-sm ring-1 ring-black/5 md:text-xs">Son {stock} adet</span>}
        </div>

        <div className="absolute top-1.5 right-1.5 flex flex-col items-center gap-1.5 md:top-2 md:right-2">
          <FavoriteButton productId={product.id} name={product.name} className="!size-10" />
          <span className="hidden size-10 items-center justify-center rounded-full bg-white/90 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 md:flex"><CompareButton productId={product.id} /></span>
        </div>

        {dimensions && (
          <span className="price pointer-events-none absolute bottom-16 left-3 hidden items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-xs font-medium opacity-0 transition-opacity group-hover:opacity-100 md:flex">
            <Ruler aria-hidden className="size-3.5" />
            {dimensions}
          </span>
        )}

        {/* Alt düğme sırası: hızlı bak ve sepete ekle yan yana durur, hiçbir genişlikte üst üste binmez. */}
        <div className="absolute inset-x-2 bottom-2 flex items-center justify-end gap-1.5 md:inset-x-3 md:bottom-3">
          <button
            type="button"
            onClick={() => setQuick(true)}
            aria-label={`${product.name} hızlı bakış`}
            title="Hızlı bak"
            className="hidden h-11 min-w-11 items-center justify-center gap-1.5 rounded-full bg-white/95 px-3 text-sm font-semibold text-ink opacity-0 shadow-sm ring-1 ring-black/5 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-white md:flex"
          >
            <Eye aria-hidden className="size-[18px] shrink-0" />
            <span className="hidden whitespace-nowrap @[18rem]:inline">Hızlı bak</span>
          </button>
          {hasSizes ? (
            <Link
              href={`/urun/${product.slug}`}
              aria-label={`${product.name} ölçü seç`}
              className="flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full bg-brand px-3 text-sm font-semibold whitespace-nowrap text-white shadow-sm transition-colors hover:bg-accent"
            >
              <Plus aria-hidden className="size-5 shrink-0" />
              <span className="hidden group-hover:@[13rem]:inline">Ölçü seç</span>
            </Link>
          ) : (
            <button
              type="button"
              aria-label={`${product.name}, ${selected.colorName} sepete ekle`}
              onClick={() => {
                add(selected.id, 1);
                setAdded(true);
                setTimeout(() => setAdded(false), 1400);
              }}
              className={`flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold whitespace-nowrap text-white shadow-sm transition-colors ${added ? "bg-stock" : "bg-brand hover:bg-accent"}`}
            >
              {added ? <Check aria-hidden className="size-5 shrink-0" /> : <ShoppingBag aria-hidden className="size-5 shrink-0" />}
              <span className="hidden group-hover:@[13rem]:inline">{added ? "Eklendi" : "Sepete ekle"}</span>
            </button>
          )}
        </div>
        {quick && <QuickView product={product} initialColor={selected.colorName} onClose={() => setQuick(false)} />}
      </div>

      {/* Kartlar yan yana hizalı dursun diye her satırın yeri sabit: tek renkli üründe de renk satırı,
          puanı olmayanda puan satırı, indirimsizde indirim satırı aynı yüksekliği kaplar. */}
      <div className="mt-2 flex h-7 items-center gap-1.5" role="group" aria-label={`${product.name} renkleri`}>
          {colors.slice(0, MAX_SWATCHES).map((color) => (
            <button
              key={color.id}
              type="button"
              title={color.colorName}
              aria-label={color.colorName}
              aria-pressed={color.colorName === selected.colorName}
              onClick={() => setSelected(color)}
              className="swatch relative size-6 rounded-full after:absolute after:-inset-1.5 after:content-['']"
              style={{ "--swatch": color.colorHex } as React.CSSProperties}
            />
          ))}
          {colors.length > MAX_SWATCHES && <span className="price text-xs text-muted">+{colors.length - MAX_SWATCHES}</span>}
      </div>

      <Link href={`/urun/${product.slug}`} className="mt-1.5 line-clamp-2 min-h-[2.75em] text-sm font-medium leading-snug hover:underline md:text-[15px]">
        {product.name}
      </Link>
      <div className="mt-0.5 h-5">
        <RatingStars sum={product.ratingSum} count={product.ratingCount} />
      </div>

      {/* İndirimde: önceki fiyat üstü çizili, yeni fiyat ve müşterinin kazancı yeşil. */}
      {/* Her kartta aynı düzen: 1) eski fiyat + yüzde, 2) fiyat, 3) indirim tutarı. İndirimsizde 1 ve 3 boş yer tutar. */}
      <div className="price mt-1 flex h-5 items-center gap-1.5 whitespace-nowrap">
        {discount !== null && selected.comparePriceKurus && (
          <>
            <s className="text-xs text-muted md:text-sm">{formatTry(selected.comparePriceKurus)}</s>
            <span className="rounded-md bg-deal-tint px-1.5 py-0.5 text-[11px] leading-none font-semibold text-deal">%{discount}</span>
          </>
        )}
      </div>
      <span className={`price font-display block text-lg leading-tight font-semibold whitespace-nowrap md:text-xl ${discount !== null ? "text-deal" : ""}`}>{formatTry(selected.priceKurus)}</span>
      <p className="price min-h-[1.5em] text-xs font-semibold text-deal md:text-[13px]">
        {discount !== null && selected.comparePriceKurus ? `${formatTry(selected.comparePriceKurus - selected.priceKurus)} indirim` : ""}
      </p>
      {installment && (
        <p className="price hidden text-[13px] text-muted md:block">
          {installment.months} x {formatTry(Math.ceil(selected.priceKurus / installment.months))} vade farksız
        </p>
      )}

      <p className={`mt-0.5 flex items-start gap-1 text-xs md:text-[13px] ${availability.inStock ? "text-stock" : "text-made"}`}>
        <Truck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>
          {availability.label}
          {freeShipping && <span className="font-semibold">, kargo ücretsiz</span>}
        </span>
      </p>
      
    </article>
  );
}

export function ProductGrid({ products }: { products: ProductCardData[] }) {
  return (
    <div className="product-grid">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
    </div>
  );
}

/**
 * Yatay ürün rafı: ekran genişledikçe aynı anda daha çok ürün görünür, az ürün varsa satırı doldurur.
 * `ranked` gerçek sıralama listelerinde büyük sıra numarasını açar.
 */
export function ProductRail({ products, label, ranked }: { products: ProductCardData[]; label: string; ranked?: boolean }) {
  const ref = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  useEffect(() => {
    const rail = ref.current;
    if (!rail) return;
    const update = () => {
      setEdges({ start: rail.scrollLeft <= 4, end: rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 4 });
    };
    update();
    rail.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(rail);
    return () => {
      rail.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [products.length]);

  const page = (direction: 1 | -1) => {
    const rail = ref.current;
    if (!rail) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    rail.scrollBy({ left: direction * rail.clientWidth * 0.9, behavior: smooth ? "smooth" : "auto" });
  };

  const arrow = "absolute top-[28%] z-10 hidden size-12 items-center justify-center rounded-full bg-white text-ink shadow-lg shadow-black/20 transition-colors hover:bg-brand hover:text-white md:flex";

  return (
    <div className="relative">
      <ul ref={ref} className={`rail ${ranked ? "rail-ranked" : ""}`} aria-label={label}>
        {products.map((product, index) => (
          <li key={product.id}>
            {ranked && (
              <>
                <span aria-hidden className="rank-number">{index + 1}</span>
                <span className="sr-only">{index + 1}. sıra</span>
              </>
            )}
            <ProductCard product={product} />
          </li>
        ))}
      </ul>
      {!edges.start && (
        <button type="button" aria-label={`${label}: önceki ürünler`} onClick={() => page(-1)} className={`${arrow} left-1`}>
          <ChevronLeft aria-hidden className="size-6" />
        </button>
      )}
      {!edges.end && (
        <button type="button" aria-label={`${label}: sonraki ürünler`} onClick={() => page(1)} className={`${arrow} right-1`}>
          <ChevronRight aria-hidden className="size-6" />
        </button>
      )}
    </div>
  );
}
