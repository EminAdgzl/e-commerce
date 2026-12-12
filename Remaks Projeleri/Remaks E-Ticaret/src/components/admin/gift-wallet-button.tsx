"use client";

import { Gift, X } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { giftWalletAction } from "@/app/admin/wallet-actions";
import { PointsIcon } from "../points-icon";

const PRESETS = ["25", "50", "100", "250"];

/**
 * "Hediye RemiPara" penceresi: tutar ve not yazılır, müşterinin göreceği kart önizlenir.
 * Müşteriye e-posta gider, siteye ilk girişinde hediye penceresi açılır.
 */
export function GiftWalletButton({ target, id, name, count }: { target: "customer" | "group"; id: number; name: string; count?: number }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [amount, setAmount] = useState("50");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const number = Number(amount.replace(",", ".")) || 0;

  return (
    <>
      <button type="button" onClick={() => { setResult(null); dialog.current?.showModal(); }} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#fef9c3] px-3 text-[13px] font-semibold text-[#854d0e] hover:bg-[#fde68a]">
        <Gift aria-hidden className="size-4" /> Hediye ver
      </button>
      <dialog ref={dialog} aria-label="Hediye RemiPara" className="m-auto w-[min(460px,calc(100vw-24px))] rounded-[24px] p-0 backdrop:bg-black/40">
        <div className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-display text-xl font-semibold">Hediye RemiPara</p>
              <p className="text-sm text-muted">{target === "group" ? `${name} grubundaki ${count ?? 0} müşteriye` : name}</p>
            </div>
            <button type="button" aria-label="Kapat" onClick={() => dialog.current?.close()} className="flex size-9 items-center justify-center rounded-full hover:bg-paper"><X aria-hidden className="size-4" /></button>
          </div>

          <div>
            <p className="text-[13px] font-medium">Tutar (1 RemiPara = 1 TL)</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {PRESETS.map((value) => (
                <button key={value} type="button" onClick={() => setAmount(value)} className={`price min-h-10 rounded-full px-4 text-sm font-semibold ${amount === value ? "bg-ink text-white" : "border border-line hover:border-ink"}`}>{value}</button>
              ))}
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d,.]/g, "").slice(0, 8))} aria-label="Tutar" className="field price !min-h-10 w-24 text-center" />
            </div>
          </div>
          <label className="block text-[13px] font-medium">
            Müşteriye not <span className="font-normal text-muted">(isteğe bağlı)</span>
            <input value={message} maxLength={120} onChange={(e) => setMessage(e.target.value)} placeholder="Örn. Bizi tercih ettiğin için teşekkürler!" className="field mt-1 font-normal" />
          </label>

          {/* Müşterinin göreceği kartın önizlemesi */}
          <div className="flex items-center gap-3 rounded-2xl bg-[#14532d] p-4 text-white">
            <PointsIcon className="size-12 shrink-0" />
            <div className="min-w-0">
              <p className="price font-display text-2xl leading-none font-semibold">{number.toLocaleString("tr-TR")} RemiPara</p>
              <p className="mt-1 truncate text-[13px] text-white/75">{message || "Cüzdanına hediye yüklendi"}</p>
            </div>
          </div>

          {result && <p role={result.ok ? "status" : "alert"} className={`rounded-xl p-3 text-sm font-medium ${result.ok ? "bg-green-50 text-stock" : "bg-red-50 text-danger"}`}>{result.text}</p>}
          <button
            type="button"
            disabled={pending || number <= 0}
            onClick={() => {
              if (target === "group" && !window.confirm(`${name} grubundaki ${count ?? 0} müşteriye ${number} RemiPara yüklensin mi?`)) return;
              start(async () => {
                const response = await giftWalletAction({ target, id, amount, message });
                setResult(response.error ? { ok: false, text: response.error } : { ok: true, text: response.text ?? "Yüklendi." });
              });
            }}
            className="btn btn-primary min-h-12 w-full"
          >
            {pending ? "Yükleniyor" : `${number.toLocaleString("tr-TR")} RemiPara yükle`}
          </button>
          <p className="text-[12px] text-muted">Hediye 7 gün geçerli, sonra kalanı silinir. Müşteriye e-posta gider; siteye ilk girişinde hediye penceresi açılır.</p>
        </div>
      </dialog>
    </>
  );
}
