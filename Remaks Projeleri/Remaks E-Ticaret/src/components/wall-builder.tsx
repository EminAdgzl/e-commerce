"use client";

import { ChevronDown, Plus, ShoppingBag, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { imageUrl } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import { layoutWall, type WallOption } from "@/lib/wall";
import { useCart } from "./cart-context";
import { ProductVisual } from "./product-visual";
import { useStoreConfig } from "./store-config";

// Hazır düzenler kategoriye göre: sitede o kategoride ölçülü ve fotoğraflı ürün yoksa o parça atlanır.
const PRESETS = [
  { name: "Salon", kinds: ["ahsap-kitaplik", "tv-unitesi", "ahsap-kitaplik"] },
  { name: "Antre", kinds: ["askilik-ve-portmanto", "ayakkabilik", "dresuar"] },
  { name: "Yatak odası", kinds: ["gardirop", "komodin"] },
  { name: "Mutfak", kinds: ["mutfak-rafi", "cok-amacli-dolap", "mutfak-rafi"] },
  { name: "Çocuk odası", kinds: ["oyuncak-dolabi", "cocuk-kitapligi", "oyun-ve-aktivite-masasi"] },
  { name: "Banyo", kinds: ["camasir-makinesi-dolabi", "banyo-rafi"] },
  { name: "Çalışma", kinds: ["metal-kitaplik", "rafli-calisma-masasi"] },
];

const VIEW_W = 560;
const FLOOR_Y = 272;
const MIN_WALL = 120;
const MAX_WALL = 500;
const MAX_SWATCHES = 12;

/** Ürünün kendi fotoğrafı, gerçek genişlik ve yüksekliğinde (bir cm = bir birim), zemine oturur. */
function WallPiece({ item, x }: { item: WallOption; x: number }) {
  const clip = `duvar-${item.variantId}-${Math.round(x)}`;
  const y = FLOOR_Y - item.heightCm;
  return (
    <g className="wall-piece" style={{ transform: `translate(${x}px, ${y}px)` }}>
      <defs>
        <clipPath id={clip}>
          <rect width={item.widthCm} height={item.heightCm} rx={3} />
        </clipPath>
      </defs>
      <rect x={1.5} y={2.5} width={item.widthCm} height={item.heightCm} rx={3} fill="#000" opacity={0.12} />
      <rect width={item.widthCm} height={item.heightCm} rx={3} fill="#fff" />
      {item.imagePath && (
        // Fotoğraf kırpılmaz, ortalanır; kutunun kalanını aynı fotoğrafın bulanık hâli doldurur.
        <g clipPath={`url(#${clip})`}>
          <image href={imageUrl(item.imagePath, true)} width={item.widthCm} height={item.heightCm} preserveAspectRatio="xMidYMid slice" filter="url(#duvar-bulanik)" opacity={0.55} />
          <image href={imageUrl(item.imagePath, true)} width={item.widthCm} height={item.heightCm} preserveAspectRatio="xMidYMid meet" />
        </g>
      )}
      <rect width={item.widthCm} height={item.heightCm} rx={3} fill="none" stroke="#fff" strokeWidth={1.5} />
      <text x={item.widthCm / 2} y={-5} textAnchor="middle" fontSize="9" fill="#57534e" className="price hidden md:block">{item.widthCm} cm</text>
    </g>
  );
}

export function WallBuilder({ options }: { options: WallOption[] }) {
  const { add } = useCart();
  const config = useStoreConfig();

  // Renk seçenekleri: en az iki tipte bulunan, en yaygın renkler. Yüzlerce renk varyantı satırı taşırmaz.
  const colors = useMemo(() => {
    const counts = new Map<string, { name: string; hex: string; count: number }>();
    for (const option of options) {
      const entry = counts.get(option.colorName) ?? { name: option.colorName, hex: option.colorHex, count: 0 };
      entry.count += 1;
      counts.set(option.colorName, entry);
    }
    return [...counts.values()].filter((color) => color.count >= 2).sort((a, b) => b.count - a.count).slice(0, MAX_SWATCHES);
  }, [options]);
  const labelOf = (kind: string) => options.find((option) => option.artKind === kind)?.kindLabel ?? kind;

  const [wallCm, setWallCm] = useState(360);
  // Boş: renk fark etmez.
  const [colorName, setColorName] = useState("");
  const [kinds, setKinds] = useState(PRESETS[0].kinds);
  const [preset, setPreset] = useState(PRESETS[0].name);
  const [listOpen, setListOpen] = useState(false);

  const layout = useMemo(() => layoutWall(options, kinds, colorName, wallCm), [options, kinds, colorName, wallCm]);
  // Eklenebilecek tipler: seçili renkte (veya renk fark etmezse) her kategoriden en iyi model.
  const palette = useMemo(() => {
    const seen = new Set<string>();
    return options.filter((option) => (colorName === "" || option.colorName === colorName) && !seen.has(option.artKind) && seen.add(option.artKind));
  }, [options, colorName]);

  if (options.length === 0) return null;

  const wallX = (VIEW_W - wallCm) / 2;
  const freeCm = wallCm - layout.usedCm;
  let cursor = wallX + freeCm / 2;
  const count = layout.placed.length;
  const freeShipLeft = config.freeShipMinKurus > 0 ? config.freeShipMinKurus - layout.totalKurus : null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(340px,26%)]">
      <div className="min-w-0">
        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:gap-x-8 md:gap-y-4">
          <div role="group" aria-label="Hazır oda düzeni" className="chips-scroll md:flex-wrap">
            {PRESETS.map((room) => (
              <button
                key={room.name}
                type="button"
                aria-pressed={preset === room.name}
                onClick={() => {
                  setKinds(room.kinds);
                  setPreset(room.name);
                }}
                className={`min-h-11 rounded-full px-4 text-sm font-semibold transition-colors ${preset === room.name ? "bg-white text-ink" : "bg-white/10 text-white hover:bg-white/20"}`}
              >
                {room.name}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Mobilya rengi" className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={colorName === ""}
              onClick={() => setColorName("")}
              className={`min-h-11 rounded-full px-4 text-sm font-semibold transition-colors ${colorName === "" ? "bg-white text-ink" : "bg-white/10 text-white hover:bg-white/20"}`}
            >
              Her renk
            </button>
            {colors.map((color) => (
              <button
                key={color.name}
                type="button"
                title={color.name}
                aria-label={color.name}
                aria-pressed={color.name === colorName}
                onClick={() => setColorName(color.name)}
                className="swatch h-11 w-9 text-white"
                style={{ "--swatch": color.hex } as React.CSSProperties}
              />
            ))}
            {colorName && <span className="ml-1 text-sm font-medium">{colorName}</span>}
          </div>
        </div>

        <svg viewBox={`0 0 ${VIEW_W} 300`} role="img" aria-label={`${wallCm} santimetre genişliğinde duvar, üzerinde ${count} ürün`} className="mt-2 block max-h-[60vh] w-full md:mt-4 overflow-hidden rounded-[20px] bg-[#263730]">
          <defs>
            <filter id="duvar-bulanik"><feGaussianBlur stdDeviation="4" /></filter>
          </defs>
          <rect x={wallX} y={0} width={wallCm} height={FLOOR_Y} fill="#efe8db" className="transition-all duration-300" />
          <rect x={0} y={FLOOR_Y} width={VIEW_W} height={28} fill="#c9ab84" />
          {Array.from({ length: 12 }, (_, index) => (
            <line key={index} x1={index * 50} y1={FLOOR_Y} x2={index * 50} y2={300} stroke="#46301a" strokeOpacity="0.16" strokeWidth="0.7" />
          ))}
          <rect x={wallX} y={FLOOR_Y - 5} width={wallCm} height={5} fill="#f9f6f0" className="transition-all duration-300" />
          {/* Mezura */}
          <g fontSize="9" fill="#1c1917" className="price">
            <path d={`M${wallX + 3} 10 H${wallX + wallCm - 3} M${wallX + 3} 6 V14 M${wallX + wallCm - 3} 6 V14`} stroke="#1c1917" strokeWidth="0.8" fill="none" />
            <rect x={VIEW_W / 2 - 25} y={3.5} width={50} height={13} fill="#efe8db" />
            <text x={VIEW_W / 2} y={13.5} textAnchor="middle" fontWeight="600">{wallCm} cm</text>
          </g>
          {layout.placed.map((piece) => {
            const x = cursor;
            cursor += piece.widthCm;
            return <WallPiece key={piece.slot} item={piece} x={x} />;
          })}
        </svg>

        <label className="mt-2 block text-sm font-medium md:mt-3">
          Duvar genişliği: <span className="price font-semibold">{wallCm} cm</span>
          <input
            type="range"
            min={MIN_WALL}
            max={MAX_WALL}
            step={10}
            value={wallCm}
            onChange={(event) => setWallCm(Number(event.target.value))}
            className="range-light mt-1 block"
          />
        </label>

        <div className="mt-2">
          <p className="text-sm font-medium">Duvara ekle</p>
          <ul className="chips-scroll mt-1.5 md:flex-wrap">
            {palette.map((option) => {
              const fits = option.widthCm <= freeCm;
              return (
                <li key={option.artKind}>
                  <button
                    type="button"
                    disabled={!fits}
                    onClick={() => {
                      setKinds((current) => [...current, option.artKind]);
                      setPreset("");
                    }}
                    className="flex min-h-11 items-center gap-1.5 rounded-full border border-white/35 px-3 text-sm font-medium transition-colors hover:bg-white hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-white"
                  >
                    <Plus aria-hidden className="size-4" />
                    {labelOf(option.artKind)}
                    <span className="price opacity-70">{option.widthCm} cm</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <aside className="flex flex-col rounded-2xl bg-white p-3 text-ink md:rounded-[20px] md:p-5" aria-label="Duvar özeti">
        <button type="button" aria-expanded={listOpen} onClick={() => setListOpen((open) => !open)} className="flex min-h-11 w-full items-center justify-between gap-3 text-left xl:pointer-events-none">
          <span>
            <span className="card-title block">{count > 0 ? `${count} ürün duvarına yerleşti` : "Duvar boş, ürün ekle"}</span>
            <span className="price block text-[13px] text-muted">{freeCm} cm boş kaldı</span>
          </span>
          <ChevronDown aria-hidden className={`size-5 shrink-0 transition-transform xl:hidden ${listOpen ? "rotate-180" : ""}`} />
        </button>

        <ul className={`mt-2 flex-1 divide-y divide-line xl:block ${listOpen ? "" : "hidden"}`}>
          {layout.placed.map((piece) => (
            <li key={piece.slot} className="flex items-center gap-2 py-1.5">
              <Link href={`/urun/${piece.slug}`} tabIndex={-1} aria-hidden className="block aspect-[2/3] w-10 shrink-0 overflow-hidden rounded-md bg-paper">
                <ProductVisual images={piece.imagePath ? [{ path: piece.imagePath, colorName: null }] : []} colorName={null} kind={piece.artKind} colorHex={piece.colorHex} thumbnail scene className="block size-full" />
              </Link>
              <span className="min-w-0 flex-1">
                <Link href={`/urun/${piece.slug}`} className="block truncate text-[15px] font-medium hover:underline">{piece.productName}</Link>
                <span className="price block text-[13px] text-muted">{piece.widthCm} x {piece.heightCm} cm</span>
              </span>
              <span className="price shrink-0 text-[15px] font-semibold">{formatTry(piece.priceKurus)}</span>
              <button
                type="button"
                aria-label={`${piece.productName} duvardan çıkar`}
                onClick={() => {
                  setKinds((current) => current.filter((_, index) => index !== piece.slot));
                  setPreset("");
                }}
                className="flex size-10 shrink-0 items-center justify-center rounded-full hover:bg-paper"
              >
                <X aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>

        {layout.skipped.length > 0 && (
          <ul className="mb-3 space-y-1 text-[13px] text-made">
            {layout.skipped.map((skip) => (
              <li key={skip.slot}>{labelOf(skip.kind)}: {skip.reason === "renk" ? (colorName ? `${colorName} rengi yok` : "ölçülü modeli yok") : "bu duvara sığmıyor"}</li>
            ))}
          </ul>
        )}

        <div className="border-t border-line pt-2">
          <p className="flex items-baseline justify-between gap-3">
            <span className="font-medium">Toplam</span>
            <span className="price font-display text-2xl font-semibold md:text-3xl">{formatTry(layout.totalKurus)}</span>
          </p>
          {count > 0 && freeShipLeft !== null && (
            <p className={`mt-1 text-[13px] ${freeShipLeft <= 0 ? "font-semibold text-stock" : "text-muted"}`}>
              {freeShipLeft <= 0 ? "Bu duvarda kargo ücretsiz" : `Ücretsiz kargoya ${formatTry(freeShipLeft)} kaldı`}
            </p>
          )}
          <button
            type="button"
            disabled={count === 0}
            onClick={() => layout.placed.forEach((piece) => add(piece.variantId, 1))}
            className="btn btn-primary mt-2 min-h-12 w-full disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ShoppingBag aria-hidden className="size-[18px]" />
            {count > 0 ? `${count} ürünü sepete ekle` : "Sepete ekle"}
          </button>
          <p className="mt-1.5 text-xs text-muted">Her tipin en çok beğenilen modeli seçilir. Duvarda ürünün kendi fotoğrafı, gerçek ölçüsüyle durur.</p>
        </div>
      </aside>
    </div>
  );
}
