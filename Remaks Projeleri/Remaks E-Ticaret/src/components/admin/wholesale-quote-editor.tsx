"use client";

import { Percent, Plus, Send, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { sendWholesaleQuoteAction } from "@/app/admin/wholesale-actions";
import type { WholesaleQuote } from "@/db/schema";
import { formatTry, kurusToInput, parseTlToKurus } from "@/lib/money";
import { cleanQuantity } from "@/lib/quantity";
import { discountOf, quoteTotals } from "@/lib/wholesale";

type Line = { key: number; productId: number | null; name: string; color: string; quantity: string; unitPrice: string; listPriceKurus: number | null };

const addDays = (days: number) => {
  const date = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(date);
};

/**
 * Teklif hazırlama: her satıra toptan birim fiyat yazılır (KDV dahil). Site fiyatı yanında görünür;
 * "Hepsine % indirim" boş ya da dolu tüm satırları site fiyatından o oranda indirimle doldurur.
 */
export function WholesaleQuoteEditor({ id, initial, sentBefore }: { id: number; initial: WholesaleQuote; sentBefore: boolean }) {
  const [lines, setLines] = useState<Line[]>(
    initial.lines.map((line, index) => ({
      key: index + 1,
      productId: line.productId,
      name: line.name,
      color: line.color,
      quantity: String(line.quantity),
      unitPrice: line.unitPriceKurus ? kurusToInput(line.unitPriceKurus) : "",
      listPriceKurus: line.listPriceKurus,
    })),
  );
  const [percent, setPercent] = useState("15");
  const [shipping, setShipping] = useState(initial.shippingKurus ? kurusToInput(initial.shippingKurus) : "0");
  const [validUntil, setValidUntil] = useState(initial.validUntil || addDays(7));
  const [deliveryDays, setDeliveryDays] = useState(String(initial.deliveryDays));
  const [paymentTerms, setPaymentTerms] = useState(initial.paymentTerms);
  const [message, setMessage] = useState(initial.message);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const update = (key: number, patch: Partial<Line>) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  const quote: WholesaleQuote = {
    lines: lines.map((line) => ({
      productId: line.productId,
      name: line.name.trim(),
      color: line.color.trim(),
      quantity: cleanQuantity(line.quantity),
      unitPriceKurus: parseTlToKurus(line.unitPrice) ?? 0,
      listPriceKurus: line.listPriceKurus,
    })),
    shippingKurus: parseTlToKurus(shipping) ?? 0,
    validUntil,
    deliveryDays: Math.min(Math.max(Number.parseInt(deliveryDays, 10) || 0, 0), 365),
    paymentTerms: paymentTerms.trim(),
    message: message.trim(),
  };
  const totals = quoteTotals(quote);

  const applyPercent = () => {
    const p = Number(percent.replace(",", "."));
    if (!Number.isFinite(p) || p < 0 || p >= 100) return;
    setLines((current) =>
      current.map((line) => (line.listPriceKurus ? { ...line, unitPrice: kurusToInput(Math.round((line.listPriceKurus * (100 - p)) / 100)) } : line)),
    );
  };

  const send = () => {
    if (quote.lines.some((line) => line.unitPriceKurus <= 0)) {
      setResult({ ok: false, text: "Her satıra birim fiyat yaz." });
      return;
    }
    if (!window.confirm(`${formatTry(totals.totalKurus)} tutarındaki teklif müşteriye e-postayla gönderilsin mi?`)) return;
    start(async () => {
      const error = await sendWholesaleQuoteAction(id, quote);
      setResult(error ? { ok: false, text: error } : { ok: true, text: "Teklif gönderildi. Müşteri e-postadaki bağlantıdan görüp onaylayabilir." });
    });
  };

  const input = "field font-normal";
  return (
    <section aria-labelledby="teklif-baslik" className="space-y-4 rounded-[20px] border border-line bg-white p-4 md:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="teklif-baslik" className="text-lg font-semibold">{sentBefore ? "Teklifi düzelt ve yeniden gönder" : "Teklif hazırla"}</h2>
          <p className="text-[13px] text-muted">Fiyatlar KDV dahil, adet başına yazılır.</p>
        </div>
        <div className="flex items-center gap-1.5 rounded-2xl bg-paper p-1.5">
          <label className="flex items-center gap-1 text-[13px] font-medium">
            <span className="pl-1.5">Hepsine</span>
            <input inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} aria-label="İndirim yüzdesi" className="field price !min-h-9 w-16 text-center" />
            <Percent aria-hidden className="size-3.5 text-muted" />
          </label>
          <button type="button" onClick={applyPercent} className="btn btn-ghost !min-h-9 !px-3 text-sm">indirim uygula</button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="price w-full min-w-[720px] text-sm">
          <thead className="text-left text-[12px] text-muted">
            <tr>
              <th className="pb-2 font-medium">Ürün</th>
              <th className="w-24 pb-2 font-medium">Adet</th>
              <th className="w-28 pb-2 text-right font-medium">Site fiyatı</th>
              <th className="w-36 pb-2 font-medium">Toptan birim (₺)</th>
              <th className="w-32 pb-2 text-right font-medium">Tutar</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {lines.map((line, index) => {
              const unit = parseTlToKurus(line.unitPrice) ?? 0;
              const off = discountOf(line.listPriceKurus, unit);
              return (
                <tr key={line.key}>
                  <td className="py-2 pr-2">
                    <input value={line.name} onChange={(e) => update(line.key, { name: e.target.value })} aria-label={`${index + 1}. ürün adı`} className={`${input} !min-h-10`} />
                    <input value={line.color} onChange={(e) => update(line.key, { color: e.target.value })} placeholder="Renk / not" aria-label={`${index + 1}. ürün rengi`} className="mt-1 w-full bg-transparent px-1 text-[12px] text-muted outline-none" />
                  </td>
                  <td className="py-2 pr-2 align-top">
                    <input inputMode="numeric" value={line.quantity} onChange={(e) => update(line.key, { quantity: e.target.value.replace(/\D/g, "").slice(0, 4) })} aria-label={`${index + 1}. ürün adedi`} className={`${input} !min-h-10 text-center`} />
                  </td>
                  <td className="py-2 pr-2 pt-4 text-right align-top text-muted">{line.listPriceKurus ? formatTry(line.listPriceKurus) : "–"}</td>
                  <td className="py-2 pr-2 align-top">
                    <input inputMode="decimal" value={line.unitPrice} onChange={(e) => update(line.key, { unitPrice: e.target.value })} placeholder="0" aria-label={`${index + 1}. ürün toptan birim fiyatı`} className={`${input} !min-h-10 text-right ${line.unitPrice && !parseTlToKurus(line.unitPrice) ? "!border-danger" : ""}`} />
                    {off !== null && <span className="mt-0.5 block text-right text-[12px] font-semibold text-stock">-%{off.toLocaleString("tr-TR")}</span>}
                  </td>
                  <td className="py-2 pr-2 pt-4 text-right align-top font-semibold">{formatTry(unit * cleanQuantity(line.quantity))}</td>
                  <td className="py-2 align-top">
                    <button type="button" disabled={lines.length === 1} onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))} aria-label={`${index + 1}. satırı sil`} className="flex size-10 items-center justify-center rounded-full text-muted hover:bg-red-50 hover:text-danger disabled:opacity-30">
                      <Trash2 aria-hidden className="size-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button
        type="button"
        onClick={() => setLines((current) => [...current, { key: (current.at(-1)?.key ?? 0) + 1, productId: null, name: "", color: "", quantity: "1", unitPrice: "", listPriceKurus: null }])}
        className="flex min-h-10 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-accent hover:bg-accent-tint"
      >
        <Plus aria-hidden className="size-4" /> Satır ekle
      </button>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="block text-[13px] font-medium">Kargo (₺, 0 = bedava)<input inputMode="decimal" value={shipping} onChange={(e) => setShipping(e.target.value)} className={`${input} price mt-1`} /></label>
        <label className="block text-[13px] font-medium">Teslim süresi (iş günü, 0 = stoktan)<input inputMode="numeric" value={deliveryDays} onChange={(e) => setDeliveryDays(e.target.value.replace(/\D/g, "").slice(0, 3))} className={`${input} price mt-1`} /></label>
        <label className="block text-[13px] font-medium">Geçerlilik tarihi<input type="date" value={validUntil} min={addDays(0)} onChange={(e) => setValidUntil(e.target.value)} className={`${input} mt-1`} /></label>
        <label className="block text-[13px] font-medium">Ödeme şekli<input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="Örn. %50 peşin, kalan sevkiyatta" className={`${input} mt-1`} /></label>
        <label className="block text-[13px] font-medium sm:col-span-2 xl:col-span-4">
          Müşteriye not (teklif sayfasında görünür)
          <textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} className={`${input} mt-1 min-h-20`} />
        </label>
      </div>

      <div className="price flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl bg-paper p-3">
        <span className="text-sm">Ürünler <b>{formatTry(totals.productsKurus)}</b></span>
        <span className="text-sm">Kargo <b>{quote.shippingKurus ? formatTry(quote.shippingKurus) : "Bedava"}</b></span>
        {totals.savingKurus > 0 && <span className="text-sm text-stock">Müşterinin kazancı <b>{formatTry(totals.savingKurus)}</b></span>}
        <span className="ml-auto font-display text-2xl font-semibold">{formatTry(totals.totalKurus)}</span>
      </div>

      {result && <p role={result.ok ? "status" : "alert"} className={`rounded-xl p-3 text-sm font-medium ${result.ok ? "bg-green-50 text-stock" : "bg-red-50 text-danger"}`}>{result.text}</p>}
      <button type="button" disabled={pending} onClick={send} className="btn btn-primary min-h-12 px-6">
        <Send aria-hidden className="size-4" /> {pending ? "Gönderiliyor" : sentBefore ? "Teklifi yeniden gönder" : "Teklifi gönder"}
      </button>
    </section>
  );
}
