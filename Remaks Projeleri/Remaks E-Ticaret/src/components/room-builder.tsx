"use client";

import { BadgePercent, Check, ShoppingBag, Truck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { imageUrl, pickImages, type ProductImageRef } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import { useCart } from "./cart-context";

export type RoomPiece = {
  id: number;
  name: string;
  slug: string;
  images: ProductImageRef[];
  stockShipDays: number;
  productionDays: number;
  variants: { id: number; colorName: string; colorHex: string; priceKurus: number; stock: number }[];
};

// Parçanın takıma dahil olup olmadığı ve seçili rengi.
type Choice = { on: boolean; variantId: number };

/**
 * Oda sayfası: solda kapak ve parçaların fotoğrafları, sağda parça listesi. Parça çıkarılabilir, rengi
 * seçilebilir; toplam ve "sepete ekle" seçime göre değişir.
 */
export function RoomBuilder({ title, description, cover, pieces, percent }: { title: string; description: string; cover: string | null; pieces: RoomPiece[]; percent: number | null }) {
  const { add } = useCart();
  const [choices, setChoices] = useState<Record<number, Choice>>(() =>
    Object.fromEntries(pieces.map((piece) => [piece.id, { on: true, variantId: (piece.variants.find((v) => v.stock > 0) ?? piece.variants[0]).id }])),
  );
  const [added, setAdded] = useState(false);

  const rows = pieces.map((piece) => {
    const choice = choices[piece.id];
    const variant = piece.variants.find((v) => v.id === choice.variantId) ?? piece.variants[0];
    const image = pickImages(piece.images, variant.colorName)[0]?.path ?? null;
    return { piece, choice, variant, image };
  });
  const selected = rows.filter((row) => row.choice.on);
  const total = selected.reduce((sum, row) => sum + row.variant.priceKurus, 0);
  const allSelected = selected.length === rows.length;
  const saving = percent && allSelected ? Math.round((total * percent) / 100) : 0;
  const update = (id: number, next: Partial<Choice>) => {
    setAdded(false);
    setChoices((current) => ({ ...current, [id]: { ...current[id], ...next } }));
  };

  // Sağ sütunda en fazla 4 parça; fazlası "+N" olarak.
  const tiles = rows.length > 4 ? rows.slice(0, 3) : rows;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)] xl:gap-7 2xl:grid-cols-[minmax(0,1fr)_500px]">
      {/* Bento: kapak büyük, parçalar yanında yüksekliği eşit paylaşır. Telefonda yalnızca kapak: parçalar listede fotoğraflı. */}
      <div className="grid gap-1.5 rounded-[20px] bg-paper p-1 md:rounded-[24px] md:p-1.5 md:aspect-[16/10] md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)] lg:aspect-auto lg:h-[clamp(460px,calc(100dvh-190px),820px)]">
        {/* Kapak kırpılmaz: fotoğrafın tamamı görünür, kenar boşluğunu aynı fotoğrafın bulanık hali doldurur. */}
        <div className="relative aspect-[4/3] overflow-hidden rounded-[18px] bg-paper md:aspect-auto md:h-full md:min-h-0">
          {cover && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl(cover, true)} alt="" aria-hidden className="absolute inset-0 size-full scale-110 object-cover opacity-60 blur-2xl" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl(cover)} alt={title} className="relative size-full object-contain" />
            </>
          )}
        </div>
        <div className="hidden gap-1.5 md:grid md:min-h-0 md:auto-rows-fr md:grid-cols-1">
          {tiles.map(({ piece, choice, image }) => (
            <Link
              key={piece.id}
              href={`/urun/${piece.slug}`}
              className={`group relative aspect-square min-h-0 overflow-hidden rounded-[14px] bg-white transition-opacity md:aspect-auto ${choice.on ? "" : "opacity-35"}`}
              aria-label={piece.name}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {image && <img src={imageUrl(image, true)} alt="" className="size-full object-contain p-2 transition-transform duration-300 group-hover:scale-[1.04] motion-reduce:transition-none" />}
              <span className="absolute inset-x-2 bottom-2 line-clamp-1 hidden rounded-lg bg-white/90 px-2 py-1 text-[12px] font-medium shadow-sm backdrop-blur md:block">{piece.name}</span>
            </Link>
          ))}
          {rows.length > tiles.length && (
            <span className="price flex items-center justify-center rounded-[14px] bg-white text-lg font-semibold text-muted">+{rows.length - tiles.length}</span>
          )}
        </div>
      </div>

      <aside className="rounded-[24px] border border-line bg-white p-4 md:p-5 lg:sticky lg:top-28">
        <Link href="/odalar" className="text-[13px] font-medium text-accent hover:underline">Remi&apos;nin odaları</Link>
        <h1 className="mt-0.5 font-display text-[clamp(24px,2.2vw,34px)] leading-tight font-semibold">{title}</h1>
        {description && <p className="mt-1 text-[14px] text-ink/70">{description}</p>}

        <fieldset className="mt-4">
          <legend className="text-[13px] font-semibold tracking-wide text-muted">Parçalar · istemediğini çıkar</legend>
          <ul className="mt-2 divide-y divide-line">
            {rows.map(({ piece, choice, variant, image }) => {
              const colors = piece.variants.filter((v, i, all) => all.findIndex((x) => x.colorName === v.colorName) === i);
              return (
                <li key={piece.id} className="flex items-center gap-3 py-2.5">
                  <label className="relative flex size-11 shrink-0 cursor-pointer items-center justify-center">
                    <input type="checkbox" checked={choice.on} onChange={(e) => update(piece.id, { on: e.target.checked })} className="peer sr-only" />
                    <span aria-hidden className="flex size-6 items-center justify-center rounded-md border-2 border-line text-white transition-colors peer-checked:border-ink peer-checked:bg-ink peer-focus-visible:ring-2 peer-focus-visible:ring-accent">
                      <Check className="size-4" />
                    </span>
                    <span className="sr-only">{piece.name} takıma dahil</span>
                  </label>
                  <span className={`block size-14 shrink-0 overflow-hidden rounded-xl bg-paper ${choice.on ? "" : "opacity-40"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {image && <img src={imageUrl(image, true)} alt="" className="size-full object-contain" />}
                  </span>
                  <span className={`min-w-0 flex-1 ${choice.on ? "" : "opacity-50"}`}>
                    <Link href={`/urun/${piece.slug}?renk=${encodeURIComponent(variant.colorName)}`} className="line-clamp-2 text-[14px] leading-snug font-medium hover:underline">{piece.name}</Link>
                    {colors.length > 1 ? (
                      <span className="mt-1 flex flex-wrap gap-1" role="radiogroup" aria-label={`${piece.name} rengi`}>
                        {colors.slice(0, 6).map((color) => (
                          <button
                            key={color.id}
                            type="button"
                            role="radio"
                            aria-checked={color.colorName === variant.colorName}
                            aria-label={color.colorName}
                            title={color.colorName}
                            onClick={() => update(piece.id, { variantId: color.id, on: true })}
                            className={`size-6 rounded-full border-2 ${color.colorName === variant.colorName ? "border-ink" : "border-white ring-1 ring-line"}`}
                            style={{ backgroundColor: color.colorHex }}
                          />
                        ))}
                      </span>
                    ) : (
                      <span className="text-[12px] text-muted">{variant.colorName}</span>
                    )}
                  </span>
                  <span className={`price shrink-0 text-right text-[14px] font-semibold ${choice.on ? "" : "text-muted line-through"}`}>
                    {formatTry(variant.priceKurus)}
                    <span className={`block text-[11px] font-normal ${variant.stock > 0 ? "text-stock" : "text-made"}`}>{variant.stock > 0 ? "Stokta" : `${piece.productionDays} iş günü`}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </fieldset>

        <div className="mt-3 border-t border-line pt-3">
          {percent ? (
            <p className={`mb-2 flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium ${saving ? "bg-deal-tint text-deal" : "bg-paper text-ink/70"}`}>
              <BadgePercent aria-hidden className="size-4 shrink-0" />
              {saving ? `Takımın tamamında %${percent} indirim: ${formatTry(saving)} kazancın` : `Bütün parçaları alırsan %${percent} indirim`}
            </p>
          ) : null}
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[14px] text-muted">{selected.length} parça</span>
            <span className="price text-right">
              {saving > 0 && <s className="mr-2 text-[15px] text-muted">{formatTry(total)}</s>}
              <span className="font-display text-[28px] leading-none font-semibold">{formatTry(total - saving)}</span>
            </span>
          </div>
          <button
            type="button"
            disabled={!selected.length}
            onClick={() => {
              selected.forEach((row, index) => add(row.variant.id, 1, index === selected.length - 1));
              setAdded(true);
            }}
            className={`btn mt-3 min-h-[52px] w-full text-base text-white disabled:opacity-50 ${added ? "bg-stock" : "bg-accent hover:bg-[#86500a]"}`}
          >
            {added ? <Check aria-hidden className="size-5" /> : <ShoppingBag aria-hidden className="size-5" />}
            {added ? "Sepete eklendi" : selected.length ? `${selected.length} parçayı sepete ekle` : "Parça seç"}
          </button>
          <p className="mt-2 flex items-center justify-center gap-1.5 text-[12px] text-muted"><Truck aria-hidden className="size-3.5" /> İndirim sepette kendiliğinden düşer.</p>
        </div>
      </aside>
    </div>
  );
}
