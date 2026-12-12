import { ArrowRight, Ruler } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ProductCard } from "@/components/product-card";
import { listCardsByIds } from "@/lib/catalog";
import { findFitting, parseSpace, topCategoriesOf, type FitResult, type FitSpace } from "@/lib/fit-search";

export const metadata: Metadata = {
  title: "Ölçüye göre mobilya bul",
  description: "Boşluğunun genişliğini, derinliğini ve yüksekliğini yaz; o alana sığan demonte dolap, raf ve kitaplıkları, boşluğu en iyi dolduran önce gelecek şekilde gör.",
  alternates: { canonical: "/olcuye-gore" },
};

const PER_PAGE = 48;
const FIELDS = [
  { key: "w", name: "genislik", label: "Genişlik", hint: "soldan sağa" },
  { key: "d", name: "derinlik", label: "Derinlik", hint: "duvardan öne" },
  { key: "h", name: "yukseklik", label: "Yükseklik", hint: "yerden yukarı" },
] as const;

type Params = Record<string, string | string[] | undefined>;

function query(space: FitSpace, extra: Record<string, string> = {}) {
  const params = new URLSearchParams();
  for (const field of FIELDS) if (space[field.key] !== null) params.set(field.name, String(space[field.key]));
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  return params.toString();
}

/** Ürün kartının altındaki şerit: her ölçüde kalan pay ve doluluk çubuğu. */
function FitStrip({ result, space }: { result: FitResult; space: FitSpace }) {
  return (
    <ul className="mt-2 space-y-1 rounded-xl bg-green-50 p-2 text-[12px] md:text-[13px]">
      {FIELDS.map(({ key, label }) => {
        const limit = space[key];
        const spare = result.spare[key];
        if (limit === null || spare === null) return null;
        const used = ((limit - spare) / limit) * 100;
        return (
          <li key={key} className="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-2">
            <span className="text-ink/70">{label}</span>
            <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-white">
              <span className="block h-full rounded-full bg-stock" style={{ width: `${used}%` }} />
            </span>
            <span className="price font-semibold text-stock">{spare === 0 ? "tam" : `${spare} cm pay`}</span>
          </li>
        );
      })}
    </ul>
  );
}

export default async function FitSearchPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const space = parseSpace(params);
  const hasSpace = space.w !== null || space.d !== null || space.h !== null;
  const all = hasSpace ? await findFitting(space) : [];
  const { roots, rootOf } = await topCategoriesOf(all);
  const categorySlug = typeof params.kategori === "string" ? params.kategori : "";
  const activeRoot = roots.find((root) => root.slug === categorySlug) ?? null;
  const filtered = activeRoot ? all.filter((result) => rootOf(result.categoryId)?.id === activeRoot.id) : all;
  const page = Math.max(Number.parseInt(typeof params.sayfa === "string" ? params.sayfa : "1", 10) || 1, 1);
  const visible = filtered.slice(0, page * PER_PAGE);
  const cards = await listCardsByIds(visible.map((result) => result.id));
  const byId = new Map(visible.map((result) => [result.id, result]));

  const drawW = Math.min(space.w ?? 100, 260);
  const drawH = Math.min(space.h ?? 190, 230);
  const best = cards[0] && byId.get(cards[0].id);
  const bestW = best && cards[0].widthCm ? Math.min(cards[0].widthCm, 260) : null;
  const bestH = best && cards[0].heightCm ? Math.min(cards[0].heightCm, 230) : null;

  return (
    <div className="pb-12">
      <section className="band bg-brand text-white">
        <div className="wrap grid grid-cols-[minmax(0,1fr)] items-center gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,1fr)]">
          <form action="/olcuye-gore" className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-medium text-white/80"><Ruler aria-hidden className="size-4 text-[#e0a93b]" /> Ölçüye göre bul</p>
            <h1 className="mt-1 font-display text-[clamp(28px,3.4vw,56px)] leading-[1.05] font-semibold">Boşluğunu ölç, sığanları sıralayalım</h1>
            <p className="mt-2 max-w-[60ch] text-[15px] text-white/80">
              Bildiğin ölçüleri yaz, bilmediğini boş bırak. Boşluğu en iyi dolduran ürün en üstte; her üründe kaç santim pay kaldığı yazar.
            </p>
            <div className="mt-4 grid max-w-2xl grid-cols-3 gap-2">
              {FIELDS.map((field) => (
                <label key={field.key} className="min-w-0 text-sm font-medium">
                  {field.label}
                  <span className="relative mt-1 block">
                    <input
                      name={field.name}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={4}
                      defaultValue={space[field.key] ?? ""}
                      placeholder="—"
                      className="field !border-transparent pr-9 text-ink"
                    />
                    <span aria-hidden className="absolute top-1/2 right-3 -translate-y-1/2 text-[13px] text-muted">cm</span>
                  </span>
                  <span className="mt-0.5 block text-[12px] font-normal text-white/60">{field.hint}</span>
                </label>
              ))}
            </div>
            <button type="submit" className="btn mt-4 min-h-12 bg-[#e0a93b] px-6 text-ink hover:bg-[#ecbd5c]">
              Sığanları göster <ArrowRight aria-hidden className="size-4" />
            </button>
          </form>

          <svg viewBox="0 0 340 262" role="img" aria-label={hasSpace ? `${space.w ?? "?"} santimetre genişlik, ${space.h ?? "?"} santimetre yükseklikte boşluk` : "Ölçü çizimi"} className="hidden w-full max-w-[520px] justify-self-center lg:block">
            <line x1="0" y1="254" x2="340" y2="254" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="1.5" />
            <g fill="#ffffff" fillOpacity="0.25">
              <circle cx="24" cy="95" r="11" />
              <rect x="11" y="108" width="26" height="74" rx="11" />
              <rect x="13" y="170" width="10" height="84" rx="4" />
              <rect x="25" y="170" width="10" height="84" rx="4" />
            </g>
            <rect x={200 - drawW / 2} y={254 - drawH} width={drawW} height={drawH} fill="#e0a93b" fillOpacity="0.12" stroke="#e0a93b" strokeWidth="1.5" strokeDasharray="5 4" />
            {bestW && bestH && <rect x={200 - bestW / 2} y={254 - bestH} width={bestW} height={bestH} fill="#ffffff" fillOpacity="0.85" rx="2" />}
            <text x="200" y={Math.max(246 - drawH, 16)} textAnchor="middle" fontSize="13" fontWeight="600" fill="#ffffff" className="price">
              {space.w ?? "?"} x {space.h ?? "?"} cm
            </text>
          </svg>
        </div>
      </section>

      <div className="wrap mt-6">
        {!hasSpace ? (
          <p className="rounded-2xl border border-line bg-white p-6 text-center text-[15px] text-muted">Yukarıya en az bir ölçü yaz: genişlik, derinlik ya da yükseklik.</p>
        ) : all.length === 0 ? (
          <div className="rounded-2xl border border-line bg-white p-6 text-center">
            <p className="text-lg font-semibold">Bu ölçüye sığan ürün bulamadık.</p>
            <p className="mt-1 text-[15px] text-muted">Bir ölçüyü boş bırakmayı dene ya da tam boşluğuna göre özel ölçü raf yaptır.</p>
            <Link href="/ozel-olcu-raf" className="btn btn-primary mt-4 min-h-11">Özel ölçü raf iste</Link>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="section-title">
                <span className="price">{filtered.length}</span> ürün sığıyor
              </h2>
              <p className="text-[13px] text-muted">Boşluğu en iyi dolduran önce. Ölçüsü girilmemiş ürünler listede yok.</p>
            </div>
            {roots.length > 1 && (
              <nav aria-label="Kategori" className="chips-scroll mt-3 flex gap-2">
                <Link href={`/olcuye-gore?${query(space)}`} aria-current={!activeRoot ? "page" : undefined} className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium ${!activeRoot ? "bg-ink text-white" : "border border-line bg-white hover:border-ink"}`}>
                  Hepsi <span className="price opacity-70">({all.length})</span>
                </Link>
                {roots.map((root) => (
                  <Link
                    key={root.id}
                    href={`/olcuye-gore?${query(space, { kategori: root.slug })}`}
                    aria-current={activeRoot?.id === root.id ? "page" : undefined}
                    className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium ${activeRoot?.id === root.id ? "bg-ink text-white" : "border border-line bg-white hover:border-ink"}`}
                  >
                    {root.name} <span className="price opacity-70">({root.count})</span>
                  </Link>
                ))}
              </nav>
            )}
            <div className="product-grid mt-4">
              {cards.map((card) => {
                const result = byId.get(card.id);
                return (
                  <div key={card.id} className="flex flex-col">
                    <ProductCard product={card} />
                    {result && <FitStrip result={result} space={space} />}
                  </div>
                );
              })}
            </div>
            {filtered.length > visible.length && (
              <div className="mt-6 text-center">
                <Link href={`/olcuye-gore?${query(space, { ...(activeRoot ? { kategori: activeRoot.slug } : {}), sayfa: String(page + 1) })}`} scroll={false} className="btn btn-ghost min-h-12 px-8">
                  Daha fazla göster ({filtered.length - visible.length} ürün daha)
                </Link>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
