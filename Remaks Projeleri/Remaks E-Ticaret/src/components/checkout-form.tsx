"use client";

import { PaymentBadges } from "./payment-badges";
import { Lock } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { track } from "@/lib/track";
import { placeOrderAction } from "@/app/(store)/actions";
import { formatTry } from "@/lib/money";
import type { SiteSettings } from "@/lib/settings";
import { useCart } from "./cart-context";
import { CouponBox, PointsEarnCard, TotalsTable, WalletCard } from "./cart-summary";
import { InstallmentTable } from "./installment-table";
import { useQuote } from "./use-quote";
import { forgetRegistry, readRegistryContext, type RegistryContext } from "./registry-client";

type SavedAddress = { id: number; title: string; fullName: string; phone: string; city: string; district: string; line: string };

function Input({ label, ...props }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <input {...props} className="field mt-1 font-normal" />
    </label>
  );
}

export function CheckoutForm({
  customer,
  addresses,
  bankTransfer,
  installments,
}: {
  customer: { email: string; name: string; phone: string } | null;
  addresses: SavedAddress[];
  bankTransfer: { enabled: boolean; expiryHours: number; discountPercent: number };
  installments: SiteSettings["installments"];
}) {
  const { items, ready, coupon, usePoints } = useCart();
  const first = addresses[0];
  const [form, setForm] = useState({
    email: customer?.email ?? "",
    fullName: first?.fullName ?? customer?.name ?? "",
    phone: first?.phone ?? customer?.phone ?? "",
    city: first?.city ?? "",
    district: first?.district ?? "",
    addressLine: first?.line ?? "",
    note: "",
    billingName: "",
    billingTaxOffice: "",
    billingTaxNumber: "",
  });
  const [billingType, setBillingType] = useState<"individual" | "corporate">("individual");
  const [paymentMethod, setPaymentMethod] = useState<"card" | "bank_transfer">("card");
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Çift tıklamada ikinci sipariş oluşmasın diye ödeme denemesine özel anahtar.
  const [checkoutKey] = useState(() => crypto.randomUUID());
  // Ev listesinden eklenen ürün sepetteyse sipariş o listeye sayılır.
  const [registry, setRegistry] = useState<RegistryContext | null>(null);
  useEffect(() => {
    const context = readRegistryContext();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRegistry(context && context.variantIds.some((id) => items[id]) ? context : null);
  }, [items]);
  const { quote, failed, refresh } = useQuote(form.email, paymentMethod);
  // Ödemeye geçiş olayı: sepet ilk kez hesaplanınca bir kez.
  const checkoutTracked = useRef(false);
  useEffect(() => {
    if (!quote || checkoutTracked.current || quote.lines.length === 0) return;
    checkoutTracked.current = true;
    const timer = setTimeout(
      () => track("begin_checkout", { items: quote.lines.map((line) => ({ id: line.sku, name: line.name, priceKurus: line.unitPriceKurus, quantity: line.quantity, variant: line.colorName })), valueKurus: quote.totalKurus }),
      1200,
    );
    return () => clearTimeout(timer);
  }, [quote]);

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!quote || pending) return;
    setError(null);
    startTransition(async () => {
      const result = await placeOrderAction({
        checkoutKey,
        cart: Object.entries(items).map(([id, quantity]) => ({ variantId: Number(id), quantity })),
        couponCode: coupon || null,
        expectedTotalKurus: quote.totalKurus,
        acceptedLegal: accepted,
        paymentMethod,
        usePoints,
        registryToken: registry?.token ?? null,
        details: { ...form, billingType },
      });
      if (result.ok) {
        if (registry) forgetRegistry();
        window.location.assign(result.redirectUrl);
        return;
      }
      setError(result.error);
      if (result.quoteChanged) refresh();
    });
  }

  if (!ready || (!quote && !failed)) return <p className="mt-6 text-muted">Sepet yükleniyor.</p>;
  if (failed || !quote) return <p role="alert" className="mt-6 rounded-2xl bg-accent-tint p-3">Sepet yüklenemedi. Sayfayı yenileyip tekrar dene.</p>;
  if (quote.lines.length === 0) {
    return (
      <div className="stage mt-6 p-10 text-center">
        <p className="font-medium">Sepetin boş.</p>
        <Link href="/" className="btn btn-primary mt-4">Ürünlere göz at</Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-6 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-4">
        {!customer && (
          <p className="stage p-4 text-[15px]">
            Hesabın varsa{" "}
            <Link href="/giris?sonra=/odeme" className="font-medium underline">giriş yap</Link>
            {" "}veya üye olmadan devam et.
          </p>
        )}

        <section className="rounded-[20px] border border-line bg-white p-5">
          <h2 className="text-xl font-medium">İletişim</h2>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <Input label="E-posta" type="email" required autoComplete="email" value={form.email} onChange={set("email")} readOnly={Boolean(customer)} />
            <Input label="Telefon" type="tel" required autoComplete="tel" placeholder="0532 123 45 67" value={form.phone} onChange={set("phone")} />
          </div>
        </section>

        <section className="rounded-[20px] border border-line bg-white p-5">
          <h2 className="text-xl font-medium">Teslimat adresi</h2>
          {addresses.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Kayıtlı adresler">
              {addresses.map((address) => (
                <button
                  key={address.id}
                  type="button"
                  onClick={() =>
                    setForm((current) => ({
                      ...current,
                      fullName: address.fullName,
                      phone: address.phone,
                      city: address.city,
                      district: address.district,
                      addressLine: address.line,
                    }))
                  }
                  className="btn btn-ghost"
                >
                  {address.title}
                </button>
              ))}
            </div>
          )}
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <div className="md:col-span-2">
              <Input label="Ad soyad" required autoComplete="name" value={form.fullName} onChange={set("fullName")} />
            </div>
            <Input label="İl" required autoComplete="address-level1" value={form.city} onChange={set("city")} />
            <Input label="İlçe" required autoComplete="address-level2" value={form.district} onChange={set("district")} />
            <label className="block text-sm font-medium md:col-span-2">
              Açık adres
              <textarea required rows={3} autoComplete="street-address" value={form.addressLine} onChange={set("addressLine")} className="field mt-1 font-normal" />
            </label>
            <label className="block text-sm font-medium md:col-span-2">
              Sipariş notu (isteğe bağlı)
              <textarea rows={2} value={form.note} onChange={set("note")} className="field mt-1 font-normal" />
            </label>
          </div>
        </section>

        <section className="rounded-[20px] border border-line bg-white p-5">
          <h2 className="text-xl font-medium">Fatura bilgileri</h2>
          <div className="mt-3 flex flex-wrap gap-4 text-[15px]" role="radiogroup" aria-label="Fatura türü">
            <label className="flex min-h-11 items-center gap-2">
              <input type="radio" name="billingType" checked={billingType === "individual"} onChange={() => setBillingType("individual")} className="size-[18px] accent-brand" />
              Bireysel
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="radio" name="billingType" checked={billingType === "corporate"} onChange={() => setBillingType("corporate")} className="size-[18px] accent-brand" />
              Kurumsal
            </label>
          </div>
          {billingType === "individual" ? (
            <div className="mt-2">
              <Input label="Faturadaki ad soyad (boşsa teslimat adı yazılır)" autoComplete="off" value={form.billingName} onChange={set("billingName")} />
            </div>
          ) : (
            <div className="mt-2 grid gap-3 md:grid-cols-2">
              <div className="md:col-span-2">
                <Input label="Firma ünvanı" required autoComplete="organization" value={form.billingName} onChange={set("billingName")} />
              </div>
              <Input label="Vergi dairesi" required value={form.billingTaxOffice} onChange={set("billingTaxOffice")} />
              <Input label="Vergi numarası" required inputMode="numeric" pattern="\d{10,11}" title="10 veya 11 haneli numara" value={form.billingTaxNumber} onChange={set("billingTaxNumber")} />
            </div>
          )}
        </section>

        <section className="rounded-[20px] border border-line bg-white p-5">
          <h2 className="text-xl font-medium">Ödeme yöntemi</h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Ödeme yöntemi">
            <label className={`flex min-h-16 cursor-pointer items-start gap-2.5 rounded-2xl border p-3 ${paymentMethod === "card" ? "border-ink" : "border-line"}`}>
              <input type="radio" name="paymentMethod" checked={paymentMethod === "card"} onChange={() => setPaymentMethod("card")} className="mt-0.5 size-[18px] accent-brand" />
              <span>
                <span className="block font-medium">Kredi veya banka kartı</span>
                <span className="block text-[13px] text-muted">Tek çekim veya taksit</span>
              </span>
            </label>
            {bankTransfer.enabled && (
              <label className={`flex min-h-16 cursor-pointer items-start gap-2.5 rounded-2xl border p-3 ${paymentMethod === "bank_transfer" ? "border-ink" : "border-line"}`}>
                <input type="radio" name="paymentMethod" checked={paymentMethod === "bank_transfer"} onChange={() => setPaymentMethod("bank_transfer")} className="mt-0.5 size-[18px] accent-brand" />
                <span>
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    Havale veya EFT
                    {bankTransfer.discountPercent > 0 && <span className="rounded-full bg-transfer-tint px-2 py-0.5 text-[12px] font-semibold text-transfer">%{bankTransfer.discountPercent} indirim</span>}
                  </span>
                  <span className="block text-[13px] text-muted">{bankTransfer.expiryHours} saat içinde ödeme yaparsın, stok senin için ayrılır</span>
                </span>
              </label>
            )}
          </div>
          {paymentMethod === "card" && <InstallmentTable amountKurus={quote.totalKurus} config={installments} />}
        </section>
      </div>

      <aside className="stage p-5 lg:sticky lg:top-32">
        <h2 className="text-xl font-medium">Sipariş özeti</h2>
        <ul className="mt-3 space-y-2 border-b border-line pb-3 text-[15px]">
          {quote.lines.map((line) => (
            <li key={line.variantId} className="flex justify-between gap-3">
              <span>
                {line.quantity} x {line.name}
                <span className="block text-[13px] text-muted">
                  {line.colorName}
                  {line.sizeLabel && `, ${line.sizeLabel} cm`}
                  {line.toProduce > 0 && `, ${line.toProduce} adet üretilecek (${line.productionDays} iş günü)`}
                </span>
              </span>
              <span className="price shrink-0">{formatTry(line.lineTotalKurus)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3"><WalletCard quote={quote} compact /></div>
        <div className="mt-3"><TotalsTable quote={quote} /></div>
        <div className="mt-3"><PointsEarnCard quote={quote} /></div>
        <CouponBox quote={quote} />

        <label className="mt-4 flex items-start gap-2.5 text-sm">
          <input type="checkbox" required checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 size-[18px] shrink-0 accent-brand" />
          <span>
            <Link href="/yasal/on-bilgilendirme" target="_blank" className="underline">Ön bilgilendirme formunu</Link> ve{" "}
            <Link href="/yasal/mesafeli-satis" target="_blank" className="underline">mesafeli satış sözleşmesini</Link> okudum, onaylıyorum.
          </span>
        </label>

        {registry && (
          <p className="mt-3 flex items-start justify-between gap-2 rounded-xl bg-green-50 p-3 text-sm text-stock">
            <span>Bu hediye <strong>{registry.title}</strong> listesinde &quot;alındı&quot; olarak işaretlenecek.</span>
            <button type="button" onClick={() => { forgetRegistry(); setRegistry(null); }} className="shrink-0 text-[13px] font-medium underline">Listeye sayma</button>
          </p>
        )}

        {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-medium text-danger">{error}</p>}

        <button type="submit" disabled={pending} className="btn btn-primary mt-4 min-h-[52px] w-full text-base">
          <Lock aria-hidden className="size-4" />
          {pending ? "Sipariş hazırlanıyor" : paymentMethod === "card" ? `Siparişi onayla, ${formatTry(quote.totalKurus)} öde` : "Siparişi onayla, havale bilgilerini gör"}
        </button>
        <p className="mt-2 text-center text-[13px] text-muted">
          {paymentMethod === "card"
            ? "Kart bilgilerini ödeme kuruluşunun güvenli sayfasına girersin, bizde saklanmaz."
            : "Hesap bilgileri bir sonraki sayfada ve e-postanda olur."}
        </p>
        <div className="mt-3 flex justify-center"><PaymentBadges compact /></div>
      </aside>
    </form>
  );
}
