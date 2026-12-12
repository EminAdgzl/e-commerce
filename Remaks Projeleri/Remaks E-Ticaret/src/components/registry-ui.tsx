"use client";

import { Check, Copy, Minus, Plus, Share2, ShoppingBag, Trash2, Undo2 } from "lucide-react";
import { useState, useTransition } from "react";
import { saveRegistryAction, updateRegistryItemAction, type RegistrySettingsState } from "@/app/(store)/registry-actions";
import { useCart } from "./cart-context";
import { rememberRegistryItem } from "./registry-client";
import { useFormAction } from "./use-form-action";

export function RegistrySettingsForm({
  initial,
  kinds,
}: {
  initial: { title: string; kind: string; eventDate: string; message: string; isPublic: boolean };
  kinds: Record<string, string>;
}) {
  const { state, onSubmit, pending } = useFormAction<RegistrySettingsState>(saveRegistryAction, { error: null });
  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm font-medium sm:col-span-2">
        Listenin adı
        <input name="title" defaultValue={initial.title} maxLength={80} required className="field mt-1" placeholder="Ayşe ile Can'ın yeni evi" />
      </label>
      <label className="text-sm font-medium">
        Ne için?
        <select name="kind" defaultValue={initial.kind} className="field mt-1">
          {Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="text-sm font-medium">
        Tarih <span className="font-normal text-muted">(taşınma, düğün)</span>
        <input type="date" name="eventDate" defaultValue={initial.eventDate} className="field mt-1" />
      </label>
      <label className="text-sm font-medium sm:col-span-2">
        Yakınlarına mesajın
        <textarea name="message" defaultValue={initial.message} maxLength={400} rows={3} className="field mt-1" placeholder="Yeni evimizi birlikte kuralım! Aldığın ürün listede işaretlenir, aynısı iki kez gelmez." />
      </label>
      <label className="flex items-center gap-2 text-sm font-medium sm:col-span-2">
        <input type="checkbox" name="isPublic" defaultChecked={initial.isPublic} className="size-5 accent-brand" />
        Bağlantıya sahip olan herkes listeyi görebilsin
      </label>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button type="submit" disabled={pending} className="btn btn-primary min-h-11 px-6">{pending ? "Kaydediliyor..." : "Kaydet"}</button>
        {state.error && <p role="alert" className="text-sm font-medium text-danger">{state.error}</p>}
        {state.done && !state.error && <p role="status" className="flex items-center gap-1 text-sm font-medium text-stock"><Check aria-hidden className="size-4" /> Kaydedildi</p>}
      </div>
    </form>
  );
}

export function ShareRegistry({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState(false);
  const text = `${title} için ev listemi hazırladım. Aldığın ürün listede işaretlenir, aynısı iki kez gelmez: ${url}`;
  return (
    <div className="flex flex-wrap gap-2">
      <p className="price w-full truncate rounded-xl bg-paper px-3 py-2.5 text-[14px]">{url}</p>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(url).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          });
        }}
        className="btn btn-ghost min-h-11 flex-1"
      >
        {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />} {copied ? "Kopyalandı" : "Kopyala"}
      </button>
      <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="btn min-h-11 flex-1 bg-[#128c7e] text-white hover:bg-[#0f766e]">
        <Share2 aria-hidden className="size-4" /> WhatsApp
      </a>
    </div>
  );
}

/** Sahibin satırdaki düğmeleri: adet, "aldım" işareti, sil. */
export function RegistryItemControls({ id, wantedQty, done }: { id: number; wantedQty: number; done: boolean }) {
  const [pending, startTransition] = useTransition();
  const run = (change: Parameters<typeof updateRegistryItemAction>[1]) => startTransition(() => updateRegistryItemAction(id, change));
  return (
    <div className={`flex flex-wrap items-center gap-2 ${pending ? "opacity-60" : ""}`}>
      <span className="flex items-center rounded-full border border-line bg-white">
        <button type="button" aria-label="Adedi azalt" disabled={pending || wantedQty <= 1} onClick={() => run({ wantedQty: wantedQty - 1 })} className="flex size-9 items-center justify-center rounded-full hover:bg-paper disabled:opacity-40"><Minus aria-hidden className="size-4" /></button>
        <span className="price w-7 text-center text-sm font-semibold">{wantedQty}</span>
        <button type="button" aria-label="Adedi artır" disabled={pending || wantedQty >= 99} onClick={() => run({ wantedQty: wantedQty + 1 })} className="flex size-9 items-center justify-center rounded-full hover:bg-paper disabled:opacity-40"><Plus aria-hidden className="size-4" /></button>
      </span>
      <button type="button" disabled={pending} onClick={() => run({ received: !done })} className="btn btn-ghost min-h-9 !px-3 text-[13px]">
        {done ? <Undo2 aria-hidden className="size-4" /> : <Check aria-hidden className="size-4" />} {done ? "Geri al" : "Bunu aldım"}
      </button>
      <button type="button" aria-label="Listeden çıkar" disabled={pending} onClick={() => run({ remove: true })} className="flex size-9 items-center justify-center rounded-full text-danger hover:bg-red-50"><Trash2 aria-hidden className="size-4" /></button>
    </div>
  );
}

/** Ziyaretçinin "Hediye olarak al" düğmesi: sepete ekler, siparişi listeye bağlamak için listeyi hatırlar. */
export function RegistryAddToCart({ token, title, variantId, remaining }: { token: string; title: string; variantId: number; remaining: number }) {
  const { add } = useCart();
  const [added, setAdded] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        rememberRegistryItem(token, title, variantId);
        add(variantId, Math.max(remaining, 1));
        setAdded(true);
      }}
      className={`btn min-h-11 w-full text-[14px] text-white ${added ? "bg-stock" : "bg-accent hover:bg-[#86500a]"}`}
    >
      {added ? <Check aria-hidden className="size-4" /> : <ShoppingBag aria-hidden className="size-4" />}
      {added ? "Sepete eklendi" : "Hediye olarak al"}
    </button>
  );
}
