"use client";

import { useState } from "react";
import { formatTry } from "@/lib/money";

export type SalesPoint = { date: string; revenueKurus: number; orders: number };

const dayLabel = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" });
const fullLabel = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", weekday: "long", timeZone: "UTC" });

function niceMax(value: number) {
  if (value <= 0) return 100_00;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 5, 10].find((s) => s * magnitude >= value) ?? 10;
  return step * magnitude;
}

/** Tek seri: günlük ciro. Sıfırdan başlayan ince çubuklar, üzerine gelince ayrıntı. */
export function SalesChart({ points }: { points: SalesPoint[] }) {
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const max = niceMax(Math.max(...points.map((p) => p.revenueKurus), 0));
  const labelEvery = points.length <= 10 ? 1 : points.length <= 35 ? 5 : 15;
  const shown = active === null ? null : points[active];

  return (
    <div>
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className="price text-sm text-muted">
          {shown
            ? `${fullLabel.format(new Date(shown.date))}: ${formatTry(shown.revenueKurus)}, ${shown.orders} sipariş`
            : "Bir günün üzerine gelerek ayrıntısını gör"}
        </p>
        <button type="button" onClick={() => setAsTable((v) => !v)} className="text-sm underline">
          {asTable ? "Grafik olarak gör" : "Tablo olarak gör"}
        </button>
      </div>

      {asTable ? (
        <div className="mt-2 max-h-72 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white text-left text-muted">
              <tr>
                <th className="py-1.5 font-medium">Gün</th>
                <th className="py-1.5 text-right font-medium">Sipariş</th>
                <th className="py-1.5 text-right font-medium">Ciro</th>
              </tr>
            </thead>
            <tbody className="price divide-y divide-line">
              {[...points].reverse().map((point) => (
                <tr key={point.date}>
                  <td className="py-1.5">{dayLabel.format(new Date(point.date))}</td>
                  <td className="py-1.5 text-right">{point.orders}</td>
                  <td className="py-1.5 text-right">{formatTry(point.revenueKurus)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
          <div className="price relative h-56 w-16 text-right text-xs text-muted">
            {[1, 0.5, 0].map((ratio) => (
              <span key={ratio} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - ratio) * 100}%` }}>
                {formatTry(Math.round((max * ratio) / 100) * 100)}
              </span>
            ))}
          </div>
          <div className="relative h-56 border-b border-line">
            {[0, 0.5].map((ratio) => (
              <span key={ratio} aria-hidden className="absolute inset-x-0 border-t border-dashed border-line" style={{ top: `${ratio * 100}%` }} />
            ))}
            <div className="absolute inset-0 flex items-stretch gap-[2px]" onMouseLeave={() => setActive(null)}>
              {points.map((point, index) => {
                const height = (point.revenueKurus / max) * 100;
                return (
                  <button
                    key={point.date}
                    type="button"
                    aria-label={`${dayLabel.format(new Date(point.date))}: ${formatTry(point.revenueKurus)}, ${point.orders} sipariş`}
                    onMouseEnter={() => setActive(index)}
                    onFocus={() => setActive(index)}
                    onBlur={() => setActive(null)}
                    className={`flex min-w-0 flex-1 cursor-default items-end justify-center rounded-t-[4px] ${active === index ? "bg-brand-tint" : ""}`}
                  >
                    <span
                      className={`block w-full max-w-7 rounded-t-[4px] ${active === index ? "bg-brand" : "bg-accent"}`}
                      style={{ height: point.revenueKurus > 0 ? `max(${height}%, 2px)` : 0 }}
                    />
                  </button>
                );
              })}
            </div>
          </div>
          <div />
          <div className="mt-1 flex gap-[2px]" aria-hidden>
            {points.map((point, index) => (
              <span key={point.date} className="price relative h-4 min-w-0 flex-1 text-xs text-muted">
                {index % labelEvery === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{dayLabel.format(new Date(point.date))}</span>}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
