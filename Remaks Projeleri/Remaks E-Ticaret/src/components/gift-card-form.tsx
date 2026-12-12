"use client";

import { CheckCircle2, CreditCard, Gift, Lock, Sparkles, Wallet } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { buyGiftCardAction, redeemGiftCardAction, type RedeemState } from "@/app/(store)/gift-card-actions";
import { formatTry } from "@/lib/money";
import { useFormAction } from "./use-form-action";

const bonusOf = (kurus: number, percent: number) => Math.floor((kurus * Math.max(percent, 0)) / 100);
const percentText = (percent: number) => `%${percent.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;

/** Kartın görünümü: formu doldururken canlı güncellenir; e-postadaki kartla aynı bilgileri taşır. */
export function GiftCardVisual({ amountKurus, to, from, message, bonusPercent = 0, className = "" }: { amountKurus: number | null; to: string; from: string; message: string; bonusPercent?: number; className?: string }) {
  return (
    <div className={`relative aspect-[1.586/1] w-full overflow-hidden rounded-[22px] bg-[#1c1917] p-[6%] text-white shadow-2xl shadow-black/25 ${className}`}>
      <svg aria-hidden viewBox="0 0 400 252" className="absolute inset-0 size-full" preserveAspectRatio="none">
        <path d="M0 190 C 90 150, 170 240, 400 160 L400 252 L0 252 Z" fill="#e0a93b" fillOpacity="0.14" />
        <path d="M290 0 L290 252" stroke="#e0a93b" strokeOpacity="0.55" strokeWidth="10" />
        <path d="M0 74 L400 74" stroke="#e0a93b" strokeOpacity="0.55" strokeWidth="10" />
        <circle cx="290" cy="74" r="20" fill="#1c1917" stroke="#e0a93b" strokeWidth="6" />
      </svg>
      {bonusPercent > 0 && (
        <span className="price absolute right-[5%] bottom-[8%] z-10 rotate-[-4deg] rounded-full bg-[#facc15] px-[3.5%] py-[1.2%] text-[clamp(10px,1.6vw,13px)] font-bold text-[#14532d] shadow-lg">
          +{percentText(bonusPercent)} bonus
        </span>
      )}
      <div className="relative flex h-full flex-col">
        <p className="font-display text-[clamp(13px,2.2vw,18px)] font-semibold tracking-wide text-[#e0a93b]">REMAKS</p>
        <p className="text-[clamp(10px,1.6vw,13px)] text-white/70">Hediye kartı</p>
        <p className="price mt-auto font-display text-[clamp(28px,6vw,52px)] leading-none font-semibold">{amountKurus ? formatTry(amountKurus) : "₺—"}</p>
        <p className="mt-2 truncate text-[clamp(11px,1.7vw,14px)]">
          <span className="text-white/60">Kime: </span>{to || "…"}
          <span className="ml-3 text-white/60">Kimden: </span>{from || "…"}
        </p>
        {message && <p className="mt-1 line-clamp-2 text-[clamp(10px,1.5vw,13px)] text-white/75 italic">“{message}”</p>}
      </div>
    </div>
  );
}

type Mode = "self" | "gift";

export function GiftCardForm({
  presets,
  min,
  max,
  defaults,
  registry,
  bonusPercent,
  initialMode,
}: {
  presets: number[];
  min: number;
  max: number;
  defaults: { name: string; phone: string; city: string };
  registry: { token: string; title: string } | null;
  bonusPercent: number;
  initialMode: Mode;
}) {
  const [mode, setMode] = useState<Mode>(registry ? "gift" : initialMode);
  const [amount, setAmount] = useState<number | null>(presets[1] ?? presets[0]);
  const [custom, setCustom] = useState("");
  const [recipientName, setRecipientName] = useState(registry?.title ?? "");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [buyerName, setBuyerName] = useState(defaults.name);
  const [phone, setPhone] = useState(defaults.phone);
  const [city, setCity] = useState(defaults.city);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const customKurus = /^\d{1,5}$/.test(custom) ? Number(custom) * 100 : null;
  const amountKurus = custom ? customKurus : amount;
  const self = mode === "self";
  const bonus = amountKurus ? bonusOf(amountKurus, bonusPercent) : 0;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!amountKurus || amountKurus < min || amountKurus > max) return setError(`Tutar ${formatTry(min)} ile ${formatTry(max)} arasında olmalı.`);
    startTransition(async () => {
      const result = await buyGiftCardAction({
        mode,
        amountTl: amountKurus / 100,
        buyerName,
        buyerPhone: phone,
        buyerCity: city,
        recipientName,
        recipientEmail,
        message: self ? "" : message,
        registryToken: registry?.token ?? "",
      });
      if ("error" in result) setError(result.error);
      else window.location.href = result.redirectUrl;
    });
  };

  return (
    <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,460px)] lg:items-start min-[1900px]:gap-10">
      <div className="grid content-start gap-5 min-[1900px]:grid-cols-2 min-[1900px]:gap-x-10">
        {!registry && (
          <fieldset className="min-[1900px]:col-span-2">
            <legend className="sr-only">Ne yapmak istiyorsun?</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  { key: "self", Icon: Wallet, title: "Kendi cüzdanıma yükle", text: bonusPercent > 0 ? `Her yüklemede Remaks'tan ${percentText(bonusPercent)} bonus RemiPara` : "Yüklediğin tutar RemiPara olarak cüzdanına geçer" },
                  { key: "gift", Icon: Gift, title: "Birine hediye et", text: "Kart e-postayla gider, alıcı kodu cüzdanına yükler" },
                ] as const
              ).map(({ key, Icon, title, text }) => (
                <label
                  key={key}
                  className={`relative flex min-h-[76px] cursor-pointer items-center gap-3 rounded-2xl border-2 p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${mode === key ? "border-ink bg-white" : "border-line bg-white/60 hover:border-ink/50"}`}
                >
                  <input type="radio" name="mode" value={key} checked={mode === key} onChange={() => setMode(key)} className="sr-only" />
                  <span className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${mode === key ? "bg-ink text-[#e0a93b]" : "bg-paper text-ink/70"}`}><Icon aria-hidden className="size-5" /></span>
                  <span className="min-w-0">
                    <span className="block font-semibold">{title}</span>
                    <span className="block text-[13px] text-muted">{text}</span>
                  </span>
                  {key === "self" && bonusPercent > 0 && (
                    <span className="price absolute -top-2.5 right-3 rounded-full bg-[#facc15] px-2.5 py-0.5 text-[12px] font-bold text-[#14532d]">+{percentText(bonusPercent)}</span>
                  )}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <fieldset>
          <legend className="text-lg font-semibold">Tutar</legend>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {presets.map((preset) => (
              <button
                key={preset}
                type="button"
                aria-pressed={!custom && amount === preset}
                onClick={() => {
                  setAmount(preset);
                  setCustom("");
                }}
                className={`price flex min-h-14 flex-col items-center justify-center rounded-2xl border-2 leading-tight transition-colors ${!custom && amount === preset ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-ink"}`}
              >
                <span className="text-lg font-semibold">{formatTry(preset)}</span>
                {bonusPercent > 0 && <span className={`text-[12px] font-medium ${!custom && amount === preset ? "text-[#facc15]" : "text-stock"}`}>+{formatTry(bonusOf(preset, bonusPercent))} bonus</span>}
              </button>
            ))}
          </div>
          <label className="mt-2 block text-sm font-medium">
            Ya da istediğin tutar
            <span className="relative mt-1 block max-w-xs">
              <input inputMode="numeric" value={custom} onChange={(event) => setCustom(event.target.value.replace(/\D/g, "").slice(0, 5))} placeholder={`${min / 100} - ${max / 100}`} className="field pr-10" />
              <span aria-hidden className="absolute top-1/2 right-3 -translate-y-1/2 text-[13px] text-muted">TL</span>
            </span>
          </label>
        </fieldset>

        {self ? (
          <div className="self-start rounded-2xl bg-[#14532d] p-4 text-white">
            <p className="flex items-center gap-2 text-[15px] font-semibold"><Sparkles aria-hidden className="size-4 text-[#facc15]" /> Cüzdanına geçecek</p>
            <dl className="price mt-2 space-y-1 text-[15px]">
              <div className="flex justify-between gap-3"><dt className="text-white/75">Yüklediğin</dt><dd>{amountKurus ? formatTry(amountKurus) : "—"}</dd></div>
              {bonusPercent > 0 && <div className="flex justify-between gap-3"><dt className="text-white/75">Remaks bonusu ({percentText(bonusPercent)})</dt><dd className="font-semibold text-[#facc15]">+{formatTry(bonus)}</dd></div>}
              <div className="flex justify-between gap-3 border-t border-white/15 pt-1.5 text-lg font-semibold"><dt>Toplam</dt><dd>{amountKurus ? formatTry(amountKurus + bonus) : "—"} RemiPara</dd></div>
            </dl>
            <p className="mt-2 text-[13px] text-white/70">Ödeme alınınca hemen yüklenir; süresi dolmaz. Alışverişte sepette &quot;Cüzdanımı kullan&quot; de.</p>
          </div>
        ) : (
          <fieldset className="space-y-3">
            <legend className="text-lg font-semibold">{registry ? "Kime" : "Kime gönderelim?"}</legend>
            {registry ? (
              <p className="rounded-2xl bg-green-50 p-3 text-[15px] text-stock">
                Tutar <strong>{registry.title}</strong> listesinin sahibinin cüzdanına doğrudan yüklenir{bonusPercent > 0 ? `, üstüne Remaks'tan ${percentText(bonusPercent)} bonus eklenir` : ""}. E-posta adresine gerek yok.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium">
                  Alıcının adı
                  <input value={recipientName} onChange={(event) => setRecipientName(event.target.value)} maxLength={80} required className="field mt-1" />
                </label>
                <label className="text-sm font-medium">
                  Alıcının e-postası
                  <input type="email" value={recipientEmail} onChange={(event) => setRecipientEmail(event.target.value)} maxLength={200} required className="field mt-1" />
                </label>
              </div>
            )}
            <label className="block text-sm font-medium">
              Mesajın <span className="font-normal text-muted">(isteğe bağlı)</span>
              <textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={240} rows={3} placeholder="Yeni evin hayırlı olsun!" className="field mt-1" />
              <span className="price mt-0.5 block text-right text-[12px] text-muted">{message.length}/240</span>
            </label>
            {bonusPercent > 0 && amountKurus ? (
              <p className="price text-[13px] text-stock">Alıcı kodu yükleyince Remaks&apos;tan +{formatTry(bonus)} bonus da kazanır.</p>
            ) : null}
          </fieldset>
        )}

        <fieldset className="space-y-3 min-[1900px]:col-span-2">
          <legend className="text-lg font-semibold">{self ? "Fatura bilgileri" : "Senin bilgilerin"}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm font-medium">
              {self ? "Ad soyad" : "Kartta görünecek adın"}
              <input value={buyerName} onChange={(event) => setBuyerName(event.target.value)} maxLength={80} required className="field mt-1" />
            </label>
            <label className="text-sm font-medium">
              Telefon
              <input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required className="field mt-1" />
            </label>
            <label className="text-sm font-medium">
              Şehir
              <input value={city} onChange={(event) => setCity(event.target.value)} maxLength={40} required className="field mt-1" />
            </label>
          </div>
          <p className="text-[13px] text-muted">Telefon ve şehir yalnızca ödeme kuruluşunun istediği fatura bilgisi için.</p>
        </fieldset>
      </div>

      <aside className="space-y-3 lg:sticky lg:top-28">
        <GiftCardVisual amountKurus={amountKurus} to={self ? "Kendi cüzdanım" : recipientName} from={buyerName} message={self ? "" : message} bonusPercent={bonusPercent} />
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-danger">{error}</p>}
        <button type="submit" disabled={pending} className="btn btn-primary min-h-14 w-full text-base">
          <CreditCard aria-hidden className="size-5" />
          {pending ? "Ödeme sayfası açılıyor..." : self ? `${amountKurus ? formatTry(amountKurus) : ""} öde, ${amountKurus ? formatTry(amountKurus + bonus) : ""} yüklensin` : `${amountKurus ? formatTry(amountKurus) : ""} öde ve gönder`}
        </button>
        <p className="flex items-center justify-center gap-1.5 text-[13px] text-muted"><Lock aria-hidden className="size-3.5" /> Kart bilgin ödeme kuruluşunda girilir, bizde saklanmaz.</p>
      </aside>
    </form>
  );
}

/** Kod kullanma kutusu: Hesabım'da ve e-postadaki bağlantıda. */
export function RedeemGiftCard({ initialCode = "" }: { initialCode?: string }) {
  const { state, onSubmit, pending } = useFormAction<RedeemState>(redeemGiftCardAction, { error: null });
  return (
    <form onSubmit={onSubmit} className="rounded-[20px] border border-line bg-white p-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Gift aria-hidden className="size-5 text-accent" /> Hediye kartı kodun mu var?</h2>
      <p className="mt-0.5 text-[14px] text-muted">Kodu yaz, tutar cüzdanına yüklensin; üstüne Remaks&apos;tan bonus eklenir. Sepette kullanırsın.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Hediye kartı kodu</span>
          <input name="kod" defaultValue={initialCode} placeholder="HK-XXXX-XXXX" autoComplete="off" maxLength={14} className="field price uppercase" />
        </label>
        <button type="submit" disabled={pending} className="btn btn-primary min-h-12 px-6">{pending ? "Yükleniyor..." : "Cüzdana yükle"}</button>
      </div>
      {state.error && <p role="alert" className="mt-2 text-sm font-medium text-danger">{state.error}</p>}
      {state.amountKurus && (
        <p role="status" className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-green-50 p-2.5 text-sm font-medium text-stock">
          <CheckCircle2 aria-hidden className="size-4" /> {formatTry(state.amountKurus)} cüzdanına yüklendi{state.bonusKurus ? `, +${formatTry(state.bonusKurus)} bonus` : ""}.
          <Link href="/sepet" className="ml-auto underline">Sepete git</Link>
        </p>
      )}
    </form>
  );
}
