import { Percent, Truck, X } from "lucide-react";
import Link from "next/link";
import { listColors, listDoorCounts, listProducts } from "@/lib/catalog";
import { all, first, parseFilters, SORTS, type RawParams } from "@/lib/listing-filters";
import { USAGE_AREAS } from "@/lib/usage-areas";
import { AutoSubmitSelect } from "./auto-submit-select";
import { FilterPanel } from "./filter-panel";
import { formatTry } from "@/lib/money";
import { ProductGrid } from "./product-card";
import { MascotHints, type MascotHint } from "./shop-mascot";

export type { RawParams };

function pageHref(basePath: string, params: RawParams, page: number) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key !== "sayfa") all(value).forEach((v) => search.append(key, v));
  }
  if (page > 1) search.set("sayfa", String(page));
  const query = search.toString();
  return query ? `${basePath}?${query}` : basePath;
}

const QUICK_FILTERS = [
  { key: "stok", label: "Hemen kargoda", Icon: Truck },
  { key: "indirim", label: "İndirimde", Icon: Percent },
];

function toggleHref(basePath: string, params: RawParams, key: string) {
  const next: RawParams = { ...params };
  // Açıksa kapatır, kapalıysa açar.
  if (first(params[key]) === "1") delete next[key];
  else next[key] = "1";
  return pageHref(basePath, next, 1);
}

/** Bir filtre değerini kaldıran adres (çipteki ×). */
function withoutHref(basePath: string, params: RawParams, key: string, value?: string) {
  const next: RawParams = { ...params };
  if (value === undefined) delete next[key];
  else next[key] = all(params[key]).filter((item) => item !== value);
  return pageHref(basePath, next, 1);
}

/** Seçili filtreler: sonuçların üstünde tek dokunuşla kaldırılabilen çipler. */
function activeFilters(basePath: string, params: RawParams) {
  const chips: { label: string; href: string }[] = [];
  for (const color of all(params.renk)) chips.push({ label: color, href: withoutHref(basePath, params, "renk", color) });
  for (const area of all(params.alan)) chips.push({ label: area, href: withoutHref(basePath, params, "alan", area) });
  for (const doors of all(params.kapak)) chips.push({ label: `${doors} kapak`, href: withoutHref(basePath, params, "kapak", doors) });
  const single: [string, (v: string) => string][] = [
    ["genislik-min", (v) => `Genişlik ≥ ${v} cm`],
    ["genislik-max", (v) => `Genişlik ≤ ${v} cm`],
    ["derinlik-max", (v) => `Derinlik ≤ ${v} cm`],
    ["yukseklik-max", (v) => `Yükseklik ≤ ${v} cm`],
    ["min", (v) => `En az ${v} TL`],
    ["max", (v) => `En çok ${v} TL`],
  ];
  for (const [key, text] of single) {
    const value = first(params[key]).trim();
    if (value) chips.push({ label: text(value), href: withoutHref(basePath, params, key) });
  }
  return chips;
}

function ColorOption({ color, checked }: { color: { name: string; hex: string; count: number }; checked?: boolean }) {
  return (
    <label title={`${color.name} (${color.count})`} className="block cursor-pointer">
      <input type="checkbox" name="renk" value={color.name} defaultChecked={checked} className="peer sr-only" />
      <span
        className="swatch h-10 peer-checked:shadow-[inset_0_0_0_2px_var(--color-ink),inset_0_0_0_4px_#fff] peer-focus-visible:shadow-[inset_0_0_0_2px_var(--color-accent),inset_0_0_0_4px_#fff]"
        style={{ "--swatch": color.hex } as React.CSSProperties}
      />
      <span className="mt-1 block truncate text-xs">{color.name}</span>
    </label>
  );
}

function CheckOption({ name, value, label, checked }: { name: string; value: string; label: string; checked?: boolean }) {
  return (
    <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[15px]">
      <input type="checkbox" name={name} value={value} defaultChecked={checked} className="size-[18px] accent-brand" />
      {label}
    </label>
  );
}

export async function Listing({
  basePath,
  params,
  categoryIds,
  emptyText,
}: {
  basePath: string;
  params: RawParams;
  categoryIds?: number[];
  emptyText: string;
}) {
  const filters = parseFilters(params);
  const [result, colors, doorCounts, onSale, inStock, cheapest] = await Promise.all([
    listProducts({ ...filters, categoryIds }),
    listColors({ categoryIds, q: filters.q }),
    listDoorCounts({ categoryIds, q: filters.q }),
    // Dolabın bu listede söyleyeceği sayılar: aynı filtrelerle, gerçek sonuçtan.
    listProducts({ ...filters, categoryIds, onSale: true, perPage: 1 }),
    listProducts({ ...filters, categoryIds, inStock: true, perPage: 1 }),
    listProducts({ ...filters, categoryIds, perPage: 1, sort: "fiyat-artan" }),
  ]);
  const cheapestPrice = cheapest.items[0] ? Math.min(...cheapest.items[0].variants.map((variant) => variant.priceKurus)) : null;
  const mascotHints: MascotHint[] = result.total > 0
    ? [
        { text: `Bu listede ${result.total} model var${cheapestPrice ? `, en uygunu ${formatTry(cheapestPrice)}` : ""}.`, ...(cheapest.items[0] ? { href: `/urun/${cheapest.items[0].slug}`, label: "En uygununa bak" } : {}) },
        ...(onSale.total > 0 && !filters.onSale ? [{ text: `Bunlardan ${onSale.total} tanesi indirimde. Üstü çizili fiyatlarda ne kadar kazandığın yazıyor.`, href: toggleHref(basePath, params, "indirim"), label: "İndirimdekileri göster" }] : []),
        ...(inStock.total > 0 && !filters.inStock ? [{ text: `${inStock.total} model stokta, hemen kargoya çıkar.`, href: toggleHref(basePath, params, "stok"), label: "Hemen kargodakiler" }] : []),
      ]
    : [{ text: "Bu filtrelerle ürün çıkmadı. Bir filtreyi kaldırmak çoğu zaman yeter." }];
  const chips = activeFilters(basePath, params);
  const clearHref = filters.q ? `${basePath}?q=${encodeURIComponent(filters.q)}` : basePath;
  // Sonuç yoksa müşteri çıkmaz yolda kalmasın.
  const fallback = result.items.length === 0 ? (await listProducts({ inStock: true, perPage: 3, categoryIds })).items : [];

  return (
    <>
    <MascotHints hints={mascotHints} />
    <form action={basePath} className="mt-5 grid gap-8 lg:grid-cols-[250px_minmax(0,1fr)]">
      {filters.q && <input type="hidden" name="q" value={filters.q} />}

      <FilterPanel
        total={result.total}
        activeCount={chips.length + (filters.inStock ? 1 : 0) + (filters.onSale ? 1 : 0)}
        clearHref={clearHref}
        countBase={categoryIds?.length ? `kategoriler=${categoryIds.join(",")}` : ""}
      >
          <fieldset>
            <legend className="mb-1 font-medium">Durum</legend>
            <CheckOption name="stok" value="1" label="Yalnızca stoktakiler" checked={filters.inStock} />
            <CheckOption name="indirim" value="1" label="Yalnızca indirimdekiler" checked={filters.onSale} />
          </fieldset>
          <fieldset>
            <legend className="mb-2 font-medium">Fiyat (TL)</legend>
            <div className="flex items-center gap-2">
              <input name="min" inputMode="decimal" aria-label="En düşük fiyat" placeholder="En az" defaultValue={first(params.min)} className="field" />
              <input name="max" inputMode="decimal" aria-label="En yüksek fiyat" placeholder="En çok" defaultValue={first(params.max)} className="field" />
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 font-medium">Ölçü (cm)</legend>
            <div className="grid grid-cols-2 gap-2">
              <input name="genislik-min" inputMode="numeric" aria-label="Genişlik en az" placeholder="Genişlik en az" defaultValue={first(params["genislik-min"])} className="field !px-3 !text-[13px]" />
              <input name="genislik-max" inputMode="numeric" aria-label="Genişlik en çok" placeholder="Genişlik en çok" defaultValue={first(params["genislik-max"])} className="field !px-3 !text-[13px]" />
              <input name="derinlik-max" inputMode="numeric" aria-label="Derinlik en çok" placeholder="Derinlik en çok" defaultValue={first(params["derinlik-max"])} className="field !px-3 !text-[13px]" />
              <input name="yukseklik-max" inputMode="numeric" aria-label="Yükseklik en çok" placeholder="Yükseklik en çok" defaultValue={first(params["yukseklik-max"])} className="field !px-3 !text-[13px]" />
            </div>
            <p className="mt-1.5 text-[13px] text-muted">Boşluğun ölçüsünü yaz, sığan ürünler kalsın.</p>
          </fieldset>
          <fieldset>
            <legend className="mb-2 font-medium">Renk</legend>
            {/* En çok ürünü olan 10 renk açık; gerisi "Tüm renkler"de. Seçili renk gizli kalmaz. */}
            <div className="grid grid-cols-5 gap-x-2 gap-y-3 lg:grid-cols-4">
              {colors.filter((color, index) => index < 10 || filters.colors?.includes(color.name)).map((color) => <ColorOption key={color.name} color={color} checked={filters.colors?.includes(color.name)} />)}
            </div>
            {colors.length > 10 && (
              <details className="group mt-3">
                <summary className="flex min-h-10 cursor-pointer list-none items-center text-sm font-medium underline">Tüm renkler ({colors.length})</summary>
                <div className="mt-2 grid grid-cols-5 gap-x-2 gap-y-3 lg:grid-cols-4">
                  {colors.slice(10).filter((color) => !filters.colors?.includes(color.name)).map((color) => <ColorOption key={color.name} color={color} />)}
                </div>
              </details>
            )}
          </fieldset>

          <fieldset>
            <legend className="mb-1 font-medium">Kullanım alanı</legend>
            {USAGE_AREAS.map((area) => (
              <CheckOption key={area} name="alan" value={area} label={area} checked={filters.usageAreas?.includes(area)} />
            ))}
          </fieldset>

          {doorCounts.length > 0 && (
            <fieldset>
              <legend className="mb-1 font-medium">Kapak sayısı</legend>
              <div className="grid grid-cols-2">
                {doorCounts.map((count) => (
                  <CheckOption key={count} name="kapak" value={String(count)} label={`${count} kapak`} checked={filters.doorCounts?.includes(count)} />
                ))}
              </div>
            </fieldset>
          )}
      </FilterPanel>

      <div>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="price mr-1 text-muted">{result.total} ürün</p>
            {QUICK_FILTERS.map(({ key, label, Icon }) => {
              const active = first(params[key]) === "1";
              return (
                <Link
                  key={key}
                  href={toggleHref(basePath, params, key)}
                  aria-pressed={active}
                  className={`flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors ${active ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-ink"}`}
                >
                  <Icon aria-hidden className="size-4" />
                  {label}
                </Link>
              );
            })}
          </div>
          <label className="flex items-center gap-2 text-[15px]">
            Sırala
            <AutoSubmitSelect name="sirala" defaultValue={filters.sort} options={SORTS} />
          </label>
        </div>

        {chips.length > 0 && (
          <ul aria-label="Seçili filtreler" className="-mt-2 mb-4 flex flex-wrap items-center gap-1.5">
            {chips.map((chip) => (
              <li key={chip.href + chip.label}>
                <Link href={chip.href} aria-label={`${chip.label} filtresini kaldır`} className="flex min-h-9 items-center gap-1.5 rounded-full bg-ink/[0.06] py-1 pr-2 pl-3 text-sm font-medium hover:bg-ink/10">
                  {chip.label} <X aria-hidden className="size-3.5" />
                </Link>
              </li>
            ))}
            <li><Link href={clearHref} className="ml-1 text-sm font-medium underline">Tümünü temizle</Link></li>
          </ul>
        )}

        {result.items.length === 0 ? (
          <>
            <div className="stage p-10 text-center">
              <p className="font-medium">{emptyText}</p>
              <p className="mt-1 text-muted">Filtreleri azaltmayı veya başka bir kelimeyle aramayı dene.</p>
            </div>
            {fallback.length > 0 && (
              <section className="mt-8" aria-labelledby="alternatif">
                <h2 id="alternatif" className="mb-4 text-2xl font-medium">Stoktaki modellere bakabilirsin</h2>
                <ProductGrid products={fallback} />
              </section>
            )}
          </>
        ) : (
          <ProductGrid products={result.items} />
        )}

        {result.pageCount > 1 && (
          <nav aria-label="Sayfalar" className="mt-10 flex items-center justify-center gap-3">
            {result.page > 1 && (
              <Link rel="prev" href={pageHref(basePath, params, result.page - 1)} className="btn btn-ghost">
                Önceki
              </Link>
            )}
            <span className="price text-[15px]">
              Sayfa {result.page} / {result.pageCount}
            </span>
            {result.page < result.pageCount && (
              <Link rel="next" href={pageHref(basePath, params, result.page + 1)} className="btn btn-ghost">
                Sonraki
              </Link>
            )}
          </nav>
        )}
      </div>
    </form>
    </>
  );
}
