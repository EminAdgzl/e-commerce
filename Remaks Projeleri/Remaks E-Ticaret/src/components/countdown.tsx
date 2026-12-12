"use client";

import { useEffect, useState } from "react";

const pad = (value: number) => String(value).padStart(2, "0");

/** Gerçek kampanya bitişine geri sayım. Süre dolunca sıfırlanıp başa dönmez, kendini gizler. */
export function Countdown({ endsAt }: { endsAt: string }) {
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    const end = new Date(endsAt).getTime();
    const tick = () => setLeft(end - Date.now());
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [endsAt]);

  if (left === null || left <= 0) return null;
  const seconds = Math.floor(left / 1000);
  const days = Math.floor(seconds / 86_400);
  const parts = [
    ...(days > 0 ? [{ value: days, label: "gün" }] : []),
    { value: Math.floor((seconds % 86_400) / 3600), label: "saat" },
    { value: Math.floor((seconds % 3600) / 60), label: "dk" },
    ...(days > 0 ? [] : [{ value: seconds % 60, label: "sn" }]),
  ];

  return (
    <span role="timer" aria-label="Kampanyanın bitmesine kalan süre" className="price flex gap-1.5">
      {parts.map((part) => (
        <span key={part.label} className="min-w-12 rounded-xl bg-white/15 px-2 py-1 text-center">
          <span className="block font-display text-xl font-semibold leading-tight">{pad(part.value)}</span>
          <span className="block text-[11px] opacity-85">{part.label}</span>
        </span>
      ))}
    </span>
  );
}
