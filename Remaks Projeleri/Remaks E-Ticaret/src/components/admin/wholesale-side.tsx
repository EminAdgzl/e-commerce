"use client";

import { useState, useTransition } from "react";
import { saveWholesaleNoteAction, setWholesaleStatusAction } from "@/app/admin/wholesale-actions";
import { WHOLESALE_STATUS, type WholesaleStatus } from "@/lib/wholesale";

const CHOICES: WholesaleStatus[] = ["new", "quoted", "accepted", "won", "lost"];

/** Talebin durumu ve personelin iç notu (müşteri görmez). */
export function WholesaleSide({ id, status, note }: { id: number; status: WholesaleStatus; note: string }) {
  const [current, setCurrent] = useState(status);
  const [text, setText] = useState(note);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="space-y-4 rounded-[20px] border border-line bg-white p-4">
      <div>
        <p className="text-[13px] font-semibold">Durum</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {CHOICES.map((choice) => (
            <button
              key={choice}
              type="button"
              disabled={pending}
              aria-pressed={choice === current}
              onClick={() =>
                start(async () => {
                  const error = await setWholesaleStatusAction(id, choice);
                  if (!error) setCurrent(choice);
                  setSaved(error ?? "Durum güncellendi.");
                })
              }
              className={`rounded-full px-3 py-1.5 text-[13px] font-semibold ${choice === current ? WHOLESALE_STATUS[choice].tone + " ring-2 ring-ink/70" : "border border-line hover:border-ink"}`}
            >
              {WHOLESALE_STATUS[choice].label}
            </button>
          ))}
        </div>
      </div>
      <label className="block text-[13px] font-semibold">
        İç not <span className="font-normal text-muted">(müşteri görmez)</span>
        <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Arama sonucu, pazarlık, sevkiyat planı" className="field mt-1 min-h-24 font-normal" />
      </label>
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => setSaved((await saveWholesaleNoteAction(id, text)) ?? "Not kaydedildi."))}
        className="btn btn-ghost min-h-10 w-full"
      >
        Notu kaydet
      </button>
      {saved && <p role="status" className="text-[13px] font-medium text-stock">{saved}</p>}
    </div>
  );
}
