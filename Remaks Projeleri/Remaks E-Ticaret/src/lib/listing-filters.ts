import type { ListingFilters, ListingSort } from "./catalog";
import { parseTlToKurus } from "./money";

export type RawParams = Record<string, string | string[] | undefined>;

export const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
export const all = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value : value ? [value] : []).slice(0, 20);

export const SORTS: { value: ListingSort; label: string }[] = [
  { value: "onerilen", label: "Önerilen" },
  { value: "fiyat-artan", label: "Fiyat: düşükten yükseğe" },
  { value: "fiyat-azalan", label: "Fiyat: yüksekten düşüğe" },
  { value: "yeni", label: "En yeniler" },
  { value: "cok-satan", label: "En çok satanlar" },
  { value: "cok-degerlendirilen", label: "En çok değerlendirilenler" },
  { value: "cok-ziyaret", label: "En çok ziyaret edilenler" },
];

function centimeters(value: string) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 5000 ? parsed : undefined;
}

export function parseFilters(params: RawParams): ListingFilters {
  const sort = first(params.sirala) as ListingSort;
  return {
    q: first(params.q).slice(0, 100) || undefined,
    colors: all(params.renk),
    usageAreas: all(params.alan),
    doorCounts: all(params.kapak)
      .map((value) => Number.parseInt(value, 10))
      .filter((value) => Number.isInteger(value) && value >= 0 && value <= 100),
    minWidthCm: centimeters(first(params["genislik-min"])),
    maxWidthCm: centimeters(first(params["genislik-max"])),
    maxDepthCm: centimeters(first(params["derinlik-max"])),
    maxHeightCm: centimeters(first(params["yukseklik-max"])),
    minKurus: parseTlToKurus(first(params.min)) ?? undefined,
    maxKurus: parseTlToKurus(first(params.max)) ?? undefined,
    inStock: first(params.stok) === "1",
    onSale: first(params.indirim) === "1",
    sort: SORTS.some((s) => s.value === sort) ? sort : "onerilen",
    page: Math.min(Number.parseInt(first(params.sayfa), 10) || 1, 10_000),
  };
}
