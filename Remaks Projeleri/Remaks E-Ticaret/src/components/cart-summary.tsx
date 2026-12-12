"use client";

import { Check, Flag, Lock, Minus, PartyPopper, Plus, Tag, Ticket, Trash2, Truck, Wallet, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Quote } from "@/lib/checkout/quote";
import { formatTry } from "@/lib/money";
import type { OfferedCoupon } from "@/lib/offered-coupons";
import { useCart } from "./cart-context";
import { PointsIcon } from "./points-icon";
import { QuantityField } from "./quantity-field";
import { useCountdown } from "./gift-popup";
import { QTY_LIMIT } from "@/lib/quantity";


export function QuantityStepper({ name, quantity, onChange, onRemove }: { name: string; quantity: number; onChange: (value: number) => void; onRemove?: () => void }) {
  return (
    <div className="inline-flex items-center rounded-full border border-line bg-white">
      <button
        type="button"
        aria-label={quantity > 1 || !onRemove ? `${name} adedini azalt` : `${name} sepetten çıkar`}
        disabled={quantity <= 1 && !onRemove}
        onClick={() => (quantity > 1 ? onChange(quantity - 1) : onRemove?.())}
        className="flex size-11 items-center justify-center rounded-full hover:bg-paper disabled:opacity-40"
      >
        {quantity > 1 || !onRemove ? <Minus aria-hidden className="size-4" /> : <Trash2 aria-hidden className="size-4" />}
      </button>
      <QuantityField name={name} value={quantity} onChange={onChange} className="h-11 w-10" />
      <button type="button" aria-label={`${name} adedini artır`} disabled={quantity >= QTY_LIMIT} onClick={() => onChange(quantity + 1)} className="flex size-11 items-center justify-center rounded-full hover:bg-paper disabled:opacity-40">
        <Plus aria-hidden className="size-4" />
      </button>
    </div>
  );
}

function useOfferedCoupons(quote: Quote) {
  const [offers, setOffers] = useState<OfferedCoupon[]>([]);
  const signature = quote.lines.map((line) => `${line.variantId}:${line.quantity}`).join(",");
  useEffect(() => {
    if (!signature) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const items = signature.split(",").map((entry) => {
        const [variantId, quantity] = entry.split(":").map(Number);
        return { variantId, quantity };
      });
      fetch("/api/sepet-kuponlari", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }), signal: controller.signal })
        .then((response) => (response.ok ? (response.json() as Promise<{ coupons: OfferedCoupon[] }>) : { coupons: [] }))
        .then((data) => setOffers(data.coupons))
        .catch(() => undefined);
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [signature]);
  return offers;
}

/** Bilet biçiminde kupon önerileri: kazancı veya eksik koşulu söyler, tek dokunuşla uygular. */
export function CouponOffers({ quote, limit = 4 }: { quote: Quote; limit?: number }) {
  const { coupon, setCoupon } = useCart();
  const offers = useOfferedCoupons(quote);
  const visible = offers.filter((offer) => offer.code !== coupon).slice(0, limit);
  if (visible.length === 0) return null;

  return (
    <section aria-label="Sana uygun kuponlar">
      <p className="flex items-center gap-1.5 text-sm font-semibold"><Ticket aria-hidden className="size-4 text-accent" /> Sana uygun kuponlar</p>
      <ul className="mt-1.5 space-y-1.5">
        {visible.map((offer) => (
          <li key={offer.code} className={`relative flex items-center gap-2 rounded-xl border border-dashed p-2.5 pl-3 ${offer.problem ? "border-line bg-paper" : "border-accent/60 bg-accent-tint"}`}>
            <span className="min-w-0 flex-1">
              <span className="block font-mono text-[13px] font-semibold tracking-wide">{offer.code}</span>
              <span className="block truncate text-[13px] text-ink/80">{offer.title}</span>
              {offer.problem ? (
                <span className="flex items-start gap-1 text-xs text-muted"><Lock aria-hidden className="mt-0.5 size-3 shrink-0" /> {offer.problem}</span>
              ) : (
                <span className="price block text-xs font-semibold text-deal">{formatTry(offer.savingKurus)} kazandırır</span>
              )}
            </span>
            {!offer.problem && (
              <button type="button" onClick={() => setCoupon(offer.code)} className="btn min-h-11 shrink-0 bg-brand !px-4 text-sm text-white hover:bg-accent">Uygula</button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CouponBox({ quote }: { quote: Quote }) {
  const { coupon, setCoupon } = useCart();
  const [value, setValue] = useState("");
  const applied = quote.couponCode;

  return (
    <div>
      {coupon ? (
        <div className={`flex items-center justify-between gap-2 rounded-xl px-3 py-1.5 ${applied ? "bg-green-50" : "bg-paper"}`}>
          <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">
            {applied ? <Check aria-hidden className="size-4 shrink-0 text-stock" /> : <Tag aria-hidden className="size-4 shrink-0 text-accent" />}
            <span className="truncate font-mono">{coupon}</span>
            {applied && <span className="font-sans font-medium text-stock">uygulandı</span>}
          </span>
          <button
            type="button"
            aria-label="Kuponu kaldır"
            onClick={() => setCoupon("")}
            className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-white"
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
      ) : (
        <div
          className="flex gap-2"
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              setCoupon(value);
              setValue("");
            }
          }}
        >
          <label className="min-w-0 flex-1">
            <span className="sr-only">Kupon kodu</span>
            <input
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder="Kupon kodun var mı?"
              autoComplete="off"
              className="field"
            />
          </label>
          <button
            type="button"
            disabled={!value.trim()}
            onClick={() => {
              setCoupon(value);
              setValue("");
            }}
            className="btn btn-ghost disabled:opacity-50"
          >
            Uygula
          </button>
        </div>
      )}
      {coupon && !applied && quote.couponProblem && (
        <p role="alert" className="mt-1.5 text-sm text-danger">{quote.couponProblem}</p>
      )}
    </div>
  );
}

/** Kargo bedava barı: yoldaki kamyon, sepet büyüdükçe bayrağa yaklaşır. Hesap sepetin her adımında aynı. */
export function ShippingProgress({ quote }: { quote: Quote }) {
  const min = quote.freeShippingMinKurus;
  if (quote.lines.length === 0) return null;
  const spent = quote.subtotalKurus - quote.discountKurus;
  const remaining = min - spent;
  const done = min > 0 && remaining <= 0;
  const percent = min > 0 ? Math.min(Math.round((spent / min) * 100), 100) : 0;

  return (
    <div className={`rounded-2xl border p-3 ${done ? "border-green-200 bg-green-50" : "border-accent/25 bg-accent-tint"}`}>
      <div className="flex items-center justify-between gap-3">
        <p className="price min-w-0 text-sm font-semibold leading-snug">
          {min <= 0 ? (
            "Siparişin takip numarasıyla, anlaşmalı kargo firmasıyla gelir."
          ) : done ? (
            <span className="flex items-center gap-1.5 text-stock"><PartyPopper aria-hidden className="size-4 shrink-0" /> Kargo bedava!</span>
          ) : (
            <>Kargonun bedava olmasına <span className="text-accent">{formatTry(remaining)}</span> kaldı</>
          )}
        </p>
        <Truck aria-hidden className={`size-5 shrink-0 ${done ? "text-stock" : "text-accent"}`} />
      </div>
      {min > 0 && (
        <div className="relative mx-1 mt-4 mb-1">
          <div
            role="progressbar"
            aria-label="Ücretsiz kargoya ilerleme"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-2.5 overflow-hidden rounded-full bg-white"
          >
            <div className={`ship-fill h-full rounded-full transition-[width] duration-500 ${done ? "bg-stock" : "bg-accent"}`} style={{ width: `${percent}%` }} />
          </div>
          <span
            aria-hidden
            className={`absolute top-1/2 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-white shadow transition-[left] duration-500 ${done ? "bg-stock" : "bg-accent"}`}
            style={{ left: `${Math.max(percent, 4)}%` }}
          >
            <Truck className="size-4" />
          </span>
          {!done && <Flag aria-hidden className="absolute -top-3 -right-1 size-4 text-ink" />}
        </div>
      )}
    </div>
  );
}

export function TotalsTable({ quote }: { quote: Quote }) {
  return (
    <dl className="price space-y-1.5 text-[15px]">
      <div className="flex justify-between gap-4">
        <dt>Ürünler</dt>
        <dd>{formatTry(quote.subtotalKurus)}</dd>
      </div>
      {quote.applied.map((promotion) => (
        <div key={`${promotion.promotionId}-${promotion.couponId}`} className="flex justify-between gap-4 text-deal">
          <dt className="min-w-0">{promotion.code ? `Kupon: ${promotion.code}` : promotion.name}</dt>
          {/* Hediye kuponu fiyattan düşmez: tutar yerine hediye yazılır. */}
          <dd className="shrink-0">{promotion.discountKurus > 0 ? `-${formatTry(promotion.discountKurus)}` : "Hediye ürün"}</dd>
        </div>
      ))}
      {quote.pointsUsedKurus > 0 && (
        <div className="flex justify-between gap-4 text-deal">
          <dt>RemiPara</dt>
          <dd>-{formatTry(quote.pointsUsedKurus)}</dd>
        </div>
      )}
      {quote.transferDiscountKurus > 0 && (
        <div className="flex justify-between gap-4 text-transfer">
          <dt>Havale/EFT indirimi (%{quote.transferDiscountPercent})</dt>
          <dd>-{formatTry(quote.transferDiscountKurus)}</dd>
        </div>
      )}
      <div className="flex justify-between gap-4">
        <dt>Kargo</dt>
        <dd>
          {quote.shippingKurus === 0 ? (
            <span className="font-medium text-stock">Bedava</span>
          ) : (
            formatTry(quote.shippingKurus)
          )}
        </dd>
      </div>
      <div className="flex items-baseline justify-between gap-4 border-t border-line pt-2">
        <dt className="font-medium">Toplam</dt>
        <dd className="font-display text-2xl font-semibold">{formatTry(quote.totalKurus)}</dd>
      </div>
    </dl>
  );
}

const points = (kurus: number) => (kurus / 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 });

/**
 * Bu alışverişin kazandıracağı puanı ve teslimden sonra cüzdanda olacak bakiyeyi gösterir.
 * Rakamlar sunucudaki teklif hesabından gelir; teslimde yüklenen puanla aynı formül.
 */
export function PointsEarnCard({ quote, compact = false }: { quote: Quote; compact?: boolean }) {
  const loyalty = quote.loyalty;
  if (!loyalty) return null;
  const orderTotal = loyalty.earnKurus + loyalty.firstOrderBonusKurus;
  const guest = loyalty.balanceAfterKurus === null;
  const guestTotal = orderTotal + loyalty.signupBonusKurus;
  if ((guest ? guestTotal : orderTotal) <= 0) return null;
  const walletAfter = guest ? null : (loyalty.balanceAfterKurus ?? 0) + orderTotal;

  return (
    <section aria-label="Kazanacağın RemiPara" className="price rounded-2xl bg-green-50 p-3 ring-1 ring-green-200">
      <div className="flex items-center gap-2.5">
        <PointsIcon className="size-10 shrink-0" />
        <p className="min-w-0 flex-1 text-[15px] leading-snug">
          {guest ? (
            <>
              Üye olursan <span className="font-display text-lg font-bold text-stock">+{points(guestTotal)} RemiPara</span>
            </>
          ) : (
            <>
              Bu alışverişten <span className="font-display text-lg font-bold text-stock">+{points(orderTotal)} RemiPara</span>
            </>
          )}
          <span className="block text-[13px] text-muted">1 RemiPara = 1 TL, sonraki alışverişte indirim olarak kullanılır.</span>
        </p>
      </div>
      {!compact && (
        <ul className="mt-2.5 space-y-1 border-t border-green-200 pt-2.5 text-[13px]">
          {loyalty.earnKurus > 0 && (
            <li className="flex justify-between gap-3">
              <span className="text-ink/75">Alışveriş kazancı{loyalty.earnPercent > 0 ? ` (%${loyalty.earnPercent.toLocaleString("tr-TR")})` : ""}</span>
              <span className="font-semibold">+{points(loyalty.earnKurus)}</span>
            </li>
          )}
          {loyalty.firstOrderBonusKurus > 0 && (
            <li className="flex justify-between gap-3">
              <span className="text-ink/75">İlk alışveriş hediyesi</span>
              <span className="font-semibold">+{points(loyalty.firstOrderBonusKurus)}</span>
            </li>
          )}
          {guest && loyalty.signupBonusKurus > 0 && (
            <li className="flex justify-between gap-3">
              <span className="text-ink/75">Üyelik hoş geldin hediyesi</span>
              <span className="font-semibold">+{points(loyalty.signupBonusKurus)}</span>
            </li>
          )}
          {walletAfter !== null && (
            <li className="flex items-center justify-between gap-3 pt-1 font-semibold">
              <span className="flex items-center gap-1.5"><Wallet aria-hidden className="size-4 text-stock" /> Teslimden sonra cüzdanında</span>
              <span>{points(walletAfter)} RemiPara</span>
            </li>
          )}
        </ul>
      )}
      {(guest || !compact) && <p className="mt-2 text-[12px] text-muted">
        {guest ? (
          <>
            RemiPara yalnızca üyelere yüklenir.{" "}
            <a href="/kayit?sonra=/sepet" className="font-semibold text-stock underline">Üye ol</a> ya da{" "}
            <a href="/giris?sonra=/sepet" className="font-semibold text-stock underline">giriş yap</a>.
          </>
        ) : (
          "RemiPara, sipariş teslim edilince cüzdanına yüklenir. İade edilen ürünün kazancı düşer."
        )}
      </p>}
    </section>
  );
}

/**
 * Cüzdan: bakiyedeki puanı bu alışverişte indirim olarak kullanma anahtarı. Sepette gösterilir;
 * seçim saklanır ve ödeme adımında da geçerli olur. Yalnızca bakiyesi olan üyede çıkar.
 */
export function WalletCard({ quote, compact = false }: { quote: Quote; compact?: boolean }) {
  const { usePoints, setUsePoints } = useCart();
  const balance = quote.loyalty?.balanceKurus ?? 0;
  if (!quote.loyalty || balance <= 0) return null;
  const used = quote.pointsUsedKurus;
  // Toplamdan en az 1 TL kalır; bakiyenin tamamı her zaman kullanılamayabilir.
  const usable = usePoints ? used : Math.min(balance, Math.max(quote.subtotalKurus - quote.discountKurus - 100, 0));

  return (
    <section aria-label="Cüzdanım" className={`price rounded-2xl border p-3 transition-colors ${usePoints ? "border-stock bg-green-50" : "border-line bg-white"}`}>
      <div className="flex items-center gap-3">
        <span aria-hidden className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${usePoints ? "bg-stock text-white" : "bg-paper text-ink"}`}>
          <Wallet className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-snug">Cüzdanında {points(balance)} RemiPara var</p>
          {quote.loyalty.giftKurus > 0 && quote.loyalty.giftExpiresAt && <GiftLeft kurus={quote.loyalty.giftKurus} until={quote.loyalty.giftExpiresAt} />}
          <p className="text-[13px] text-muted">
            {usePoints && used > 0 ? (
              <>
                <span className="font-semibold text-stock">{formatTry(used)} indirim uygulandı</span>
                {balance - used > 0 ? ` · ${points(balance - used)} RemiPara kalır` : ""}
              </>
            ) : usable > 0 ? (
              `Kullanırsan bu siparişte ${formatTry(usable)} indirim`
            ) : (
              "Bu sepette kullanılabilecek tutar yok"
            )}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={usePoints}
          aria-label="RemiPara kullan"
          disabled={!usePoints && usable <= 0}
          onClick={() => setUsePoints(!usePoints)}
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-40 ${usePoints ? "bg-stock" : "bg-line"}`}
        >
          <span className={`absolute top-1 left-1 size-5 rounded-full bg-white shadow transition-transform ${usePoints ? "translate-x-5" : ""}`} />
        </button>
      </div>
      {!compact && !usePoints && usable > 0 && (
        <button type="button" onClick={() => setUsePoints(true)} className="mt-2.5 flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-ink text-sm font-semibold text-white hover:bg-ink/90">
          {points(usable)} RemiPara kullan
        </button>
      )}
    </section>
  );
}

/** Cüzdan kartında hediye kısmının kalan süresi: "50 hediye · 6 gün 4 saat kaldı". */
function GiftLeft({ kurus, until }: { kurus: number; until: string }) {
  const time = useCountdown(until);
  return (
    <p className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-[#fef9c3] px-2 py-0.5 text-[12px] font-semibold text-[#854d0e]" suppressHydrationWarning>
      {points(kurus)} hediye{time ? ` · ${time.days > 0 ? `${time.days} gün ` : ""}${time.hours} sa ${time.minutes} dk kaldı` : ""}
    </p>
  );
}
