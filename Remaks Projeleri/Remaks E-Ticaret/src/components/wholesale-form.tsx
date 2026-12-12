"use client";

import { CheckCircle2, Minus, Plus, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { submitWholesaleAction } from "@/app/(store)/wholesale-actions";
import { cleanQuantity } from "@/lib/quantity";
import { tierOf, WHOLESALE_MIN, WHOLESALE_TIERS } from "@/lib/wholesale";
import { PasswordField } from "./account-forms";
import { ProductPicker, type PickerProduct } from "./product-picker";

type Row = { key: number; product: string; productId: number | null; quantity: string; color: string };

const MAX_ROWS = 40;
// Üye girişi gerekince yazılanlar burada tutulur; girişten dönünce form kaldığı yerden açılır.
const DRAFT_KEY = "remaks-toptan-taslak";

// Kademe çubuğunda 0-25-50-300 arası parça parça doğrusal: küçük adetler de çubukta görünür kalsın.
function meterPercent(quantity: number) {
  const stops = [0, ...WHOLESALE_TIERS.map((tier) => tier.min)];
  const share = 100 / (stops.length - 1);
  for (let i = 1; i < stops.length; i += 1) {
    if (quantity <= stops[i]) return (i - 1) * share + ((quantity - stops[i - 1]) / (stops[i] - stops[i - 1])) * share;
  }
  return 100;
}

/** Toplam adede göre hangi kademede olduğunu ve sonrakine ne kaldığını gösterir. */
function TierMeter({ quantity }: { quantity: number }) {
  const { index, tier, next, toNext } = tierOf(quantity);
  const percent = meterPercent(quantity);
  return (
    <div className="rounded-2xl bg-[#1c1917] p-4 text-white">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="price font-display text-2xl font-semibold">
          {quantity.toLocaleString("tr-TR")} <span className="text-base font-medium text-white/60">adet</span>
        </p>
        <p className="text-sm text-white/75" aria-live="polite">
          {tier ? <span className="font-semibold text-[#e0a93b]">{tier.title}</span> : <span className="font-semibold text-[#e0a93b]">{toNext} adet daha ekle</span>}
          {tier && next && <> · {toNext} adet daha: {next.title}</>}
          {!tier && <> · Toptan teklif {WHOLESALE_MIN} adetten başlar</>}
        </p>
      </div>
      <div className="relative mt-4 mb-6 h-2 rounded-full bg-white/15">
        <div className="h-full rounded-full bg-[#e0a93b] transition-[width] duration-500" style={{ width: `${Math.max(percent, 2)}%` }} />
        {WHOLESALE_TIERS.map((item, i) => {
          const left = ((i + 1) / WHOLESALE_TIERS.length) * 100;
          return (
            <span key={item.min} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${left}%` }}>
              <span className={`block size-4 rounded-full ring-4 ring-[#1c1917] ${i <= index ? "bg-[#e0a93b]" : "bg-[#57534e]"}`} />
              <span className={`price absolute top-5 left-1/2 -translate-x-1/2 text-[12px] font-semibold whitespace-nowrap ${i <= index ? "text-[#e0a93b]" : "text-white/50"} ${i === WHOLESALE_TIERS.length - 1 ? "!left-auto right-0 translate-x-0" : ""}`}>
                {item.min}+
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Toptan fiyat talebi. Ürün fotoğraflı listeden seçilir ya da serbest yazılır (katalog dışı istek).
 * Gönderince panele bildirim düşer; müşteri talebini e-postadaki bağlantıdan takip eder.
 */
export function WholesaleForm({ products, initialProductId, contact, loggedIn }: { products: PickerProduct[]; initialProductId: number | null; contact: { name: string; email: string; phone: string }; loggedIn: boolean }) {
  const initial = initialProductId !== null ? products.find((product) => product.id === initialProductId) : undefined;
  const [rows, setRows] = useState<Row[]>([{ key: 1, product: initial?.name ?? "", productId: initial?.id ?? null, quantity: String(WHOLESALE_MIN), color: "" }]);
  const [form, setForm] = useState({ company: "", contactName: contact.name, email: contact.email, phone: contact.phone, city: "", taxInfo: "", note: "", website: "" });
  const [account, setAccount] = useState({ password: "", kvkk: false, marketing: false });
  const [error, setError] = useState<string | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [sent, setSent] = useState<{ number: string; token?: string; accountCreated?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const done = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      localStorage.removeItem(DRAFT_KEY);
      const draft = JSON.parse(raw) as { rows?: Row[]; form?: typeof form };
      // Taslak yalnızca girişten dönüşte bir kez açılır; giriş yapan müşterinin bilgileri öncelikli.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (Array.isArray(draft.rows) && draft.rows.length) setRows(draft.rows.slice(0, MAX_ROWS));
      if (draft.form) setForm((current) => ({ ...draft.form!, contactName: current.contactName || draft.form!.contactName, email: current.email || draft.form!.email, phone: current.phone || draft.form!.phone, website: "" }));
    } catch {
      // Taslak okunamazsa form boş açılır.
    }
  }, []);
  useEffect(() => {
    if (sent) done.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [sent]);

  const update = (key: number, patch: Partial<Row>) => setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const totalQty = rows.reduce((sum, row) => sum + (row.product.trim() ? Number(row.quantity) || 0 : 0), 0);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const items = rows
      .filter((row) => row.product.trim())
      .map((row) => ({ productId: row.productId, name: row.product.trim(), quantity: cleanQuantity(row.quantity), color: row.color.trim() }));
    if (!items.length) {
      setError("En az bir ürün seç.");
      return;
    }
    if (totalQty < WHOLESALE_MIN) {
      setError(`Toptan teklif toplam ${WHOLESALE_MIN} adetten başlar. Daha az adet için ürünü doğrudan sepete ekleyebilirsin.`);
      return;
    }
    setError(null);
    start(async () => {
      const result = await submitWholesaleAction({ ...form, items, ...(loggedIn ? {} : account) });
      setNeedsLogin(Boolean(result.needsLogin));
      if (result.needsLogin) {
        try {
          localStorage.setItem(DRAFT_KEY, JSON.stringify({ rows, form: { ...form, website: "" } }));
        } catch {
          // Saklanamazsa yalnızca giriş bağlantısı gösterilir.
        }
      }
      if (result.error) setError(result.error);
      else setSent({ number: result.number ?? "", token: result.token, accountCreated: result.accountCreated });
    });
  };

  if (sent) {
    return (
      <div ref={done} role="status" className="rounded-[24px] bg-green-50 p-6 text-stock md:p-8">
        <CheckCircle2 aria-hidden className="size-10" />
        <p className="mt-3 font-display text-2xl font-semibold text-ink">Talebin alındı{sent.number ? ` · ${sent.number}` : ""}</p>
        <p className="mt-1 max-w-[60ch] text-[15px] text-ink/80">
          Fiyat teklifini en geç 1 iş günü içinde hazırlayıp {form.email} adresine göndereceğiz. Teklif hazır olunca aynı bağlantıdan görüp tek tıkla onaylayabilirsin.
        </p>
        {sent.accountCreated && <p className="mt-2 max-w-[60ch] text-[15px] text-ink/80">Hesabın da açıldı. Taleplerini ve tekliflerini Hesabım &gt; Toptan tekliflerim&apos;den takip edebilirsin.</p>}
        <div className="mt-5 flex flex-wrap gap-2">
          <Link href="/hesabim/toptan" className="btn btn-primary min-h-11">Toptan tekliflerim</Link>
          {sent.token && <Link href={`/toptan/teklif/${sent.token}`} className="btn btn-ghost min-h-11">Bu talebi görüntüle</Link>}
        </div>
      </div>
    );
  }

  const input = "field mt-1 font-normal";
  return (
    <form onSubmit={submit} className="space-y-6 rounded-[24px] border border-line bg-white p-4 shadow-sm md:p-7" aria-labelledby="toptan-form-baslik">
      <div>
        <h2 id="toptan-form-baslik" className="font-display text-[clamp(24px,1.8vw,32px)] font-semibold">Teklif iste</h2>
        <p className="mt-0.5 text-[15px] text-muted">Ürünleri seç, adetleri yaz. Farklı ürünleri karıştırabilirsin; toplam adet kademeni belirler.</p>
      </div>

      <TierMeter quantity={totalQty} />

      <fieldset className="space-y-2.5">
        <legend className="mb-2 text-[15px] font-semibold">Ürünler</legend>
        {rows.map((row, index) => (
          <div key={row.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-2xl bg-paper p-2.5 md:grid-cols-[minmax(0,1fr)_170px_150px_auto] md:items-center">
            <div className="col-span-2 md:col-span-1">
              <ProductPicker
                products={products}
                value={row.product}
                selectedId={row.productId}
                label={`${index + 1}. ürün`}
                onChange={({ name, productId }) => update(row.key, { product: name, productId })}
              />
            </div>
            <input value={row.color} onChange={(event) => update(row.key, { color: event.target.value })} placeholder="Renk (opsiyonel)" aria-label={`${index + 1}. ürün rengi`} className="field !min-h-12 font-normal" />
            <div className="flex h-12 items-center rounded-xl border border-line bg-white">
              <button type="button" aria-label={`${index + 1}. ürün adedini azalt`} onClick={() => update(row.key, { quantity: String(Math.max(cleanQuantity(row.quantity) - 5, 1)) })} className="flex size-11 items-center justify-center rounded-l-xl text-muted hover:bg-paper hover:text-ink">
                <Minus aria-hidden className="size-4" />
              </button>
              <input
                inputMode="numeric"
                aria-label={`${index + 1}. ürün adedi`}
                value={row.quantity}
                onChange={(event) => update(row.key, { quantity: event.target.value.replace(/\D/g, "").slice(0, 4) })}
                onBlur={() => update(row.key, { quantity: String(cleanQuantity(row.quantity)) })}
                className="price w-full min-w-0 bg-transparent text-center font-semibold outline-none"
              />
              <button type="button" aria-label={`${index + 1}. ürün adedini artır`} onClick={() => update(row.key, { quantity: String(cleanQuantity(row.quantity) + 5) })} className="flex size-11 items-center justify-center rounded-r-xl text-muted hover:bg-paper hover:text-ink">
                <Plus aria-hidden className="size-4" />
              </button>
            </div>
            <button
              type="button"
              aria-label={`${index + 1}. ürünü çıkar`}
              disabled={rows.length === 1}
              onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}
              className="col-start-2 row-start-2 flex size-12 items-center justify-center rounded-xl text-muted hover:bg-white hover:text-danger disabled:opacity-30 md:col-start-auto md:row-start-auto"
            >
              <Trash2 aria-hidden className="size-4" />
            </button>
          </div>
        ))}
        {rows.length < MAX_ROWS && (
          <button
            type="button"
            onClick={() => setRows((current) => [...current, { key: (current.at(-1)?.key ?? 0) + 1, product: "", productId: null, quantity: "10", color: "" }])}
            className="flex min-h-12 w-full items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-line text-sm font-semibold text-accent hover:border-accent hover:bg-accent-tint"
          >
            <Plus aria-hidden className="size-4" /> Başka ürün ekle
          </button>
        )}
      </fieldset>

      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-[15px] font-semibold">Firma bilgileri</legend>
        <label className="block text-[13px] font-medium">Firma adı<input required value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} autoComplete="organization" className={input} /></label>
        <label className="block text-[13px] font-medium">Yetkili ad soyad<input required value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} autoComplete="name" className={input} /></label>
        <label className="block text-[13px] font-medium">E-posta<input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" className={input} /></label>
        <label className="block text-[13px] font-medium">Telefon<input required type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" placeholder="0532 123 45 67" className={input} /></label>
        <label className="block text-[13px] font-medium">Şehir<input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} autoComplete="address-level1" className={input} /></label>
        <label className="block text-[13px] font-medium">Vergi dairesi / no <span className="font-normal text-muted">(isteğe bağlı)</span><input value={form.taxInfo} onChange={(e) => setForm({ ...form, taxInfo: e.target.value })} className={input} /></label>
        <label className="block text-[13px] font-medium sm:col-span-2">
          Not <span className="font-normal text-muted">(isteğe bağlı)</span>
          <textarea rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Teslim tarihi, özel renk/ölçü, sevkiyat adresi gibi istekler" className={`${input} min-h-24`} />
        </label>
        {/* Botlar için gizli alan: insan görmez, doldurursa talep kaydedilmez. */}
        <input tabIndex={-1} autoComplete="off" aria-hidden value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} className="hidden" name="website" />
      </fieldset>

      {loggedIn ? (
        <p className="rounded-2xl bg-paper p-3 text-sm text-ink/80">Talebin hesabına kaydedilecek. Hesabım &gt; Toptan tekliflerim&apos;den takip edebilirsin.</p>
      ) : (
        <fieldset className="space-y-3 rounded-2xl border border-line p-4">
          <legend className="px-1 text-[15px] font-semibold">Hesabını oluştur</legend>
          <p className="text-sm text-muted">
            Talebini ve teklifini takip etmen için bu e-postayla hesap açacağız. Zaten üye misin?{" "}
            <Link href="/giris?sonra=%2Ftoptan%23teklif" className="font-semibold text-accent underline">Giriş yap</Link>
          </p>
          <PasswordField label="Şifre belirle" name="toptan-sifre" required minLength={8} autoComplete="new-password" hint="En az 8 karakter" value={account.password} onChange={(e) => setAccount({ ...account, password: e.target.value })} />
          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" required checked={account.kvkk} onChange={(e) => setAccount({ ...account, kvkk: e.target.checked })} className="mt-0.5 size-[18px] shrink-0 accent-brand" />
            <span><Link href="/yasal/aydinlatma" target="_blank" className="underline">Aydınlatma metnini</Link> okudum.</span>
          </label>
          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" checked={account.marketing} onChange={(e) => setAccount({ ...account, marketing: e.target.checked })} className="mt-0.5 size-[18px] shrink-0 accent-brand" />
            <span>Toptan kampanyalardan e-posta ile haberdar olmak istiyorum. (İsteğe bağlı)</span>
          </label>
        </fieldset>
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-danger">
          {error}
          {needsLogin && (
            <>
              {" "}
              <Link href="/giris?sonra=%2Ftoptan%23teklif" className="font-semibold underline">Giriş yap</Link>
            </>
          )}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="submit" disabled={pending} className="btn min-h-[54px] w-full bg-accent px-8 text-base text-white hover:bg-[#86500a] sm:w-auto">
          <Send aria-hidden className="size-5" /> {pending ? "Gönderiliyor" : "Teklif iste"}
        </button>
        <p className="text-[13px] text-muted">1 iş günü içinde e-postana gelir. Bilgilerin yalnızca bu teklif için kullanılır.</p>
      </div>
    </form>
  );
}
