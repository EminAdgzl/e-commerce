"use client";

import { ArrowRight, Check, Ruler, ShoppingBag, Truck, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { availabilityOf } from "@/lib/availability";
import type { ProductCardData } from "@/lib/catalog";
import { imageUrl, pickImages } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import { bestInstallment, discountPercent } from "@/lib/pricing";
import { useCart } from "./cart-context";
import { SceneArt } from "./furniture-art";
import { QuantityField } from "./quantity-field";
import { RatingStars } from "./rating";
import { useStoreConfig } from "./store-config";

/**
 * Listeden çıkmadan ürüne hızlı bakış: fotoğraflar, renk ve ölçü seçimi, adet, sepete ekle.
 * Açıklama, yorum ve ölçü kontrolü için "Ürün sayfasına git".
 */
export function QuickView({ product, initialColor, onClose }: { product: ProductCardData; initialColor: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { add } = useCart();
  const config = useStoreConfig();
  const colors = useMemo(() => [...new Map(product.variants.map((v) => [v.colorName, v.colorHex])).entries()], [product.variants]);
  const sizes = useMemo(() => [...new Set(product.variants.map((v) => v.sizeLabel).filter((s): s is string => Boolean(s)))], [product.variants]);
  const [colorName, setColorName] = useState(initialColor);
  const [sizeLabel, setSizeLabel] = useState<string | null>(product.variants.find((v) => v.colorName === initialColor)?.sizeLabel ?? null);
  const [quantity, setQuantity] = useState(1);
  const [slide, setSlide] = useState(0);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  const variant = product.variants.find((v) => v.colorName === colorName && v.sizeLabel === sizeLabel) ?? product.variants.find((v) => v.colorName === colorName) ?? product.variants[0];
  const gallery = pickImages(product.images, variant.colorName);
  const current = Math.min(slide, Math.max(gallery.length - 1, 0));
  const stock = variant.stock;
  const availability = availabilityOf(stock, product.stockShipDays, product.productionDays);
  const discount = discountPercent(variant.priceKurus, variant.comparePriceKurus);
  const installment = bestInstallment(config.installments);
  const dimensions = product.widthCm && product.depthCm && product.heightCm ? `${product.widthCm} x ${product.depthCm} x ${product.heightCm} cm` : null;

  return (
    <dialog
      ref={dialog}
      aria-label={`${product.name} hızlı bakış`}
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current?.close()}
      className="m-auto w-[min(960px,calc(100vw-24px))] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-[24px] bg-white p-0 backdrop:bg-black/50"
    >
      <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-6 md:p-6">
        <div className="min-w-0">
          <div className="stage aspect-[4/5] max-h-[min(70dvh,560px)] w-full overflow-hidden rounded-2xl">
            {gallery[current] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageUrl(gallery[current].path)} alt={`${product.name}, ${variant.colorName}`} className="size-full object-contain" />
            ) : (
              <SceneArt kind={product.artKind} color={variant.colorHex} title={product.name} className="block size-full" />
            )}
          </div>
          {gallery.length > 1 && (
            <div className="mt-2 flex gap-1.5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Görseller">
              {gallery.slice(0, 8).map((image, index) => (
                <button
                  key={image.path}
                  type="button"
                  aria-label={`Görsel ${index + 1}`}
                  aria-pressed={index === current}
                  onClick={() => setSlide(index)}
                  className={`h-16 w-12 shrink-0 overflow-hidden rounded-lg border-2 bg-paper ${index === current ? "border-ink" : "border-transparent hover:border-line"}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={imageUrl(image.path, true)} alt="" className="size-full object-contain" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="min-w-0">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-xl font-medium leading-snug md:text-2xl">{product.name}</h2>
            <button type="button" onClick={() => dialog.current?.close()} aria-label="Kapat" className="-mt-1 -mr-1 flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-paper">
              <X aria-hidden className="size-5" />
            </button>
          </div>
          {product.ratingCount > 0 && <div className="mt-1"><RatingStars sum={product.ratingSum} count={product.ratingCount} /></div>}

          <div className="price mt-3 flex flex-wrap items-center gap-x-2.5">
            {discount !== null && variant.comparePriceKurus && <s className="text-muted">{formatTry(variant.comparePriceKurus)}</s>}
            <span className={`font-display text-3xl font-semibold leading-none ${discount !== null ? "text-deal" : ""}`}>{formatTry(variant.priceKurus)}</span>
            {discount !== null && <span className="rounded-full bg-deal-strong px-2.5 py-0.5 text-[13px] font-semibold text-white">%{discount} indirim</span>}
          </div>
          {installment && <p className="price mt-1 text-sm text-muted">{installment.months} x {formatTry(Math.ceil(variant.priceKurus / installment.months))} vade farksız taksit</p>}

          <div className="mt-4" role="radiogroup" aria-label="Renk">
            <p className="mb-1.5 text-[15px]"><span className="text-muted">Renk:</span> <span className="font-medium">{colorName}</span></p>
            <div className="flex flex-wrap gap-2">
              {colors.map(([option, hex]) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-label={option}
                  aria-checked={option === colorName}
                  title={option}
                  onClick={() => {
                    setColorName(option);
                    setSlide(0);
                  }}
                  className="swatch h-11 w-9"
                  style={{ "--swatch": hex } as React.CSSProperties}
                />
              ))}
            </div>
          </div>

          {sizes.length > 0 && (
            <div className="mt-3" role="radiogroup" aria-label="Ölçü">
              <p className="mb-1.5 text-[15px] text-muted">Ölçü (cm)</p>
              <div className="flex flex-wrap gap-2">
                {sizes.map((size) => (
                  <button
                    key={size}
                    type="button"
                    role="radio"
                    aria-checked={size === variant.sizeLabel}
                    onClick={() => setSizeLabel(size)}
                    className={`price min-h-11 rounded-full border px-4 text-[15px] ${size === variant.sizeLabel ? "border-ink bg-ink font-medium text-white" : "border-line bg-white hover:border-ink"}`}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>
          )}

          <ul className="mt-4 space-y-1 text-[15px]">
            <li className={`flex items-start gap-2 font-medium ${availability.inStock ? "text-stock" : "text-made"}`}>
              <Truck aria-hidden className="mt-0.5 size-4 shrink-0" /> {availability.label}
            </li>
            {dimensions && (
              <li className="price flex items-start gap-2">
                <Ruler aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" /> {dimensions}
              </li>
            )}
          </ul>

          <div className="mt-4 flex gap-2">
            <span className="flex w-16 rounded-full border border-line bg-white focus-within:border-ink">
              <QuantityField name={product.name} value={quantity} onChange={setQuantity} className="w-full" />
            </span>
            <button
              type="button"
              onClick={() => {
                add(variant.id, quantity, false);
                setAdded(true);
                setTimeout(() => setAdded(false), 1600);
              }}
              className={`btn min-h-12 flex-1 text-base text-white ${added ? "bg-stock" : "bg-accent hover:bg-[#86500a]"}`}
            >
              {added ? <Check aria-hidden className="size-5" /> : <ShoppingBag aria-hidden className="size-5" />}
              {added ? "Sepete eklendi" : "Sepete ekle"}
            </button>
          </div>
          {added && (
            <Link href="/sepet" className="mt-2 flex min-h-11 items-center justify-center gap-1.5 text-[15px] font-semibold text-accent hover:underline">
              Sepete git <ArrowRight aria-hidden className="size-4" />
            </Link>
          )}
          <Link href={`/urun/${product.slug}?renk=${encodeURIComponent(variant.colorName)}`} className="btn btn-ghost mt-2 min-h-11 w-full">
            Ürün sayfasına git: açıklama, ölçüler, yorumlar
          </Link>
        </div>
      </div>
    </dialog>
  );
}
