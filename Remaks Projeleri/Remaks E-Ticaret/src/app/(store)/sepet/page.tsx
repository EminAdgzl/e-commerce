"use client";

import { ArrowRight, ShieldCheck, ShoppingBag, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useCart } from "@/components/cart-context";
import { AddOnStrip, SavingsCard } from "@/components/cart-extras";
import { CouponBox, CouponOffers, PointsEarnCard, QuantityStepper, ShippingProgress, TotalsTable, WalletCard } from "@/components/cart-summary";
import { ProductRail } from "@/components/product-card";
import { ProductVisual } from "@/components/product-visual";
import { PaymentBadges } from "@/components/payment-badges";
import { MascotHints, type MascotHint } from "@/components/shop-mascot";
import { RecentlyViewed } from "@/components/store-lists";
import { useQuote } from "@/components/use-quote";
import type { ProductCardData } from "@/lib/catalog";
import { formatTry } from "@/lib/money";

// Sepet: ürünler, "bunu da ekle", kazanç özeti; ödemeye yalnızca buradan geçilir.
export default function CartPage() {
  const { setQuantity, remove, ready, items } = useCart();
  const { quote, failed } = useQuote();
  const [suggested, setSuggested] = useState<ProductCardData[]>([]);

  const variantKey = Object.keys(items).sort().join(",");
  const loaded = quote !== null;

  useEffect(() => {
    if (!loaded) return;
    const controller = new AbortController();
    fetch(`/api/sepete-uyan?v=${variantKey}&n=8`, { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<{ products: ProductCardData[] }>) : { products: [] }))
      .then((data) => setSuggested(data.products))
      .catch(() => undefined);
    return () => controller.abort();
  }, [variantKey, loaded]);

  const empty = quote !== null && quote.lines.length === 0;

  // Dolabın sepette söyleyeceği önemli konular: bu sepetin gerçek hesabından.
  const mascotHints: MascotHint[] = [];
  if (quote && quote.lines.length > 0) {
    const listSaving = quote.lines.reduce((sum, line) => sum + Math.max((line.comparePriceKurus ?? 0) - line.unitPriceKurus, 0) * line.quantity, 0);
    const shippingSaving = quote.shippingBeforeDiscountKurus - quote.shippingKurus;
    const totalSaving = listSaving + quote.discountKurus + shippingSaving;
    if (totalSaving > 0) {
      const parts = [listSaving > 0 && `indirimlerden ${formatTry(listSaving)}`, quote.discountKurus > 0 && `kampanya ve kupondan ${formatTry(quote.discountKurus)}`, shippingSaving > 0 && `kargodan ${formatTry(shippingSaving)}`].filter(Boolean);
      mascotHints.push({ text: `Bu sepette toplam ${formatTry(totalSaving)} kazanıyorsun: ${parts.join(", ")}.` });
    }
    const remaining = quote.freeShippingMinKurus - quote.subtotalKurus;
    if (quote.freeShippingMinKurus > 0) {
      mascotHints.push(remaining > 0 ? { text: `${formatTry(remaining)} daha eklersen kargo bedava.` } : { text: "Kargo bedava, tebrikler." });
    }
    const produced = quote.lines.filter((line) => line.toProduce > 0);
    if (produced.length > 0) {
      const days = Math.max(...produced.map((line) => line.productionDays));
      mascotHints.push({ text: `${produced.map((line) => line.name).slice(0, 2).join(", ")}${produced.length > 2 ? " ve diğerleri" : ""} senin için üretilecek: en geç ${days} iş gününde kargoda.` });
    }
    if (quote.couponProblem) mascotHints.push({ text: `Kupon şu an geçmiyor: ${quote.couponProblem}` });
  }
  const count = quote?.lines.reduce((sum, line) => sum + line.quantity, 0) ?? 0;

  return (
    <>
    <MascotHints hints={mascotHints} />
    <div className={`wrap-read pt-3 md:pt-5 ${quote && !empty ? "pb-24 md:pb-0" : ""}`}>
      <h1 className="flex items-baseline gap-2 text-2xl font-medium md:text-3xl">
        Sepetim
        {count > 0 && <span className="price font-sans text-[15px] font-normal text-muted">{count} ürün</span>}
      </h1>

      {failed && (
        <p role="alert" className="mt-3 rounded-2xl bg-accent-tint p-3">Sepet yüklenemedi. Sayfayı yenileyip tekrar dene.</p>
      )}

      {!failed && (!ready || !quote) && <p className="mt-4 text-muted">Sepet yükleniyor.</p>}

      {empty && (
        <div className="mt-4 rounded-[20px] bg-paper p-8 text-center">
          <ShoppingBag aria-hidden className="mx-auto size-10 text-accent" />
          <p className="mt-2 text-lg font-medium">Sepetin boş</p>
          <p className="mt-0.5 text-[15px] text-muted">Stoktaki modellerden birkaç öneri aşağıda.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link href="/arama?stok=1" className="btn btn-primary">Hemen kargoda olanlar</Link>
            <Link href="/arama?indirim=1" className="btn btn-ghost">İndirimdekiler</Link>
          </div>
        </div>
      )}

      {quote && quote.lines.length > 0 && (
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-6">
          <div className="min-w-0 space-y-2.5">
            <ShippingProgress quote={quote} />
            <ul className="divide-y divide-line rounded-[20px] border border-line bg-white">
              {quote.lines.map((line) => {
                // Üstü çizili tutar: indirimden önceki fiyat (varsa) üzerinden; kampanya indirimi de düşülmüş toplamla kıyaslanır.
                const before = Math.max(line.comparePriceKurus ?? 0, line.unitPriceKurus) * line.quantity;
                const saved = before - line.lineTotalKurus;
                return (
                  <li key={line.variantId} className="grid grid-cols-[72px_minmax(0,1fr)] gap-3 p-3 md:grid-cols-[96px_minmax(0,1fr)] md:gap-4 md:p-4">
                    <Link href={`/urun/${line.slug}`} tabIndex={-1} aria-hidden className="block aspect-[2/3] overflow-hidden rounded-xl bg-paper">
                      <ProductVisual images={line.imagePath ? [{ path: line.imagePath, colorName: null }] : []} colorName={null} kind={line.artKind} colorHex={line.colorHex} thumbnail scene className="block size-full" />
                    </Link>
                    <div className="flex min-w-0 flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link href={`/urun/${line.slug}`} className="line-clamp-2 text-[15px] font-medium leading-snug hover:underline">{line.name}</Link>
                          <p className="text-[13px] text-muted">{line.colorName}{line.sizeLabel && `, ${line.sizeLabel} cm`}</p>
                        </div>
                        <button type="button" aria-label={`${line.name} sepetten çıkar`} onClick={() => remove(line.variantId)} className="-mt-2 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-paper hover:text-danger">
                          <Trash2 aria-hidden className="size-4" />
                        </button>
                      </div>
                      <p className="text-[13px]">
                        {line.fromStock > 0 && <span className="block text-stock">{line.fromStock} adet stoktan, {line.stockShipDays} iş gününde kargoda</span>}
                        {line.toProduce > 0 && <span className="block text-made">{line.toProduce} adet üretilecek, {line.productionDays} iş gününde kargoda</span>}
                      </p>
                      <div className="mt-auto flex items-end justify-between gap-2 pt-1.5">
                        <QuantityStepper name={line.name} quantity={line.quantity} onChange={(value) => setQuantity(line.variantId, value)} />
                        <p className="price text-right">
                          {saved > 0 && <s className="block text-xs text-muted">{formatTry(before)}</s>}
                          <span className={`font-display text-lg font-semibold ${saved > 0 ? "text-deal" : ""}`}>{formatTry(line.lineTotalKurus)}</span>
                          {saved > 0 && <span className="block text-xs font-semibold text-deal">{formatTry(saved)} indirim</span>}
                        </p>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            {/* Sepete uyan ilk 4 ürün burada, kalanı sayfanın altındaki rafta. */}
            <AddOnStrip products={suggested.slice(0, 4)} />
          </div>

          <aside className="space-y-3 rounded-[20px] border border-line bg-white p-4 md:p-5 lg:sticky lg:top-28" aria-label="Sipariş özeti">
            <h2 className="text-lg font-medium">Sipariş özeti</h2>
            <SavingsCard quote={quote} />
            <CouponOffers quote={quote} />
            <CouponBox quote={quote} />
            <WalletCard quote={quote} />
            <TotalsTable quote={quote} />
            <PointsEarnCard quote={quote} />
            <Link href="/odeme" className="btn hidden min-h-[54px] w-full bg-accent text-base text-white hover:bg-[#86500a] md:flex">
              Ödemeye geç <ArrowRight aria-hidden className="size-5" />
            </Link>
            <ul className="space-y-1 text-[13px] text-muted">
              <li className="flex items-center gap-2"><ShieldCheck aria-hidden className="size-4 shrink-0 text-accent" /> Kart bilgilerin bizde saklanmaz.</li>
              <li className="flex items-center gap-2"><Undo2 aria-hidden className="size-4 shrink-0 text-accent" /> Teslimden sonra 14 gün cayma hakkın var.</li>
            </ul>
            <div className="border-t border-line pt-3">
              <p className="mb-2 text-[13px] font-semibold">Güvenli ödeme</p>
              <PaymentBadges compact />
            </div>
          </aside>

          {/* Telefonda toplam ve ödeme düğmesi alt menünün hemen üstünde kalır. */}
          <div className="fixed inset-x-0 bottom-[calc(57px+env(safe-area-inset-bottom))] z-[25] flex items-center gap-3 border-t border-line bg-white px-4 py-2 md:hidden">
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-muted">Toplam</span>
              <span className="price block font-display text-lg font-semibold leading-tight">{formatTry(quote.totalKurus)}</span>
            </span>
            <Link href="/odeme" className="btn min-h-12 shrink-0 bg-accent px-6 text-white">Ödemeye geç <ArrowRight aria-hidden className="size-4" /></Link>
          </div>
        </div>
      )}

      {(empty ? suggested : suggested.slice(4)).length > 0 && (
        <section className="mt-8" aria-labelledby="oneri">
          <h2 id="oneri" className="section-title !text-[clamp(22px,2vw,32px)]">{empty ? "Stoktaki modeller" : "Sepetine uyanlar"}</h2>
          <div className="mt-3"><ProductRail products={empty ? suggested : suggested.slice(4)} label={empty ? "Stoktaki modeller" : "Sepetine uyanlar"} /></div>
        </section>
      )}

      <RecentlyViewed />
    </div>
    </>
  );
}
