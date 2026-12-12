"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ProductCardData } from "@/lib/catalog";
import { imageUrl, pickImages } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import { FurnitureArt } from "./furniture-art";

const FINISHES = [
  { name: "Çam", hex: "#C08A4E", wall: "#2f4238", on: "#ffffff" },
  { name: "Beyaz", hex: "#F1EFEA", wall: "#a9b8b0", on: "#1c1917" },
  { name: "Antrasit", hex: "#3D4347", wall: "#e3d6c2", on: "#1c1917" },
  { name: "Meşe", hex: "#B59A6E", wall: "#2e3f4a", on: "#ffffff" },
  { name: "Ceviz", hex: "#6F4A2E", wall: "#e9e1d3", on: "#1c1917" },
];
const DEFAULT_WALL = { wall: "#2f4238", on: "#ffffff" };

export type RoomPin = { slug: string; name: string; artKind: string; priceKurus: number };
type Finish = { name: string; hex: string; wall: string; on: string };

// Yerler sağ kenardan, ekranla büyüyen birimle ölçülür: 1400 pikselde de 2560 pikselde de oda aynı kurulur.
const SPOTS: Record<string, { right: number; width: number; pin: string; wideOnly?: boolean }> = {
  bookcase: { right: -1, width: 52, pin: "left-[18%] top-[8%]" },
  tvunit: { right: 32, width: 60, pin: "left-[26%] top-[2%]" },
  dresser: { right: 80, width: 36, pin: "left-[16%] top-[16%]", wideOnly: true },
};

function PendantLamp({ right, drop, glow }: { right: number; drop: number; glow: string }) {
  return (
    <svg aria-hidden viewBox="0 0 60 200" preserveAspectRatio="xMidYMin meet" className="room-decor top-0" style={{ right: `calc(${right} * var(--u))`, width: "calc(8 * var(--u))", height: `calc(${drop} * var(--u))` }}>
      <line x1="30" y1="0" x2="30" y2="140" stroke="currentColor" strokeWidth="1.2" opacity="0.7" />
      <path d="M12 168 Q12 140 30 140 Q48 140 48 168 Z" fill={glow} />
      <ellipse cx="30" cy="169" rx="18" ry="3.5" fill="#f7e6b4" />
    </svg>
  );
}

function WallFrames({ color }: { color: string }) {
  return (
    <svg aria-hidden viewBox="0 0 150 110" className="room-decor" style={{ top: "8%", right: "calc(66 * var(--u))", width: "calc(16 * var(--u))" }}>
      <rect x="1" y="1" width="62" height="82" fill="#f7f4ec" stroke={color} strokeWidth="3" />
      <circle cx="32" cy="36" r="17" fill={color} />
      <rect x="14" y="62" width="36" height="5" fill={color} opacity="0.5" />
      <rect x="78" y="22" width="70" height="52" fill="#f7f4ec" stroke={color} strokeWidth="3" />
      <path d="M84 68 L104 42 L118 58 L128 48 L142 68 Z" fill={color} />
    </svg>
  );
}

function Plant() {
  return (
    <svg aria-hidden viewBox="0 0 80 130" className="room-decor room-plant" style={{ bottom: "11%", right: "calc(116 * var(--u))", width: "calc(12 * var(--u))" }}>
      <path d="M40 80 C20 62 10 36 16 10 C32 28 42 54 40 80 Z M40 80 C44 54 56 28 70 18 C74 44 62 66 40 80 Z M40 82 C34 66 30 58 6 50 C8 68 22 80 40 82 Z" fill="#5d7d5f" />
      <path d="M22 80 H58 L53 128 H27 Z" fill="#d9cdb9" />
    </svg>
  );
}

function Copy({ title, text, total }: { title: string; text: string; total: number }) {
  return (
    <>
      <h1 id="hero-baslik" className="text-[26px] font-semibold leading-[1.05] md:text-[clamp(38px,3.6vw,76px)]">{title}</h1>
      {text && <p className="mt-3 hidden max-w-[46ch] md:block md:text-[clamp(15px,1.1vw,21px)] md:opacity-85">{text}</p>}
      <Link href="/arama" className="btn mt-3 min-h-11 bg-white px-4 text-ink hover:bg-white/85 md:mt-5 md:min-h-[52px] md:px-6">
        {total} modele bak <ArrowRight aria-hidden className="size-4" />
      </Link>
    </>
  );
}

function Swatches({ finishes, active, onPick, label }: { finishes: Finish[]; active: Finish; onPick: (finish: Finish) => void; label: string }) {
  return (
    <div role="group" aria-label={label}>
      <p className="mb-1.5 text-[13px] font-medium md:mb-2 md:text-sm">{label}: {active.name}</p>
      <div className="flex items-center gap-1.5 md:gap-2">
        {finishes.map((option) => (
          <button
            key={option.name}
            type="button"
            aria-label={option.name}
            aria-pressed={option.name === active.name}
            onClick={() => onPick(option)}
            className="swatch h-11 w-8 md:h-14 md:w-11"
            style={{ "--swatch": option.hex } as React.CSSProperties}
          />
        ))}
        <Link href={`/arama?renk=${encodeURIComponent(active.name)}`} className="ml-2 inline-flex min-h-11 items-center text-[13px] font-medium underline md:text-sm">
          {active.name} ürünleri
        </Link>
      </div>
    </div>
  );
}

/**
 * Vitrin: bir ürün büyük fotoğrafıyla öne çıkar, yanındaki listeden diğerleri seçilir. Ürünler kendiliğinden
 * sırayla döner (üzerine gelince veya hareket azaltma açıksa durur). Renk seçilince o rengin fotoğrafı ve fiyatı gelir.
 */
function Spotlight({ products, colorName }: { products: ProductCardData[]; colorName: string }) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || products.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setActive((index) => (index + 1) % products.length), 6000);
    return () => clearInterval(timer);
  }, [paused, products.length]);

  const view = (product: ProductCardData) => {
    const inColor = product.variants.filter((variant) => variant.colorName === colorName);
    const pool = inColor.length ? inColor : product.variants;
    const cheapest = pool.reduce((best, variant) => (variant.priceKurus < best.priceKurus ? variant : best), pool[0]);
    const image = pickImages(product.images, inColor.length ? colorName : product.variants[0]?.colorName ?? null)[0];
    return { cheapest, image, colors: new Set(product.variants.map((variant) => variant.colorName)).size };
  };
  const current = products[Math.min(active, products.length - 1)];
  const main = view(current);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2 md:gap-3 lg:grid-cols-[auto_minmax(220px,420px)] lg:justify-end" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <Link href={`/urun/${current.slug}`} className="group relative block aspect-[4/5] max-h-[72vh] w-full overflow-hidden rounded-[22px] bg-white shadow-2xl shadow-black/25 md:aspect-[5/6] lg:h-[min(72vh,780px)] lg:max-h-none lg:w-[calc(min(72vh,780px)*5/6)]">
        {products.map((product, index) => {
          const { image } = view(product);
          return (
            // Hepsi üst üste durur, seçili olan belirir. Ürün kırpılmadan tam görünür; kalan yeri aynı fotoğrafın bulanık hâli doldurur.
            <span key={product.id} aria-hidden={index !== active} className={`absolute inset-0 transition-opacity duration-700 ${index === active ? "opacity-100" : "opacity-0"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl(image.path, true)} alt="" loading={index === 0 ? "eager" : "lazy"} className="absolute inset-0 size-full scale-110 object-cover blur-2xl brightness-95" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl(image.path)}
                alt={index === active ? product.name : ""}
                loading={index === 0 ? "eager" : "lazy"}
                className="absolute inset-0 size-full object-contain transition-transform duration-700 group-hover:scale-[1.02]"
              />
            </span>
          );
        })}
        <span className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent" aria-hidden />
        <span className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-3 text-white md:inset-x-6 md:bottom-6">
          <span className="min-w-0">
            <span className="card-title line-clamp-2 block [text-shadow:0_1px_3px_rgb(0_0_0/0.4)]">{current.name}</span>
            <span className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm opacity-90">
              {main.colors > 1 && <span>{main.colors} renk</span>}
              {current.ratingCount > 0 && <span>★ {(current.ratingSum / current.ratingCount).toFixed(1).replace(".", ",")} ({current.ratingCount})</span>}
            </span>
          </span>
          <span className="shrink-0 text-right">
            {main.cheapest.comparePriceKurus && main.cheapest.comparePriceKurus > main.cheapest.priceKurus && (
              <s className="price block text-sm opacity-75">{formatTry(main.cheapest.comparePriceKurus)}</s>
            )}
            <span className="price block rounded-full bg-white px-3 py-1.5 font-display text-lg font-semibold text-ink md:px-4 md:text-2xl">{formatTry(main.cheapest.priceKurus)}</span>
          </span>
        </span>
        {products.length > 1 && (
          <span className="absolute top-3 left-3 flex gap-1.5 md:top-5 md:left-5" aria-hidden>
            {products.map((product, index) => (
              <span key={product.id} className={`h-1.5 rounded-full bg-white transition-all ${index === active ? "w-8" : "w-3 opacity-50"}`} />
            ))}
          </span>
        )}
      </Link>

      {products.length > 1 && (
        <ul className="chips-scroll gap-2 lg:flex lg:flex-col lg:overflow-visible" aria-label="Öne çıkan ürünler">
          {products.map((product, index) => {
            const item = view(product);
            return (
              <li key={product.id} className="w-[64%] shrink-0 sm:w-[40%] lg:w-auto">
                <button
                  type="button"
                  aria-pressed={index === active}
                  onClick={() => setActive(index)}
                  onMouseEnter={() => setActive(index)}
                  className={`flex w-full items-center gap-3 rounded-2xl p-2 text-left transition-colors ${index === active ? "bg-white text-ink shadow-lg shadow-black/15" : "bg-white/12 hover:bg-white/25"}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={imageUrl(item.image.path, true)} alt={product.name} className="aspect-square w-14 shrink-0 rounded-xl bg-white object-cover md:w-[clamp(56px,4.4vw,88px)]" />
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-[13px] font-medium leading-snug md:text-[clamp(13px,0.9vw,16px)]">{product.name}</span>
                    <span className="price mt-0.5 block text-sm font-semibold md:text-base">{formatTry(item.cheapest.priceKurus)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function RoomHero({
  title,
  text,
  total,
  imagePath,
  pins,
  photoProducts,
  colors,
}: {
  title: string;
  text: string;
  total: number;
  imagePath: string | null;
  pins: RoomPin[];
  photoProducts: ProductCardData[];
  colors: { name: string; hex: string }[];
}) {
  // Fotoğraflı ürün varsa çizim yerine gerçek fotoğraflar ve sitedeki gerçek renkler kullanılır.
  // Çizimli oda yalnızca hiç fotoğraflı ürün yokken çıkar.
  const usePhotos = !imagePath && photoProducts.length > 0;
  const finishes: Finish[] = usePhotos
    ? colors.slice(0, 6).map((color) => {
        const known = FINISHES.find((finish) => finish.name === color.name);
        return { ...DEFAULT_WALL, ...known, name: color.name, hex: color.hex };
      })
    : FINISHES;
  const [picked, setPicked] = useState(finishes[0]);
  const finish = finishes.find((option) => option.name === picked?.name) ?? finishes[0] ?? { ...FINISHES[0] };

  if (imagePath) {
    return (
      <section aria-labelledby="hero-baslik" className="room room-hero relative flex min-h-[300px] items-end !rounded-none" style={{ "--wall": "#1c1917", "--on-wall": "#fff" } as React.CSSProperties}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl(imagePath)} alt={title} className="absolute inset-0 size-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />
        <div className="wrap relative py-6 md:py-14"><div className="max-w-3xl"><Copy title={title} text={text} total={total} /></div></div>
      </section>
    );
  }

  if (usePhotos) {
    return (
      <section aria-labelledby="hero-baslik" className="room !rounded-none" style={{ "--wall": finish.wall, "--on-wall": finish.on } as React.CSSProperties}>
        <div className="wrap relative grid grid-cols-[minmax(0,1fr)] items-center gap-3 py-4 md:grid-cols-[minmax(0,34%)_minmax(0,1fr)] md:gap-[clamp(24px,3vw,72px)] md:py-[clamp(28px,3.4vw,72px)]">
          <span className="room-light hidden md:block" aria-hidden />
          <div className="relative z-10">
            <Copy title={title} text={text} total={total} />
            {/* Tek renk varken seçilecek bir şey yok. */}
            {finishes.length > 1 && <div className="mt-3 md:mt-6"><Swatches finishes={finishes} active={finish} onPick={setPicked} label="Rengi seç, vitrin değişsin" /></div>}
          </div>
          <div className="relative z-10 w-full">
            <Spotlight products={photoProducts} colorName={finish.name} />
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="hero-baslik" className="room !rounded-none" style={{ "--wall": finish.wall, "--on-wall": finish.on } as React.CSSProperties}>
      <div className="room-hero relative flex flex-col md:block">
        <span className="room-light hidden md:block" aria-hidden />

        <div className="relative z-10 flex flex-col items-start px-4 pt-4 md:absolute md:inset-y-0 md:left-0 md:w-[44%] md:justify-center md:pl-[clamp(16px,2.6vw,64px)] md:pr-0 md:pb-[10%] md:pt-0">
          <Copy title={title} text={text} total={total} />
          <div className="mt-6 hidden md:block"><Swatches finishes={FINISHES} active={finish} onPick={setPicked} label="Rengi seç, oda değişsin" /></div>
        </div>

        <div className="room-stage">
          <div className="room-floor floor-planks" aria-hidden />
          <PendantLamp right={20} drop={13} glow={finish.hex} />
          <PendantLamp right={46} drop={9} glow={finish.hex} />
          <WallFrames color={finish.on === "#ffffff" ? "#f1efea" : "#3d4347"} />
          <Plant />
          {pins.map((pin) => {
            const spot = SPOTS[pin.artKind];
            if (!spot) return null;
            return (
              <div
                key={pin.slug}
                className={`room-item ${spot.wideOnly ? "room-item-wide" : ""}`}
                style={{ "--right": spot.right, "--w": spot.width } as React.CSSProperties}
              >
                <FurnitureArt kind={pin.artKind} color={finish.hex} className="block w-full" />
                <Link href={`/urun/${pin.slug}`} className={`price-pin absolute hidden md:flex ${spot.pin}`}>
                  <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-accent ring-4 ring-accent/20" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{pin.name}</span>
                    <span className="price block font-semibold">{formatTry(pin.priceKurus)}&apos;den</span>
                  </span>
                </Link>
              </div>
            );
          })}
        </div>

        {/* Dar ekranda renk seçimi sahnenin altında. */}
        <div className="relative z-10 order-3 bg-black/20 px-4 py-2 text-white md:hidden">
          <Swatches finishes={FINISHES} active={finish} onPick={setPicked} label="Rengi seç, oda değişsin" />
        </div>
      </div>
    </section>
  );
}
