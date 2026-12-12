"use client";

import { Copy } from "lucide-react";
import { useState, useTransition } from "react";
import { attachCouponAction, detachCouponAction, payoutAction, rotatePortalAction, saveInfluencerAction } from "@/app/admin/influencer-actions";

export function InfluencerForm({ value }: { value?: { id: number; name: string; contact: string; percent: string; isActive: boolean } }) {
  const [form, setForm] = useState(value ?? { id: null as number | null, name: "", contact: "", percent: "", isActive: true });
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3 rounded-[20px] border border-line bg-white p-5"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const error = await saveInfluencerAction(form);
          setMessage(error ? { ok: false, text: error } : { ok: true, text: "Kaydedildi." });
        });
      }}
    >
      <h2 className="text-lg font-medium">{value ? "Bilgiler" : "Yeni influencer"}</h2>
      <label className="block text-[13px] font-medium">
        Ad veya hesap adı
        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="field mt-1 font-normal" />
      </label>
      <label className="block text-[13px] font-medium">
        İletişim
        <input value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} className="field mt-1 font-normal" />
      </label>
      <label className="block text-[13px] font-medium">
        Komisyon (%)
        <input required inputMode="decimal" placeholder="7,5" value={form.percent} onChange={(e) => setForm({ ...form, percent: e.target.value })} className="field price mt-1 font-normal" />
        <span className="mt-1 block font-normal text-muted">Değişiklik yalnızca yeni siparişleri etkiler.</span>
      </label>
      {value && (
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} className="size-4 accent-brand" />
          Açık: yeni siparişlerden komisyon yazılır
        </label>
      )}
      <button type="submit" disabled={pending} className="btn btn-primary w-full">{value ? "Kaydet" : "Influencer aç"}</button>
      {message && <p role={message.ok ? "status" : "alert"} className={`text-sm font-medium ${message.ok ? "text-stock" : "text-danger"}`}>{message.text}</p>}
    </form>
  );
}

export function PortalLink({ influencerId, url }: { influencerId: number; url: string }) {
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div className="mt-2 text-[13px]">
      <div className="flex items-center gap-2">
        <input readOnly aria-label="Satış ekranı bağlantısı" value={url} className="field !min-h-9 !py-1 text-[13px]" onFocus={(e) => e.target.select()} />
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(url);
            setCopied(true);
          }}
          className="btn btn-ghost !min-h-9 shrink-0 !py-1 !text-[13px]"
        >
          <Copy aria-hidden className="size-3.5" /> {copied ? "Kopyalandı" : "Kopyala"}
        </button>
      </div>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (window.confirm("Eski bağlantı çalışmaz olur. Yenilensin mi?")) {
            setCopied(false);
            start(() => rotatePortalAction(influencerId));
          }
        }}
        className="mt-1 min-h-9 underline"
      >
        Bağlantıyı yenile
      </button>
    </div>
  );
}

export function AttachCouponForm({ influencerId, campaigns }: { influencerId: number; campaigns: { id: number; name: string }[] }) {
  const [code, setCode] = useState("");
  const [promotionId, setPromotionId] = useState(campaigns[0]?.id ?? 0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="grid items-end gap-2 text-[13px] sm:grid-cols-[1fr_1fr_auto]"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const failure = await attachCouponAction(influencerId, promotionId || null, code);
          setError(failure);
          if (!failure) setCode("");
        });
      }}
    >
      <label className="block font-medium">
        Kupon kodu
        <input required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="AYSE10" autoComplete="off" className="field mt-1 font-normal" />
      </label>
      <label className="block font-medium">
        Kampanya (kod yeniyse)
        <select value={promotionId} onChange={(e) => setPromotionId(Number(e.target.value))} className="field mt-1 font-normal">
          {campaigns.length === 0 && <option value={0}>Kuponlu kampanya yok</option>}
          {campaigns.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}
        </select>
      </label>
      <button type="submit" disabled={pending} className="btn btn-primary">Bağla</button>
      {error && <p role="alert" className="font-medium text-danger sm:col-span-3">{error}</p>}
    </form>
  );
}

export function DetachCouponButton({ influencerId, couponId }: { influencerId: number; couponId: number }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} onClick={() => start(() => detachCouponAction(influencerId, couponId))} className="text-[13px] text-danger underline">
      Bağı kaldır
    </button>
  );
}

export function PayoutForm({ influencerId }: { influencerId: number }) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="grid items-end gap-2 text-[13px] sm:grid-cols-[140px_1fr_auto]"
      onSubmit={(event) => {
        event.preventDefault();
        if (!window.confirm(`${amount} TL ödeme kaydedilsin mi? Bu işlem parayı göndermez, yalnızca kaydeder.`)) return;
        start(async () => {
          const error = await payoutAction(influencerId, amount, note);
          setMessage(error ? { ok: false, text: error } : { ok: true, text: "Ödeme kaydedildi." });
          if (!error) {
            setAmount("");
            setNote("");
          }
        });
      }}
    >
      <label className="block font-medium">
        Tutar (TL)
        <input required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="field price mt-1 font-normal" />
      </label>
      <label className="block font-medium">
        Not
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Havale, dekont no" className="field mt-1 font-normal" />
      </label>
      <button type="submit" disabled={pending} className="btn btn-primary">Ödemeyi kaydet</button>
      {message && <p role={message.ok ? "status" : "alert"} className={`font-medium sm:col-span-3 ${message.ok ? "text-stock" : "text-danger"}`}>{message.text}</p>}
    </form>
  );
}
