"use client";

import { CalendarClock, Check, Eye, Flame, ChevronLeft, ChevronRight, MessageCircle, Play, Ruler, ShoppingBag, Truck, Zap } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { addBusinessDays, availabilityOf, splitFulfillment } from "@/lib/availability";
import type { CardVariant } from "@/lib/catalog";
import { imageUrl, pickImages, type ProductImageRef } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import { formatPoints, orderEarnKurus } from "@/lib/points";
import { track } from "@/lib/track";
import { bestInstallment, discountPercent, transferPrice } from "@/lib/pricing";
import type { SiteSettings } from "@/lib/settings";
import { useCart } from "./cart-context";
import { PointsIcon } from "./points-icon";
import { QuantityField } from "./quantity-field";
import { DimensionDrawing } from "./fit-checker";
import { ImageLightbox } from "./image-lightbox";
import { SceneArt } from "./furniture-art";
import { InstallmentTable } from "./installment-table";
import { useStoreConfig } from "./store-config";
import { RegistryButton } from "./product-extras";

const LOW_STOCK = 5;

export function BuyBox({
  name,
  artKind,
  variants,
  images,
  stockShipDays,
  productionDays,
  installments,
  transferPercent = 0,
  initialColor,
  loyalty,
  dimensions,
  video = null,
  rating,
  favorite,
  compare,
  side,
  badges,
  badgeLine,
  extras,
  interest,
  children,
}: {
  name: string;
  artKind: string;
  variants: CardVariant[];
  images: ProductImageRef[];
  stockShipDays: number;
  productionDays: number;
  installments: SiteSettings["installments"];
  // Havale/EFT indirimi yüzdesi; 0 ise gösterilmez.
  transferPercent?: number;
  initialColor?: string | null;
  // Puan sistemi açıksa: kazanım kuralı ve giriş yapan müşterinin bakiyesi (misafirde null).
  loyalty?: { earnPercent: number; perOrderPoints: number; earnTiers: { upToKurus: number | null; percent: number }[]; signupPoints: number; balanceKurus: number | null };
  dimensions: { widthCm: number; depthCm: number; heightCm: number } | null;
  // Ürün videosu (YouTube/Vimeo gömme adresi): galeride fotoğraflardan sonra bir kare olarak oynar.
  video?: string | null;
  rating?: React.ReactNode;
  favorite?: React.ReactNode;
  compare?: React.ReactNode;
  side?: React.ReactNode;
  // Görselin sol üstündeki etiketler ve başlığın üstündeki satır ("En çok satan ... #1").
  badges?: React.ReactNode;
  badgeLine?: React.ReactNode;
  // Ev listesi düğmesi (seçili renk/adetle çalışır).
  extras?: { productPath: string };
  // Gerçek ilgi sayıları: son 2 günde sepete eklenme, bugün görüntülenme (eşiğin altındaysa 0, gösterilmez).
  interest?: { adds: number; views: number };
  children?: React.ReactNode;
}) {
  const { add } = useCart();
  const router = useRouter();
  const config = useStoreConfig();
  const colors = useMemo(() => [...new Map(variants.map((v) => [v.colorName, v.colorHex])).entries()], [variants]);
  const sizes = useMemo(() => [...new Set(variants.map((v) => v.sizeLabel).filter((s): s is string => Boolean(s)))], [variants]);

  // Reklamdan/katalogdan ?renk= ile gelindiyse o renk seçili açılır (Google fiyat ve rengin eşleşmesini ister).
  const initial = (initialColor ? variants.find((v) => v.colorName === initialColor) : undefined) ?? variants.find((v) => v.stock > 0) ?? variants[0];
  const [colorName, setColorName] = useState(initial.colorName);
  const [sizeLabel, setSizeLabel] = useState(initial.sizeLabel);
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const [slide, setSlide] = useState(0);
  const [barVisible, setBarVisible] = useState(false);
  const buyRow = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLUListElement>(null);
  const [buying, setBuying] = useState(false);

  useEffect(() => {
    const row = buyRow.current;
    if (!row) return;
    // Dar ekranda satır gizlidir, bu yüzden çubuk hep görünür: sayfa kısalır, düğme hep elin altındadır.
    const observer = new IntersectionObserver(([entry]) => setBarVisible(!entry.isIntersecting));
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  const variant =
    variants.find((v) => v.colorName === colorName && v.sizeLabel === sizeLabel) ?? variants.find((v) => v.colorName === colorName) ?? variants[0];

  const gallery = pickImages(images, variant.colorName);
  // Görünümler: fotoğraflar (yoksa oda çizimi) ve ölçü çizimi.
  const photoCount = Math.max(gallery.length, 1);
  // Sıra: fotoğraflar, video, ölçü çizimi.
  const videoIndex = video ? photoCount : -1;
  const dimensionIndex = dimensions ? photoCount + (video ? 1 : 0) : -1;
  const slideCount = photoCount + (video ? 1 : 0) + (dimensions ? 1 : 0);
  const current = slide < slideCount ? slide : 0;
  const availability = availabilityOf(variant.stock, stockShipDays, productionDays);
  const discount = discountPercent(variant.priceKurus, variant.comparePriceKurus);
  const split = splitFulfillment(quantity, variant.stock);
  const installment = bestInstallment(installments);
  const lineTotal = variant.priceKurus * quantity;
  const earnKurus = loyalty ? orderEarnKurus(lineTotal, loyalty) : 0;
  const shipDays = split.toProduce > 0 ? productionDays : stockShipDays;
  const shipDate = addBusinessDays(new Date(), shipDays).toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long", timeZone: "Europe/Istanbul" });
  const freeShipRemaining = config.freeShipMinKurus - lineTotal;

  const trackAdd = () => track("add_to_cart", { items: [{ id: variant.sku, name, priceKurus: variant.priceKurus, quantity, variant: variant.colorName }], valueKurus: variant.priceKurus * quantity });
  const addToCart = () => {
    add(variant.id, quantity);
    trackAdd();
    setAdded(true);
    setTimeout(() => setAdded(false), 1400);
  };

  // Sepete sessizce eklenir ve sepet sayfası açılır: müşteri kuponunu ve RemiPara'sını orada görüp kullanır,
  // ödemeye sepetten geçer; doğrudan ödeme adımına gidilmez.
  const buyNow = () => {
    setBuying(true);
    add(variant.id, quantity, false);
    trackAdd();
    router.push("/sepet"); // kupon ve RemiPara sepette
  };

  // Büyük görsel penceresi ve geniş ekranda sürükleyerek geçiş.
  const [zoomAt, setZoomAt] = useState<number | null>(null);
  // Masaüstü büyüteç: fare görselin üstündeyken imlecin olduğu nokta 2,2 kat büyür.
  const [lens, setLens] = useState<{ x: number; y: number } | null>(null);
  const dragX = useRef<number | null>(null);
  const openZoom = (index: number) => {
    if (index < gallery.length) setZoomAt(index);
  };

  const goTo = (index: number) => {
    const next = (index + slideCount) % slideCount;
    setSlide(next);
    const list = scroller.current;
    if (list) {
      const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      list.scrollTo({ left: list.clientWidth * next, behavior: smooth ? "smooth" : "auto" });
    }
  };

  const arrowClass = "absolute top-1/2 z-10 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-ink shadow-md shadow-black/20 hover:bg-brand hover:text-white";
  const arrows = slideCount > 1 && (
    <>
      <button type="button" aria-label="Önceki görsel" onClick={() => goTo(current - 1)} className={`${arrowClass} left-2`}>
        <ChevronLeft aria-hidden className="size-6" />
      </button>
      <button type="button" aria-label="Sonraki görsel" onClick={() => goTo(current + 1)} className={`${arrowClass} right-2`}>
        <ChevronRight aria-hidden className="size-6" />
      </button>
    </>
  );

  const askText = encodeURIComponent(`Merhaba, ${name} (${variant.colorName}${variant.sizeLabel ? `, ${variant.sizeLabel}` : ""}) hakkında bilgi almak istiyorum.`);

  const slideView = (index: number, eager: boolean, zoomed: { x: number; y: number } | null = null) => {
    if (index === dimensionIndex && dimensions) return <DimensionDrawing dimensions={dimensions} color={variant.colorHex} className="block size-full" />;
    if (index === videoIndex && video) {
      // Video yalnızca kendi karesi açıkken yüklenir: sayfa hızı ve gizlilik için.
      return index === current ? (
        <iframe
          src={video}
          title={`${name} videosu`}
          allow="accelerometer; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation"
          className="size-full bg-black"
        />
      ) : (
        <span className="flex size-full flex-col items-center justify-center gap-2 bg-[#1c1917] text-white">
          <Play aria-hidden className="size-12 rounded-full bg-white/15 p-3" />
          <span className="text-sm font-medium">Ürün videosu</span>
        </span>
      );
    }
    if (gallery[index]) {
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl(gallery[index].path)}
          alt={`${name}, ${variant.colorName}, görsel ${index + 1}`}
          loading={eager ? "eager" : "lazy"}
          draggable={false}
          className="size-full object-contain transition-transform duration-150 ease-out motion-reduce:transition-none"
          style={zoomed ? { transform: "scale(2.2)", transformOrigin: `${zoomed.x}% ${zoomed.y}%` } : undefined}
        />
      );
    }
    return <SceneArt kind={artKind} color={variant.colorHex} title={`${name}, ${variant.colorName}`} className="block size-full" />;
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-6 xl:grid-cols-[auto_minmax(0,1fr)_minmax(0,clamp(290px,17vw,400px))] xl:gap-8 2xl:gap-10">
      {zoomAt !== null && gallery.length > 0 && (
        <ImageLightbox
          paths={gallery.map((image) => image.path)}
          index={Math.min(zoomAt, gallery.length - 1)}
          alt={name}
          onIndex={(index) => {
            setZoomAt(index);
            goTo(index);
          }}
          onClose={() => setZoomAt(null)}
        />
      )}
      <div className="min-w-0 lg:sticky lg:top-28 lg:row-span-2 xl:row-span-1">
        {/* Dar ekran: tek görsel tam genişlikte; kaydırarak veya oklarla geçilir, görsel kırpılmaz. */}
        <div className="relative lg:hidden">
          <ul
            ref={scroller}
            onScroll={(event) => {
              const list = event.currentTarget;
              const index = Math.round(list.scrollLeft / Math.max(list.clientWidth, 1));
              if (index !== current && index < slideCount) setSlide(index);
            }}
            className="flex snap-x snap-mandatory overflow-x-auto rounded-[20px] bg-paper [scrollbar-width:none]"
            aria-label="Ürün görselleri"
          >
            {Array.from({ length: slideCount }, (_, index) => (
              <li key={index} onClick={() => index !== videoIndex && openZoom(index)} className="h-[min(112vw,60dvh)] w-full shrink-0 snap-center overflow-hidden">
                {slideView(index, index === 0)}
              </li>
            ))}
          </ul>
          {arrows}
          {badges && <div className="pointer-events-none absolute top-2 left-2 z-10 flex flex-col items-start gap-1">{badges}</div>}
          {slideCount > 1 && (
            <span aria-live="polite" className="price absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2.5 py-0.5 text-xs font-medium text-white">
              {current + 1} / {slideCount}
            </span>
          )}
          {favorite && <span className="absolute top-2 right-2">{favorite}</span>}
        </div>

        {/* Geniş ekran: solda küçük görseller, sağda seçili görsel. */}
        <div className="hidden gap-2 lg:flex">
          {slideCount > 1 && (
            <div className="flex max-h-[calc(100dvh-160px)] xl:max-h-[min(calc(100dvh-190px),820px)] w-16 shrink-0 flex-col gap-2 2xl:w-20 overflow-y-auto [scrollbar-width:none]" role="group" aria-label="Ürün görselleri">
              {Array.from({ length: photoCount }, (_, index) => {
                const image = gallery[index];
                return (
                  <button
                    key={image?.path ?? "cizim"}
                    type="button"
                    aria-label={`Görsel ${index + 1}`}
                    aria-pressed={index === current}
                    onClick={() => setSlide(index)}
                    className={`aspect-[2/3] w-full shrink-0 overflow-hidden rounded-lg border-2 bg-paper ${index === current ? "border-ink" : "border-transparent hover:border-line"}`}
                  >
                    {image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={imageUrl(image.path, true)} alt={`${name}, ${variant.colorName}, görsel ${index + 1}`} loading="lazy" className="size-full object-contain" />
                    ) : (
                      <SceneArt kind={artKind} color={variant.colorHex} className="block size-full" />
                    )}
                  </button>
                );
              })}
              {video && (
                <button
                  type="button"
                  aria-label="Ürün videosu"
                  aria-pressed={current === videoIndex}
                  onClick={() => setSlide(videoIndex)}
                  className={`flex aspect-[2/3] w-full shrink-0 flex-col items-center justify-center gap-1 rounded-lg border-2 bg-[#1c1917] text-[11px] font-medium text-white ${current === videoIndex ? "border-accent" : "border-transparent hover:border-line"}`}
                >
                  <Play aria-hidden className="size-4" />
                  Video
                </button>
              )}
              {dimensions && (
                <button
                  type="button"
                  aria-pressed={current === dimensionIndex}
                  onClick={() => setSlide(dimensionIndex)}
                  className={`flex aspect-[2/3] w-full shrink-0 flex-col items-center justify-center gap-1 rounded-lg border-2 bg-paper text-[11px] font-medium ${current === dimensionIndex ? "border-ink" : "border-transparent hover:border-line"}`}
                >
                  <Ruler aria-hidden className="size-4" />
                  Ölçü
                </button>
              )}
            </div>
          )}
          <div className="relative min-w-0 flex-1">
            {/* Sürükleyince önceki/sonraki görsele geçer, dokununca büyük görsel açılır. */}
            <div
              className={`stage aspect-[2/3] max-h-[calc(100dvh-150px)] w-full xl:h-[min(calc(100dvh-190px),820px)] xl:max-h-none xl:w-auto touch-pan-y overflow-hidden select-none ${current < gallery.length ? "cursor-zoom-in" : ""}`}
              onMouseMove={(event) => {
                if (current >= gallery.length || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
                const box = event.currentTarget.getBoundingClientRect();
                setLens({ x: ((event.clientX - box.left) / box.width) * 100, y: ((event.clientY - box.top) / box.height) * 100 });
              }}
              onMouseLeave={() => setLens(null)}
              onPointerDown={(event) => {
                if (current === videoIndex) return;
                dragX.current = event.clientX;
              }}
              onPointerUp={(event) => {
                const start = dragX.current;
                dragX.current = null;
                if (start === null) return;
                const dx = event.clientX - start;
                if (Math.abs(dx) > 40 && slideCount > 1) goTo(current + (dx < 0 ? 1 : -1));
                else if (Math.abs(dx) <= 6) openZoom(current);
              }}
              onDragStart={(event) => event.preventDefault()}
            >
              {slideView(current, true, current < gallery.length ? lens : null)}
            </div>
            {badges && <div className="pointer-events-none absolute top-3 left-3 z-10 flex flex-col items-start gap-1.5">{badges}</div>}
            {arrows}
            {current < gallery.length && (
              <span aria-hidden className={`pointer-events-none absolute right-3 bottom-3 rounded-full bg-black/55 px-2.5 py-1 text-xs font-medium text-white transition-opacity ${lens ? "opacity-0" : ""}`}>Yakından bakmak için üstüne gel, büyük görsel için tıkla</span>
            )}
          </div>
        </div>
      </div>

      <div className="min-w-0">
        {badgeLine}
        <h1 className="text-[22px] font-medium leading-tight md:text-[clamp(24px,1.4vw,30px)]">{name}</h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 text-sm">
          {rating}
          {compare}
        </div>

        <div className="price mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {discount !== null && variant.comparePriceKurus && <s className="text-lg text-muted">{formatTry(variant.comparePriceKurus)}</s>}
          <span className={`font-display text-[32px] font-semibold leading-none md:text-[clamp(30px,1.8vw,40px)] ${discount !== null ? "text-deal" : ""}`}>{formatTry(variant.priceKurus)}</span>
          {discount !== null && <span className="rounded-full bg-deal-strong px-2.5 py-0.5 text-[13px] font-semibold text-white">%{discount} indirim</span>}
        </div>
        {discount !== null && variant.comparePriceKurus && (
          <p className="price mt-1.5 inline-flex flex-wrap items-baseline gap-x-1.5 rounded-xl bg-deal-tint px-2.5 py-1.5 text-[15px] text-deal 2xl:text-base">
            <span className="font-semibold">{formatTry((variant.comparePriceKurus - variant.priceKurus) * quantity)} indirim</span>
            <span className="text-ink/70">({formatTry(variant.comparePriceKurus)} yerine {formatTry(variant.priceKurus)}{quantity > 1 ? `, ${quantity} adet` : ""})</span>
          </p>
        )}
        {transferPercent > 0 && (
          <p className="price mt-1.5 flex w-fit flex-wrap items-baseline gap-x-2 rounded-xl bg-transfer-tint px-3 py-2 text-transfer ring-1 ring-transfer-line">
            <span className="text-[15px] font-medium 2xl:text-base">Havale/EFT fiyatı</span>
            <span className="font-display text-2xl font-semibold leading-none">{formatTry(transferPrice(variant.priceKurus, transferPercent))}</span>
            <span className="text-[13px] font-semibold">%{transferPercent} indirimli</span>
          </p>
        )}
        {installment && (
          <p className="price mt-1 text-[15px] 2xl:text-base text-muted">
            {installment.months} x {formatTry(Math.ceil(lineTotal / installment.months))} vade farksız taksit
          </p>
        )}

        <div className="mt-3" role="radiogroup" aria-label="Renk">
          <p className="mb-1.5 text-[15px] 2xl:text-base"><span className="text-muted">Renk:</span> <span className="font-medium">{colorName}</span></p>
          <div className="flex flex-wrap gap-2">
            {colors.map(([colorOption, hex]) => (
              <button
                key={colorOption}
                type="button"
                role="radio"
                aria-label={colorOption}
                aria-checked={colorOption === colorName}
                title={colorOption}
                onClick={() => {
                  setColorName(colorOption);
                  setSlide(0);
                  scroller.current?.scrollTo({ left: 0 });
                }}
                className="swatch h-11 w-9"
                style={{ "--swatch": hex } as React.CSSProperties}
              />
            ))}
          </div>
        </div>

        {sizes.length > 0 && (
          <div className="mt-3" role="radiogroup" aria-label="Ölçü">
            <p className="mb-1.5 text-[15px] 2xl:text-base text-muted">Ölçü (cm)</p>
            <div className="flex flex-wrap gap-2">
              {sizes.map((size) => (
                <button
                  key={size}
                  type="button"
                  role="radio"
                  aria-checked={size === variant.sizeLabel}
                  onClick={() => setSizeLabel(size)}
                  className={`price min-h-11 rounded-full border px-4 text-[15px] 2xl:text-base transition-colors ${size === variant.sizeLabel ? "border-ink bg-ink font-medium text-white" : "border-line bg-white hover:border-ink"}`}
                >
                  {size}
                </button>
              ))}
            </div>
          </div>
        )}

        {interest && (interest.adds > 0 || interest.views > 0) && (
          <p className="price mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] 2xl:text-[15px]">
            {interest.adds > 0 && (
              <span className="flex items-center gap-1.5 font-medium text-[#c2410c]">
                <Flame aria-hidden className="size-4" /> Son 2 günde {interest.adds.toLocaleString("tr-TR")} kez sepete eklendi
              </span>
            )}
            {interest.views > 0 && (
              <span className="flex items-center gap-1.5 text-muted">
                <Eye aria-hidden className="size-4" /> Bugün {interest.views.toLocaleString("tr-TR")} kez görüntülendi
              </span>
            )}
          </p>
        )}

        <div ref={buyRow} className="mt-3 hidden gap-2 md:flex">
          <span className="flex w-16 rounded-full border border-line bg-white focus-within:border-ink">
            <QuantityField name={name} value={quantity} onChange={setQuantity} className="w-full" />
          </span>
          <button type="button" disabled={buying} onClick={buyNow} className="btn min-h-12 flex-1 border-2 border-accent bg-white text-base text-accent hover:bg-accent-tint disabled:cursor-progress disabled:opacity-60">
            <Zap aria-hidden className="size-5" />
            Şimdi al
          </button>
          <button type="button" onClick={addToCart} className={`btn min-h-12 flex-1 text-base text-white ${added ? "bg-stock" : "bg-accent hover:bg-[#86500a]"}`}>
            {added ? <Check aria-hidden className="size-5" /> : <ShoppingBag aria-hidden className="size-5" />}
            {added ? "Eklendi" : "Sepete ekle"}
          </button>
          {favorite && <span className="hidden lg:block">{favorite}</span>}
        </div>

        <div className={`mt-3 rounded-2xl px-3 py-2.5 text-[15px] 2xl:text-base ${availability.inStock ? "bg-green-50" : "bg-accent-tint"}`}>
          <div className="flex items-start justify-between gap-2">
            <p className={`flex items-start gap-2 font-medium ${availability.inStock ? "text-stock" : "text-made"}`}>
              <Truck aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                {availability.label}
                {variant.stock > 0 && variant.stock <= LOW_STOCK && <span className="price text-danger">, son {variant.stock} adet</span>}
              </span>
            </p>
          </div>
          <p className="mt-1 flex items-start gap-2 text-ink">
            <CalendarClock aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span suppressHydrationWarning>Tahmini kargoya veriliş: <strong className="font-semibold">{shipDate}</strong></span>
          </p>
          {split.fromStock > 0 && split.toProduce > 0 && (
            <p className="mt-1 text-ink">{split.fromStock} adet stoktan gelir, {split.toProduce} adet üretilir ({productionDays} iş günü).</p>
          )}
          {config.freeShipMinKurus > 0 && (
            <p className="price mt-1 pl-6 text-ink">
              {freeShipRemaining <= 0 ? <span className="font-semibold text-stock">Bu sipariş için kargo ücretsiz.</span> : `${formatTry(config.freeShipMinKurus)} ve üzeri kargo ücretsiz.`}
            </p>
          )}
        </div>

        {extras && (
          <div className="mt-2 flex flex-wrap items-start gap-2">
            <RegistryButton variantId={variant.id} quantity={quantity} productPath={extras.productPath} />
          </div>
        )}

        {children}

        <div className="mt-3 flex flex-wrap items-center gap-x-4">
          <div className="min-w-0 flex-1 [&>details]:mt-0"><InstallmentTable amountKurus={lineTotal} config={installments} /></div>
          {config.whatsapp && (
            <a href={`https://wa.me/${config.whatsapp}?text=${askText}`} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-1.5 text-[15px] 2xl:text-base font-medium hover:underline">
              <MessageCircle aria-hidden className="size-4 text-[#128c7e]" /> WhatsApp&apos;tan sor
            </a>
          )}
        </div>
      </div>

      {(side || earnKurus > 0) && (
        <aside className="min-w-0 space-y-3 lg:col-start-2 xl:col-start-3" aria-label="Kampanya ve ölçü kontrolü">
          {side}
          {loyalty && earnKurus > 0 && (
            <section aria-label="Kazanacağın RemiPara" className="price rounded-2xl bg-green-50 p-3 ring-1 ring-green-200">
              <p className="flex items-center gap-2.5 text-[15px] leading-snug 2xl:text-base">
                <PointsIcon className="size-10 shrink-0" />
                <span className="min-w-0">
                  <span className="font-display text-lg font-bold text-stock">+{formatPoints(earnKurus)}</span>{" "}
                  {loyalty.balanceKurus !== null ? "kazanırsın" : "üye olarak alırsan kazanırsın"}
                </span>
              </p>
              <p className="mt-1.5 text-[13px] text-ink/70">
                {loyalty.balanceKurus !== null
                  ? `Cüzdanında ${formatPoints(loyalty.balanceKurus)} var, teslimden sonra ${formatPoints(loyalty.balanceKurus + earnKurus)} olur. 1 RemiPara = 1 TL.`
                  : loyalty.signupPoints > 0
                    ? `Üye olursan ${loyalty.signupPoints} RemiPara da hoş geldin hediyesi. 1 RemiPara = 1 TL.`
                    : "1 RemiPara = 1 TL, sonraki alışverişte kullanılır."}
              </p>
            </section>
          )}
        </aside>
      )}

      {/* Satın alma düğmesi ekrandan çıkınca alttan gelir: sayfanın her yerinden tek dokunuş. */}
      <div
        aria-hidden={!barVisible}
        className={`fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] transition-transform duration-200 ${barVisible ? "translate-y-0" : "invisible translate-y-full"}`}
      >
        <div className="wrap flex items-center gap-2 py-2 md:gap-3">
          <span className="hidden h-12 w-8 shrink-0 overflow-hidden rounded-md md:block">
            {gallery[0] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageUrl(gallery[0].path, true)} alt="" className="size-full object-contain" />
            ) : (
              <SceneArt kind={artKind} color={variant.colorHex} className="block size-full" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="hidden truncate text-[15px] 2xl:text-base font-medium md:block">{name}, {variant.colorName}</span>
            <span className="price block font-display text-lg font-semibold leading-tight">{formatTry(variant.priceKurus)}</span>
            {installment && <span className="price block text-[13px] text-muted md:hidden">{installment.months} x {formatTry(Math.ceil(variant.priceKurus / installment.months))}</span>}
          </span>
          <button type="button" tabIndex={barVisible ? 0 : -1} disabled={buying} onClick={buyNow} className="btn min-h-12 shrink-0 border-2 border-accent bg-white !px-3 text-accent disabled:opacity-60 md:!px-5">
            Şimdi al
          </button>
          <button type="button" tabIndex={barVisible ? 0 : -1} onClick={addToCart} className={`btn min-h-12 shrink-0 !px-3 text-white md:!px-5 ${added ? "bg-stock" : "bg-accent hover:bg-[#86500a]"}`}>
            {added ? <Check aria-hidden className="size-5" /> : <ShoppingBag aria-hidden className="hidden size-5 md:block" />}
            {added ? "Eklendi" : "Sepete ekle"}
          </button>
        </div>
      </div>
    </div>
  );
}
