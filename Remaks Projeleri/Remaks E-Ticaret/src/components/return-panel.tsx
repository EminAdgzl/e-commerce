"use client";

import { Undo2 } from "lucide-react";
import { useState, useTransition } from "react";
import { cancelReturnAction, createReturnAction } from "@/app/(store)/return-actions";
import { formatTry } from "@/lib/money";

export type ReturnableItem = {
  id: number;
  name: string;
  detail: string;
  returnable: number;
  unitPaidKurus: number;
};

export type ReturnSummary = {
  id: number;
  number: string;
  statusLabel: string;
  status: string;
  reasonLabel: string;
  items: string[];
  adminNote: string;
  amountKurus: number;
};

const REASONS = [
  { value: "change_mind", label: "Vazgeçtim (cayma hakkı)" },
  { value: "damaged", label: "Ürün hasarlı geldi" },
  { value: "defective", label: "Ürün kusurlu" },
  { value: "wrong_item", label: "Yanlış ürün geldi" },
  { value: "other", label: "Diğer" },
];

export function ReturnPanel({
  orderNumber,
  token,
  items,
  requests,
  canCreate,
}: {
  orderNumber: string;
  token: string | null;
  items: ReturnableItem[];
  requests: ReturnSummary[];
  canCreate: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [reason, setReason] = useState("change_mind");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();

  const selectable = items.filter((item) => item.returnable > 0);
  const estimate = selectable.reduce((sum, item) => sum + item.unitPaidKurus * (quantities[item.id] ?? 0), 0);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    start(async () => {
      const failure = await createReturnAction({
        orderNumber,
        token,
        reason,
        note,
        items: Object.entries(quantities).map(([id, quantity]) => ({ orderItemId: Number(id), quantity })),
      });
      if (failure) {
        setError(failure);
        return;
      }
      setSent(true);
      setOpen(false);
      setQuantities({});
      setNote("");
    });
  };

  if (requests.length === 0 && !canCreate) return null;

  return (
    <section aria-labelledby="iade" className="mt-6 rounded-[20px] border border-line bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="iade" className="text-xl font-medium">İade</h2>
        {canCreate && selectable.length > 0 && !open && (
          <button type="button" onClick={() => setOpen(true)} className="btn btn-ghost">
            <Undo2 aria-hidden className="size-4" /> İade talebi oluştur
          </button>
        )}
      </div>

      {sent && <p role="status" className="mt-3 rounded-xl bg-green-50 p-3 text-sm font-medium text-stock">İade talebini aldık. İnceleyip e-postayla haber vereceğiz.</p>}

      {requests.length > 0 && (
        <ul className="mt-3 space-y-2">
          {requests.map((request) => (
            <li key={request.id} className="rounded-xl bg-paper p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="price font-medium">{request.number}</span>
                <span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium">{request.statusLabel}</span>
              </div>
              <p className="mt-1">{request.items.join(", ")}</p>
              <p className="text-muted">{request.reasonLabel}, {formatTry(request.amountKurus)}</p>
              {request.adminNote && <p className="mt-1 rounded-lg bg-white p-2">{request.adminNote}</p>}
              {request.status === "requested" && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => start(async () => setError(await cancelReturnAction(orderNumber, token, request.id)))}
                  className="mt-1 min-h-9 text-danger underline"
                >
                  Talebi geri çek
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {open && (
        <form onSubmit={submit} className="mt-3 space-y-3">
          <fieldset>
            <legend className="text-sm font-medium">Hangi ürünler?</legend>
            <ul className="mt-1 divide-y divide-line">
              {selectable.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span>
                    <span className="block font-medium">{item.name}</span>
                    <span className="text-muted">{item.detail}</span>
                  </span>
                  <label className="flex shrink-0 items-center gap-2">
                    <span className="sr-only">{item.name} iade adedi</span>
                    <select
                      value={quantities[item.id] ?? 0}
                      onChange={(e) => setQuantities((current) => ({ ...current, [item.id]: Number(e.target.value) }))}
                      className="field w-20"
                    >
                      {Array.from({ length: item.returnable + 1 }, (_, n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <label className="block text-sm font-medium">
            İade nedeni
            <select value={reason} onChange={(e) => setReason(e.target.value)} className="field mt-1 font-normal">
              {REASONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">
            Açıklama {reason === "other" ? "" : "(isteğe bağlı)"}
            <textarea rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} className="field mt-1 font-normal" />
          </label>
          {estimate > 0 && <p className="price text-sm">Tahmini iade tutarı: <span className="font-medium">{formatTry(estimate)}</span></p>}
          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-danger">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={pending || estimate === 0} className="btn btn-primary disabled:opacity-50">{pending ? "Gönderiliyor" : "Talebi gönder"}</button>
            <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost">Vazgeç</button>
          </div>
        </form>
      )}
      {!open && error && <p role="alert" className="mt-2 text-sm font-medium text-danger">{error}</p>}
    </section>
  );
}
