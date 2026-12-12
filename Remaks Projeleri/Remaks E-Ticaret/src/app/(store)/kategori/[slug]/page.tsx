import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FurnitureArt, SceneArt } from "@/components/furniture-art";
import { Listing, type RawParams } from "@/components/listing";
import { getCategoryBySlug, getCategoryCounts } from "@/lib/catalog";
import { categoryCovers, categoryMinPrices } from "@/lib/merchandising";
import { imageUrl } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import { followRedirect } from "@/lib/redirects";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<RawParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await getCategoryBySlug((await params).slug);
  if (!data) return { title: "Kategori" };
  const { category, children } = data;
  const ids = [category.id, ...children.map((child) => child.id)];
  const [counts, minPrices, covers] = await Promise.all([getCategoryCounts(), categoryMinPrices(), categoryCovers()]);
  const total = ids.reduce((sum, id) => sum + (counts.get(id) ?? 0), 0);
  const prices = ids.flatMap((id) => (minPrices.has(id) ? [minPrices.get(id) as number] : []));
  // Her kategoriye kendi açıklaması: ana sayfanın açıklaması tekrar edilmez.
  const description = `${category.name}: ${total} model${prices.length ? `, ${formatTry(Math.min(...prices))}'den başlayan fiyatlarla` : ""}. Demonte gelir, kolay kurulur, Türkiye geneli kargo.${children.length ? ` ${children.map((child) => child.name).join(", ")}.` : ""}`;
  const cover = covers[category.id] ?? children.map((child) => covers[child.id]).find(Boolean);
  return {
    title: category.name,
    description: description.slice(0, 300),
    alternates: { canonical: `/kategori/${category.slug}` },
    openGraph: { title: category.name, description, images: cover ? [imageUrl(cover)] : undefined },
  };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const data = await getCategoryBySlug(slug);
  if (!data) {
    await followRedirect(`/kategori/${slug}`);
    notFound();
  }

  const { category, children, parent } = data;
  const categoryIds = [category.id, ...children.map((child) => child.id)];
  const [counts, minPrices, covers] = await Promise.all([getCategoryCounts(), categoryMinPrices(), categoryCovers()]);
  const total = categoryIds.reduce((sum, id) => sum + (counts.get(id) ?? 0), 0);
  const prices = categoryIds.flatMap((id) => (minPrices.has(id) ? [minPrices.get(id) as number] : []));
  const siblings = children.length === 0 && parent
    ? (await getCategoryBySlug(parent.slug))?.children ?? []
    : [];
  const shortcuts = (children.length > 0 ? children : siblings).filter((item) => item.id === category.id || (counts.get(item.id) ?? 0) > 0);
  const heroKind = category.artKind || children[0]?.artKind || "cabinet";
  // Başlıktaki fotoğraf: kategorinin kendi kapağı, yoksa fotoğraflı ilk alt kategorinin kapağı.
  const heroPhoto = covers[category.id] ?? children.map((child) => covers[child.id]).find(Boolean) ?? null;

  return (
    <div className="wrap pt-4">
      <header className="relative flex min-h-[170px] items-end overflow-hidden rounded-[20px] bg-[#2f4238] p-6 text-white md:min-h-[200px] md:p-8">
        {heroPhoto ? (
          <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-[46%] max-sm:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl(heroPhoto)} alt={`${category.name} modelleri`} className="size-full object-cover" />
            <span className="absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-[#2f4238] to-transparent" />
          </span>
        ) : (
          <FurnitureArt kind={heroKind} color="#C08A4E" className="pointer-events-none absolute -right-[4%] -bottom-[4%] h-[120%] opacity-95 max-sm:hidden" />
        )}
        <div className="relative">
          <nav aria-label="Konum" className="text-sm text-white/80">
            <Link href="/" className="hover:underline">Ana sayfa</Link>
            {parent && (
              <>
                {" / "}
                <Link href={`/kategori/${parent.slug}`} className="hover:underline">{parent.name}</Link>
              </>
            )}
          </nav>
          <h1 className="mt-1 text-4xl font-semibold md:text-5xl">{category.name}</h1>
          <p className="price mt-2 text-[15px] text-white/85">
            {total} model{prices.length > 0 && `, ${formatTry(Math.min(...prices))}'den başlayan fiyatlarla`}
          </p>
        </div>
      </header>

      {/* Görselli yuvarlak kısayollar: alt kategoriler; alt kategorisi yoksa aynı ana kategorideki kardeşler (bulunulan işaretli). */}
      {shortcuts.length > 1 && (
        <nav aria-label={children.length > 0 ? `${category.name} alt kategorileri` : `${parent?.name ?? ""} kategorileri`} className="mt-5">
          <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:gap-5">
            {shortcuts.map((item) => {
              const current = item.id === category.id;
              return (
                <li key={item.id} className="w-[84px] shrink-0 snap-start md:w-[104px]">
                  <Link href={`/kategori/${item.slug}`} aria-current={current ? "page" : undefined} className="group flex flex-col items-center text-center">
                    <span className={`block size-[76px] overflow-hidden rounded-full bg-paper ring-2 ring-offset-2 transition md:size-24 ${current ? "ring-accent" : "ring-transparent group-hover:ring-line"}`}>
                      {covers[item.id] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={imageUrl(covers[item.id], true)} alt="" loading="lazy" className="block size-full object-cover transition-transform duration-300 group-hover:scale-105" />
                      ) : (
                        <SceneArt kind={item.artKind} color="#C08A4E" className="block size-full" />
                      )}
                    </span>
                    <span className={`mt-1.5 line-clamp-2 text-[13px] leading-snug md:text-sm ${current ? "font-semibold text-accent" : "font-medium group-hover:underline"}`}>{item.name}</span>
                    <span className="price text-[12px] text-muted">{counts.get(item.id) ?? 0} model</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}

      <Listing
        basePath={`/kategori/${category.slug}`}
        params={await searchParams}
        categoryIds={categoryIds}
        emptyText="Bu filtrelere uyan ürün yok."
      />
    </div>
  );
}
