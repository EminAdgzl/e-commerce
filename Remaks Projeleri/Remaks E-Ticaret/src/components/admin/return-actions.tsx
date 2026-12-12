"use client";

import { useState, useTransition } from "react";
import { refundOnlineAction, returnRowAction } from "@/app/admin/return-actions";
import { kurusToInput } from "@/lib/money";

const DEFAULT_INSTRUCTION = "Ürünü orijinal kolisiyle paketleyip kargoya ver. Pakete iade numaranı yaz.";

export function ReturnActions({ id, status, proposedKurus, canRefundOnline }: { id: number; status: string; proposedKurus: number; canRefundOnline: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState(status === "requested" ? DEFAULT_INSTRUCTION : "");
  const [rejecting, setRejecting] = useState(false);
  const [restock, setRestock] = useState(true);
  const [refund, setRefund] = useState(kurusToInput(proposedKurus));

  const run = (next: string, fields: { note?: string; restock?: boolean; refund?: string }) =>
    start(async () => setError(await returnRowAction(id, next, fields)));

  const small = "btn !min-h-9 w-full !py-1 !text-[13px]";
  return (
    <div className="space-y-2 text-[13px]">
      {status === "requested" && (
        <>
          {rejecting ? (
            <RejectForm pending={pending} onCancel={() => setRejecting(false)} onReject={(reason) => run("rejected", { note: reason })} />
          ) : (
            <>
              <label className="block font-medium">
                Müşteriye not
                <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} className="field mt-1 !min-h-0 font-normal" />
              </label>
              <button type="button" disabled={pending} onClick={() => run("approved", { note })} className={`${small} btn-primary`}>Onayla</button>
              <button type="button" onClick={() => setRejecting(true)} className={`${small} border border-danger bg-white text-danger hover:bg-red-50`}>Reddet</button>
            </>
          )}
        </>
      )}

      {status === "approved" && (
        <>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} className="mt-0.5 size-4 accent-brand" />
            Sağlam, stoğa ekle
          </label>
          <button type="button" disabled={pending} onClick={() => run("received", { restock })} className={`${small} btn-primary`}>Ürün teslim alındı</button>
          {rejecting ? (
            <RejectForm pending={pending} onCancel={() => setRejecting(false)} onReject={(reason) => run("rejected", { note: reason })} />
          ) : (
            <button type="button" onClick={() => setRejecting(true)} className={`${small} border border-danger bg-white text-danger hover:bg-red-50`}>Reddet</button>
          )}
        </>
      )}

      {status === "received" && (
        <>
          <label className="block font-medium">
            İade edilecek tutar (TL)
            <input inputMode="decimal" value={refund} onChange={(e) => setRefund(e.target.value)} className="field price mt-1 !min-h-9 !py-1 font-normal" />
          </label>
          {canRefundOnline && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (window.confirm(`${refund} TL müşterinin kartına iade edilsin mi? Bu işlem geri alınamaz.`)) {
                  start(async () => setError(await refundOnlineAction(id, refund)));
                }
              }}
              className={`${small} btn-primary`}
            >
              iyzico'dan iade et
            </button>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (window.confirm("Parayı elle iade ettin mi? Bu işlem yalnızca kaydı tutar, parayı göndermez.")) run("refunded", { refund });
            }}
            className={`${small} ${canRefundOnline ? "btn-ghost" : "btn-primary"}`}
          >
            Elle iade edildi olarak işaretle
          </button>
          {!canRefundOnline && <p className="text-muted">Havale veya test ödemesi: parayı elle iade et, sonra işaretle.</p>}
        </>
      )}

      {error && <p role="alert" className="font-medium text-danger">{error}</p>}
    </div>
  );
}

function RejectForm({ pending, onReject, onCancel }: { pending: boolean; onReject: (reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  return (
    <div className="space-y-1.5">
      <textarea aria-label="Ret nedeni" rows={2} placeholder="Ret nedeni, müşteri görür" value={reason} onChange={(e) => setReason(e.target.value)} className="field !min-h-0" />
      <div className="flex gap-2">
        <button type="button" disabled={pending || !reason.trim()} onClick={() => onReject(reason)} className="btn !min-h-9 flex-1 border border-danger bg-white !py-1 !text-[13px] text-danger disabled:opacity-40">Reddet</button>
        <button type="button" onClick={onCancel} className="btn btn-ghost !min-h-9 !py-1 !text-[13px]">Vazgeç</button>
      </div>
    </div>
  );
}
