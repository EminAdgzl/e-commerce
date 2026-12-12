"use client";

import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";

/** Filtre değişince arama sayfasının vereceği ürün sayısı. Yazarken her tuşta sorgu atmamak için bekler; null ise sormaz. */
export function useProductCount(query: string | null) {
  const [state, setState] = useState<{ query: string; total: number } | null>(null);
  useEffect(() => {
    if (query === null) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/urun-sayisi?${query}`, { signal: controller.signal })
        .then((response) => (response.ok ? (response.json() as Promise<{ total: number }>) : null))
        .then((data) => {
          if (data) setState({ query, total: data.total });
        })
        .catch(() => undefined);
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  return query !== null && state?.query === query ? state.total : null;
}

const FIELDS = [
  { key: "w", name: "genislik-max", label: "Genişlik" },
  { key: "d", name: "derinlik-max", label: "Derinlik" },
  { key: "h", name: "yukseklik-max", label: "Yükseklik" },
] as const;

const validCm = (value: string) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

/** Yazdığın ölçü, 170 cm'lik bir insanla yan yana ölçekli çizilir; kaç modelin sığdığı canlı görünür. */
export function FitFinder() {
  const [values, setValues] = useState({ w: "100", d: "40", h: "190" });
  const width = validCm(values.w);
  const height = validCm(values.h);

  const params = new URLSearchParams();
  for (const field of FIELDS) {
    const parsed = validCm(values[field.key]);
    if (parsed) params.set(field.name, String(parsed));
  }
  const query = params.toString();
  const count = useProductCount(query);

  const drawW = Math.min(width ?? 100, 250);
  const drawH = Math.min(height ?? 190, 240);

  return (
    <form action="/olcuye-gore" className="grid grid-cols-[minmax(0,1fr)] items-center gap-4 md:grid-cols-[minmax(0,1fr)_minmax(180px,38%)] md:gap-6">
      <div>
        <h2 className="section-title">Boşluğunu yaz, sığanları görelim</h2>
        <p className="mt-2 hidden max-w-[48ch] text-[15px] text-white/80 md:block">Duvar kenarı, kapı arkası, niş fark etmez. Bildiğin ölçüleri yazman yeter.</p>
        <div className="mt-2 grid max-w-xl grid-cols-3 gap-2 md:mt-5">
          {FIELDS.map((field) => (
            <label key={field.key} className="text-sm font-medium">
              {field.label}
              <span className="relative mt-1 block">
                <input
                  name={field.name}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={4}
                  value={values[field.key]}
                  onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value.replace(/\D/g, "") }))}
                  className="field !border-transparent pr-9 text-ink"
                />
                <span aria-hidden className="absolute top-1/2 right-3 -translate-y-1/2 text-[13px] text-muted">cm</span>
              </span>
            </label>
          ))}
        </div>
        <button type="submit" className="btn mt-2 min-h-12 w-full bg-white px-6 text-ink hover:bg-white/85 md:mt-4 md:w-auto" aria-live="polite">
          {count === null ? "Sığan ürünleri göster" : count === 0 ? "Bu ölçüde ürün yok, yine de ara" : `Sığan ${count} modeli göster`}
          <ArrowRight aria-hidden className="size-4" />
        </button>
      </div>

      <svg viewBox="0 0 320 262" role="img" aria-label={`${drawW} santimetreye ${drawH} santimetre boşluk, yanında 170 santimetre boyunda insan`} className="hidden w-full max-w-[560px] justify-self-center md:block">
        <line x1="0" y1="254" x2="320" y2="254" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="1.5" />
        <g fill="#ffffff" fillOpacity="0.28">
          <circle cx="24" cy="95" r="11" />
          <rect x="11" y="108" width="26" height="74" rx="11" />
          <rect x="13" y="170" width="10" height="84" rx="4" />
          <rect x="25" y="170" width="10" height="84" rx="4" />
        </g>
        <rect x={190 - drawW / 2} y={254 - drawH} width={drawW} height={drawH} fill="#e0a93b" fillOpacity="0.16" stroke="#e0a93b" strokeWidth="1.5" strokeDasharray="5 4" className="transition-all duration-200" />
        <text x="190" y={Math.max(250 - drawH / 2, 20)} textAnchor="middle" fontSize="14" fontWeight="600" fill="#ffffff" className="price">
          {width ?? "?"} x {height ?? "?"} cm
        </text>
      </svg>
    </form>
  );
}
