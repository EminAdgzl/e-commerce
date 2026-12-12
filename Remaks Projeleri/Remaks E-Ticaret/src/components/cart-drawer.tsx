"use client";

import { ArrowRight, ShieldCheck, X } from "lucide-react";
import { PaymentBadges } from "./payment-badges";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ProductCardData } from "@/lib/catalog";
import { formatTry } from "@/lib/money";
import { useCart } from "./cart-context";
import { CouponOffers, PointsEarnCard, QuantityStepper, ShippingProgress } from "./cart-summary";
import { ProductVisual } from "./product-visual";
import { useQuote } from "./use-quote";

/** Sepete eklenince sağdan açılır: sonuç, kargoya kalan tutar, uyan ürünler ve ödeme düğmesi tek yerde. */
export function CartDrawer() {
  const { drawerOpen, setDrawerOpen } = useCart();
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);

  // Ödeme adımında dikkat dağıtmaz; sayfa değişince kapanır.
  useEffect(() => setDrawerOpen(false), [pathname, setDrawerOpen]);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (drawerOpen && !element.open) element.showModal();
    if (!drawerOpen && element.open) element.close();
  }, [drawerOpen]);

  return (
    <dialog
      ref={dialog}
      aria-label="Sepetin"
      onClose={() => setDrawerOpen(false)}
      onClick={(event) => {
        if (event.target === dialog.current) setDrawerOpen(false);
      }}
      className="drawer"
    >
      {drawerOpen && <DrawerBody close={() => setDrawerOpen(false)} />}
    </dialog>
  );
}

function DrawerBody({ close }: { close: () => void }) {
  const { quote, failed } = useQuote();
  const { setQuantity, remove, add, items } = useCart();
  const [suggested, setSuggested] = useState<ProductCardData[]>([]);

  const variantKey = Object.keys(items).sort().join(",");
  const need = quote ? Math.max(quote.freeShippingMinKurus - (quote.subtotalKurus - quote.discountKurus), 0) : null;

  useEffect(() => {
    if (need === null) return;
    const controller = new AbortController();
    fetch(`/api/sepete-uyan?v=${variantKey}&need=${need}`, { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<{ products: ProductCardData[] }>) : { products: [] }))
      .then((data) => setSuggested(data.products))
      .catch(() => undefined);
    return () => controller.abort();
    // Yalnızca sepetteki ürünler değişince yenilenir; adet değişimi listeyi oynatmasın.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variantKey, need === null]);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-line p-4">
        <h2 className="text-xl font-medium">Sepetin</h2>
        <button type="button" onClick={close} aria-label="Sepeti kapat" className="flex size-11 items-center justify-center rounded-full hover:bg-paper">
          <X aria-hidden className="size-5" />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {failed && <p role="alert" className="rounded-2xl bg-accent-tint p-3">Sepet yüklenemedi. Sayfayı yenileyip tekrar dene.</p>}
        {!failed && !quote && <p className="text-muted">Sepet yükleniyor.</p>}
        {quote && quote.lines.length === 0 && <p className="text-muted">Sepetin boş.</p>}
        {quote && <ShippingProgress quote={quote} />}
        {quote && quote.lines.length > 0 && <CouponOffers quote={quote} limit={2} />}

        {quote && quote.lines.length > 0 && (
          <ul className="space-y-3">
            {quote.lines.map((line) => (
              <li key={line.variantId} className="grid grid-cols-[72px_minmax(0,1fr)] gap-3">
                <span className="block aspect-[2/3] w-[72px] overflow-hidden rounded-xl bg-paper">
                  <ProductVisual images={line.imagePath ? [{ path: line.imagePath, colorName: null }] : []} colorName={null} kind={line.artKind} colorHex={line.colorHex} thumbnail scene className="block size-full" />
                </span>
                <div className="min-w-0">
                  <Link href={`/urun/${line.slug}`} onClick={close} className="line-clamp-2 text-[15px] font-medium leading-snug hover:underline">{line.name}</Link>
                  <p className="text-[13px] text-muted">{line.colorName}{line.sizeLabel && `, ${line.sizeLabel} cm`}</p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <QuantityStepper name={line.name} quantity={line.quantity} onChange={(value) => setQuantity(line.variantId, value)} onRemove={() => remove(line.variantId)} />
                    <span className="price font-display font-semibold">{formatTry(line.lineTotalKurus)}</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {quote && quote.lines.length > 0 && <PointsEarnCard quote={quote} compact />}

        {suggested.length > 0 && (
          <section aria-labelledby="sepete-uyan" className="border-t border-line pt-4">
            <h3 id="sepete-uyan" className="font-medium">Sepetine uyanlar</h3>
            <ul className="mt-2 space-y-2">
              {suggested.map((product) => {
                const variant = product.variants.find((v) => v.stock > 0) ?? product.variants[0];
                const hasSizes = product.variants.some((v) => v.sizeLabel);
                return (
                  <li key={product.id} className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-paper p-2">
                    <span className="block aspect-[2/3] w-14 overflow-hidden rounded-lg bg-white">
                      <ProductVisual images={product.images} colorName={variant.colorName} kind={product.artKind} colorHex={variant.colorHex} thumbnail scene className="block size-full" />
                    </span>
                    <span className="min-w-0">
                      <Link href={`/urun/${product.slug}`} onClick={close} className="line-clamp-1 text-sm font-medium hover:underline">{product.name}</Link>
                      <span className="price block text-sm">{formatTry(variant.priceKurus)}</span>
                    </span>
                    {hasSizes ? (
                      <Link href={`/urun/${product.slug}`} onClick={close} className="btn btn-ghost !min-h-10 !px-3 text-sm">Seç</Link>
                    ) : (
                      <button type="button" onClick={() => add(variant.id, 1)} aria-label={`${product.name} sepete ekle`} className="btn btn-ghost !min-h-10 !px-3 text-sm">Ekle</button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      {quote && quote.lines.length > 0 && (
        <footer className="border-t border-line p-4">
          <div className="price flex items-baseline justify-between gap-3">
            <span className="font-medium">Toplam</span>
            <span className="font-display text-2xl font-semibold">{formatTry(quote.totalKurus)}</span>
          </div>
          <p className="text-[13px] text-muted">{quote.shippingKurus === 0 ? "Kargo bedava" : `${formatTry(quote.shippingKurus)} kargo dahil`}</p>
          {/* Ödemeye her zaman sepet sayfasından geçilir; kupon ve RemiPara orada uygulanır. */}
          <Link href="/sepet" onClick={close} className="btn btn-primary mt-3 min-h-[52px] w-full text-base">
            Sepete git <ArrowRight aria-hidden className="size-5" />
          </Link>
          <div className="mt-2 flex items-center justify-center gap-3">
            <button type="button" onClick={close} className="min-h-11 text-sm font-medium underline">Alışverişe devam et</button>
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-[13px] text-muted">
            <ShieldCheck aria-hidden className="size-4 shrink-0" />
            Kart bilgilerin bizde saklanmaz.
          </p>
          <div className="mt-2"><PaymentBadges compact /></div>
        </footer>
      )}
    </div>
  );
}
