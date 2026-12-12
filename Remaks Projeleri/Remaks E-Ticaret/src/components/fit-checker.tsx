"use client";

import { CircleCheck, CircleX, Ruler } from "lucide-react";
import { useState } from "react";

type Dimensions = { widthCm: number; depthCm: number; heightCm: number };

const FIELDS = [
  { key: "widthCm", label: "Genişlik" },
  { key: "depthCm", label: "Derinlik" },
  { key: "heightCm", label: "Yükseklik" },
] as const;

/**
 * Mobilyada en sık vazgeçme nedeni "sığar mı?" sorusu: sipariş vermeden önce cevaplar.
 * Panelde girilmemiş ölçü kutusu gösterilmez; kalan ölçülerle karşılaştırır.
 */
export function FitChecker({ dimensions }: { dimensions: { widthCm: number | null; depthCm: number | null; heightCm: number | null } }) {
  const [space, setSpace] = useState<Record<string, string>>({});
  const fields = FIELDS.filter(({ key }) => dimensions[key] !== null);
  const checks = fields.flatMap(({ key, label }) => {
    const value = Number.parseInt(space[key] ?? "", 10);
    if (!Number.isInteger(value) || value <= 0) return [];
    const spare = value - (dimensions[key] ?? 0);
    return [{ key, label, spare }];
  });
  const fits = checks.every((check) => check.spare >= 0);

  return (
    <section aria-labelledby="sigar-mi" className="rounded-2xl bg-[#1c1917] p-3 text-white ring-1 ring-[#e0a93b]/30">
      <h2 id="sigar-mi" className="flex items-center gap-2 text-lg font-medium">
        <Ruler aria-hidden className="size-5 text-[#e0a93b]" /> Evine sığar mı?
      </h2>
      <div className={`mt-2 grid gap-1.5 ${fields.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
        {fields.map(({ key, label }) => (
          <label key={key} className="min-w-0 text-[13px] font-medium text-white/80">
            {label}
            <span className="relative mt-0.5 block">
              <input
                inputMode="numeric"
                value={space[key] ?? ""}
                onChange={(event) => setSpace((current) => ({ ...current, [key]: event.target.value.replace(/\D/g, "").slice(0, 4) }))}
                placeholder={String(dimensions[key])}
                aria-describedby="sigar-mi"
                className="field !border-transparent !px-2 !pr-7 text-ink placeholder:text-muted/70"
              />
              <span aria-hidden className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[13px] text-muted">cm</span>
            </span>
          </label>
        ))}
      </div>
      <div aria-live="polite" className="text-sm">
        {checks.length > 0 && (
          <div className={`mt-2 rounded-xl p-2.5 ${fits ? "bg-green-50 text-stock" : "bg-red-50 text-danger"}`}>
            <p className="flex items-center gap-2 font-medium">
              {fits ? <CircleCheck aria-hidden className="size-5" /> : <CircleX aria-hidden className="size-5" />}
              {fits ? "Yazdığın ölçülere sığar." : "Yazdığın ölçülere sığmaz."}
            </p>
            <ul className="price mt-1 space-y-0.5 text-sm text-ink">
              {checks.map((check) => (
                <li key={check.key}>
                  {check.label}: {check.spare >= 0 ? `${check.spare} cm pay kalır` : `${-check.spare} cm taşar`}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

/** Ölçü görünümü: fotoğraf olmasa da müşteri ürünün boyutunu görür. */
export function DimensionDrawing({ dimensions, color, className }: { dimensions: Dimensions; color: string; className?: string }) {
  const { widthCm, depthCm, heightCm } = dimensions;
  // Oran korunur, ama çok ince ürünler de okunabilir kalır.
  const longest = Math.max(widthCm, heightCm, depthCm, 1);
  const w = Math.max((widthCm / longest) * 210, 70);
  const h = Math.max((heightCm / longest) * 210, 70);
  const d = Math.max((depthCm / longest) * 90, 26);
  const x = 200 - (w + d) / 2;
  const y = 215 + (h - d) / 2 - 10;
  return (
    <svg viewBox="-110 -10 620 420" role="img" aria-label={`Ölçüler: genişlik ${widthCm}, derinlik ${depthCm}, yükseklik ${heightCm} santimetre`} className={className}>
      <rect x="-110" y="-10" width="620" height="420" fill="#f5f4f1" />
      <path d={`M${x + w} ${y} l${d} ${-d} v${-h} l${-d} ${d} z`} fill={color} style={{ filter: "brightness(0.8)" }} stroke="#1c1917" strokeWidth="1.2" />
      <path d={`M${x} ${y - h} l${d} ${-d} h${w} l${-d} ${d} z`} fill={color} style={{ filter: "brightness(1.12)" }} stroke="#1c1917" strokeWidth="1.2" />
      <rect x={x} y={y - h} width={w} height={h} fill={color} stroke="#1c1917" strokeWidth="1.2" />
      <g stroke="#1c1917" strokeWidth="1.5" fill="none">
        <path d={`M${x} ${y + 16} h${w} M${x} ${y + 10} v12 M${x + w} ${y + 10} v12`} />
        <path d={`M${x - 16} ${y} v${-h} M${x - 22} ${y} h12 M${x - 22} ${y - h} h12`} />
        <path d={`M${x + w + 12} ${y + 4} l${d} ${-d}`} />
      </g>
      <g fontSize="15" fontWeight="600" fill="#1c1917" fontFamily="var(--font-sans)">
        <text x={x + w / 2} y={y + 38} textAnchor="middle">{widthCm} cm</text>
        <text x={x - 28} y={y - h / 2} textAnchor="end" dominantBaseline="middle">{heightCm} cm</text>
        <text x={x + w + d / 2 + 20} y={y - d / 2 + 18}>{depthCm} cm</text>
      </g>
    </svg>
  );
}
