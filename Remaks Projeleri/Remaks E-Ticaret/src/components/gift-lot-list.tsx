"use client";

import { Gift } from "lucide-react";
import { CountdownBoxes } from "./gift-popup";

type Lot = { id: number; remainingKurus: number; amountKurus: number; expiresAt: string; message: string; source: string };

const fmt = (kurus: number) => (kurus / 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 });

/** Aktif hediyeler: her biri kalan tutar ve bitişe kadar canlı geri sayımla. */
export function GiftLotList({ lots }: { lots: Lot[] }) {
  return (
    <ul className="mt-4 space-y-2">
      {lots.map((lot) => (
        <li key={lot.id} className="grid gap-3 rounded-2xl bg-black/20 p-3 text-white sm:grid-cols-[minmax(0,1fr)_260px] sm:items-center">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#facc15] text-[#14532d]"><Gift aria-hidden className="size-5" /></span>
            <div className="min-w-0">
              <p className="price font-display text-xl font-semibold">
                {fmt(lot.remainingKurus)} RemiPara
                {lot.remainingKurus < lot.amountKurus && <span className="ml-1.5 text-sm font-normal text-white/60">/ {fmt(lot.amountKurus)}</span>}
              </p>
              <p className="truncate text-[13px] text-white/70">{lot.source === "wheel" ? "Çarktan kazandın" : lot.message || "Remaks'tan hediye"}</p>
            </div>
          </div>
          <CountdownBoxes until={lot.expiresAt} />
        </li>
      ))}
    </ul>
  );
}
