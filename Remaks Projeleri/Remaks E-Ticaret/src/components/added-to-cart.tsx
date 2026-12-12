"use client";

import { ArrowRight, Check, Plus, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ProductCardData } from "@/lib/catalog";
import { formatTry } from "@/lib/money";
import { useCart } from "./cart-context";
import { ProductVisual } from "./product-visual";
import { useQuote } from "./use-quote";

const SHOW_MS = 7000;

/**
 * Sepete ekleyince sağ üstte (telefonda altta) çıkan hafif kart: sayfayı kapatmaz.
 * Eklenen ürün, sepet toplamı, kargoya kalan tutar, "Sepete git" ve tek dokunuşla eklenen 3 uyan ürün.
 * Üstüne gelinince ya da içinde bir şeye odaklanınca kapanmaz; Esc ile kapanır.
 */
export function AddedToCart() {
  const { lastAdded, dismissAdded } = useCart();
  const pathname = usePathname();
  useEffect(() => dismissAdded(), [pathname, dismissAdded]);
  if (!lastAdded || pathname === "/sepet" || pathname.startsWith("/odeme")) return null;
  return <AddedCard key={lastAdded.key} variantId={lastAdded.variantId} quantity={lastAdded.quantity} close={dismissAdded} />;
}

function AddedCard({ variantId, quantity, close }: { variantId: number; quantity: number; close: () => void }) {
  const { quote } = useQuote();
  const { add, items, setDrawerOpen } = useCart();
  const [suggested, setSuggested] = useState<ProductCardData[]>([]);
  const [hold, setHold] = useState(false);
  const [justAdded, setJustAdded] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (hold) return;
    const timer = setTimeout(close, SHOW_MS);
    return () => clearTimeout(timer);
  }, [hold, close]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const need = quote ? Math.max(quote.freeShippingMinKurus - (quote.subtotalKurus - quote.discountKurus), 0) : null;
  useEffect(() => {
    if (need === null) return;
    const controller = new AbortController();
    fetch(`/api/sepete-uyan?v=${Object.keys(items).sort().join(",")}&need=${need}&n=3`, { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<{ products: ProductCardData[] }>) : { products: [] }))
      .then((data) => setSuggested(data.products.slice(0, 3)))
      .catch(() => undefined);
    return () => controller.abort();
    // Öneriler kart açılınca bir kez gelir; öneriden ekleme listeyi oynatmasın.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [need === null]);

  const line = quote?.lines.find((item) => item.variantId === variantId);

  return (
    <div
      ref={box}
      role="status"
      aria-live="polite"
      onMouseEnter={() => setHold(true)}
      onMouseLeave={() => setHold(false)}
      onFocus={() => setHold(true)}
      className="fixed inset-x-2 bottom-2 z-40 rounded-[20px] border border-line bg-white p-3 shadow-2xl shadow-black/20 motion-safe:animate-[toast-in_.2s_ease-out] md:inset-x-auto md:top-[124px] md:right-4 md:bottom-auto md:w-[380px]"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-semibold text-stock">
          <span className="flex size-6 items-center justify-center rounded-full bg-stock text-white"><Check aria-hidden className="size-4" /></span>
          Sepete eklendi
        </p>
        <button type="button" onClick={close} aria-label="Kapat" className="flex size-10 items-center justify-center rounded-full hover:bg-paper">
          <X aria-hidden className="size-5" />
        </button>
      </div>

      {line ? (
        <div className="mt-1 grid grid-cols-[52px_minmax(0,1fr)] gap-3">
          <span className="block aspect-[2/3] w-[52px] overflow-hidden rounded-lg bg-paper">
            <ProductVisual images={line.imagePath ? [{ path: line.imagePath, colorName: null }] : []} colorName={null} kind={line.artKind} colorHex={line.colorHex} thumbnail scene className="block size-full" />
          </span>
          <span className="min-w-0 text-sm">
            <span className="line-clamp-2 font-medium leading-snug">{line.name}</span>
            <span className="block text-[13px] text-muted">{line.colorName}{line.sizeLabel ? `, ${line.sizeLabel} cm` : ""} · {quantity} adet</span>
            <span className="price block font-display font-semibold">{formatTry(line.unitPriceKurus * quantity)}</span>
          </span>
        </div>
      ) : (
        <p className="mt-1 h-[78px] text-sm text-muted">Sepet güncelleniyor.</p>
      )}

      {quote && (
        <p className="price mt-2 rounded-xl bg-paper px-3 py-2 text-[13px]">
          Sepette {quote.lines.reduce((sum, item) => sum + item.quantity, 0)} ürün, toplam <strong className="font-semibold">{formatTry(quote.totalKurus)}</strong>
          {need !== null && quote.freeShippingMinKurus > 0 && (need > 0 ? <>. Kargonun bedava olmasına <strong className="font-semibold text-accent">{formatTry(need)}</strong> kaldı.</> : <span className="font-semibold text-stock">. Kargo bedava.</span>)}
        </p>
      )}

      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => { close(); setDrawerOpen(true); }} className="btn btn-ghost !min-h-11 text-sm">Sepeti gör</button>
        <Link href="/sepet" onClick={close} className="btn btn-primary !min-h-11 text-sm">Sepete git <ArrowRight aria-hidden className="size-4" /></Link>
      </div>

      {suggested.length > 0 && (
        <div className="mt-3 border-t border-line pt-2">
          <p className="text-[13px] font-semibold">Yanına iyi gider</p>
          <ul className="mt-1.5 grid grid-cols-3 gap-2">
            {suggested.map((product) => {
              const variant = product.variants.find((v) => v.stock > 0) ?? product.variants[0];
              const hasSizes = product.variants.some((v) => v.sizeLabel);
              return (
                <li key={product.id} className="relative min-w-0">
                  <Link href={`/urun/${product.slug}`} onClick={close} className="block aspect-square overflow-hidden rounded-lg bg-paper">
                    <ProductVisual images={product.images} colorName={variant.colorName} kind={product.artKind} colorHex={variant.colorHex} alt={product.name} thumbnail scene className="block size-full" />
                  </Link>
                  <span className="price mt-0.5 block truncate text-[12px] font-semibold">{formatTry(variant.priceKurus)}</span>
                  {!hasSizes && (
                    <button
                      type="button"
                      aria-label={`${product.name} sepete ekle`}
                      onClick={() => {
                        add(variant.id, 1, false);
                        setJustAdded(product.id);
                      }}
                      className={`absolute top-1 right-1 flex size-8 items-center justify-center rounded-full text-white shadow ${justAdded === product.id ? "bg-stock" : "bg-brand hover:bg-accent"}`}
                    >
                      {justAdded === product.id ? <Check aria-hidden className="size-4" /> : <Plus aria-hidden className="size-4" />}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
