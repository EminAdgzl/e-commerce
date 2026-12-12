import { ArrowRight, Star } from "lucide-react";
import Link from "next/link";
import { ShelfAssembly } from "@/components/box-assembly";
import { CategoryMarquee } from "@/components/category-marquee";
import { ColorStrips } from "@/components/color-strips";
import { Countdown } from "@/components/countdown";
import { FinderQuiz } from "@/components/finder-quiz";
import { FitFinder } from "@/components/fit-finder";
import { SceneArt } from "@/components/furniture-art";
import { TrustTiles } from "@/components/info-box";
import { ProductRail } from "@/components/product-card";
import { PromoBanner } from "@/components/promo-banner";
import { RoomHero, type RoomPin } from "@/components/room-hero";
import { MascotHints, type MascotHint } from "@/components/shop-mascot";
import { RecentlyViewed } from "@/components/store-lists";
import { WallBuilder } from "@/components/wall-builder";
import { getCategoryCounts, getCategoryTree, listProducts } from "@/lib/catalog";
import { ReviewMarquee } from "@/components/review-marquee";
import { areaCovers, bestSellers, storeRating, colorPhotos, customShelfProduct, categoryCovers, categoryMinPrices, colorCounts, featuredReviews, heroProducts, nextEndingPromotion, priceBands, wallOptions } from "@/lib/merchandising";
import { imageUrl } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import { getSiteSettings } from "@/lib/settings";
import { getStorefront, liveBanners, makeFiller } from "@/lib/storefront";
import { siteUrl } from "@/lib/site-url";
import { listRooms } from "@/lib/rooms";
import { RoomCard } from "@/components/room-card";
import { HomeSection } from "@/components/home-section";
import type { Metadata } from "next";

export const metadata: Metadata = { alternates: { canonical: "/" } };

function SectionHead({ id, title, href, label = "Tümünü gör" }: { id: string; title: string; href?: string; label?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <h2 id={id} className="section-title">{title}</h2>
      {href && (
        <Link href={href} className="flex shrink-0 items-center gap-1 font-medium hover:underline">
          {label} <ArrowRight aria-hidden className="size-4" />
        </Link>
      )}
    </div>
  );
}

const firstInStock = (filters: Parameters<typeof listProducts>[0]) => listProducts({ inStock: true, perPage: 1, ...filters });

// Her bölüm <HomeSection> ile sarılı: görülme ve tıklama sayısı Panel > Vitrin'de raporlanır.
export default async function HomePage() {
  const [rating, stripPhotos, roomPhotos, tree, counts, minPrices, inStock, onSale, newest, sellers, reviews, promo, bands, site, storefront, tv, books, dresser, boxProduct, colors, wall, covers, photoProducts] = await Promise.all([
    storeRating(),
    colorPhotos(),
    areaCovers(),
    getCategoryTree(),
    getCategoryCounts(),
    categoryMinPrices(),
    listProducts({ inStock: true, perPage: 96, sort: "onerilen" }),
    listProducts({ onSale: true, perPage: 96, sort: "fiyat-azalan" }),
    listProducts({ perPage: 48, sort: "yeni" }),
    bestSellers(8),
    featuredReviews(24),
    nextEndingPromotion(),
    priceBands(),
    getSiteSettings(),
    getStorefront(),
    firstInStock({ artKinds: ["tvunit"] }),
    firstInStock({ artKinds: ["bookcase"] }),
    firstInStock({ artKinds: ["dresser"] }),
    customShelfProduct().then((item) => ({ items: item ? [item] : [] })),
    colorCounts(),
    wallOptions(),
    categoryCovers(),
    heroProducts(5),
  ]);

  const { sections } = storefront;

  // Vitrin tek kategoriye yığılmasın: her ürün tipinden birer tane.
  const varied = <T extends { artKind: string }>(items: T[], limit = 12) =>
    [...new Map(items.toReversed().map((item) => [item.artKind, item])).values()].toReversed().slice(0, limit);

  const fill = makeFiller(site);
  const filledBanners = storefront.banners.flatMap((banner) => {
    const title = fill(banner.title);
    const text = fill(banner.text);
    return title && text !== null ? [{ ...banner, title, text }] : [];
  });
  const sideBanners = liveBanners(filledBanners, "yan").slice(0, 2);
  const midBanners = liveBanners(filledBanners, "orta");
  // Panelden görsel yüklenmemiş bannerlara gerçek ürün fotoğrafı: indirim bannerına indirimdeki ürün,
  // diğerlerine çok satan veya stoktaki ürün. Tam çekimli (en az 3 fotoğraflı) ürünler seçilir,
  // ana görseldeki ürünler ve birbirinin aynısı tekrar edilmez.
  const usedPhotos = new Set(photoProducts.map((item) => item.images[0]?.path));
  const bannerPhoto = (href: string) => {
    const pool = href.includes("indirim") ? [...onSale.items, ...inStock.items] : [...sellers, ...inStock.items];
    const pick = pool.find((item) => item.images.length >= 3 && !usedPhotos.has(item.images[0].path));
    if (!pick) return null;
    usedPhotos.add(pick.images[0].path);
    return pick.images[0].path;
  };
  const sidePhotos = sideBanners.map((banner) => (banner.imagePath ? null : bannerPhoto(banner.href)));
  const midPhotos = midBanners.map((banner) => (banner.imagePath ? null : bannerPhoto(banner.href)));
  const infoBoxes = storefront.infoBoxes.flatMap((box) => {
    const text = fill(box.text);
    const title = fill(box.title);
    return text !== null && title ? [{ ...box, title, text }] : [];
  });

  const pins: RoomPin[] = [dresser, tv, books].flatMap(({ items }) =>
    items.slice(0, 1).map((item) => ({
      slug: item.slug,
      name: item.name,
      artKind: item.artKind,
      priceKurus: Math.min(...item.variants.map((variant) => variant.priceKurus)),
    })),
  );

  const leaves = tree.flatMap((parent) => parent.children).filter((leaf) => (counts.get(leaf.id) ?? 0) > 0);
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  const shownSellers = new Set(sellers.map((item) => item.id));
  const dealIds = varied(onSale.items).map((item) => item.id);
  // Aynı ürün iki şeritte birden çıkmasın: stokta ve indirimde gösterilenler yeni gelenlerde tekrar edilmez.
  const stockIds = new Set(varied(inStock.items).map((item) => item.id));
  // Remi'nin odaları: panelde oda eklenince görünür.
  const homeRooms = (await listRooms(true)).slice(0, 4);
  const newArrivals = varied(newest.items.filter((item) => !shownSellers.has(item.id) && !dealIds.includes(item.id) && !stockIds.has(item.id)));

  const boxItem = boxProduct.items[0];
  const boxVariant = boxItem?.variants.find((variant) => variant.stock > 0) ?? boxItem?.variants[0];

  // Dolabın ana sayfada söyleyeceği önemli konular: gerçek indirim, kampanya ve kargo bilgisi.
  const savings = onSale.items.flatMap((item) => item.variants.filter((v) => v.comparePriceKurus && v.comparePriceKurus > v.priceKurus).map((v) => ({ item, saving: (v.comparePriceKurus as number) - v.priceKurus })));
  const topSaving = savings.sort((a, b) => b.saving - a.saving)[0];
  const freeShipMin = site.shipping.freeMinKurus;
  const mascotHints: MascotHint[] = [
    ...(onSale.total > 0 ? [{ text: `Şu an ${onSale.total} model indirimde.${topSaving ? ` En çok kazandıran ${topSaving.item.name}: ${formatTry(topSaving.saving)} daha ucuz.` : ""}`, href: "/arama?indirim=1", label: "İndirimlere bak" }] : []),
    ...(promo ? [{ text: `${promo.name} devam ediyor${promo.endsAt ? `, ${promo.endsAt.toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "Europe/Istanbul" })} tarihine kadar` : ""}. Sepette kendiliğinden düşer.`, href: "/kampanyalar", label: "Kampanyalar" }] : []),
    ...(storefront.wheel.enabled ? [{ text: "Sol alttaki çarkı üyeler 24 saatte bir çevirebilir, her çeviren bir ödül kazanır." }] : []),
    ...(freeShipMin > 0 ? [{ text: `${formatTry(freeShipMin)} ve üzeri siparişte kargo bedava.` }] : []),
    { text: `${total} modelin hepsi demonte gelir, montaj şemasıyla kendin kurarsın.` },
  ];

  // Arama motoru için mağaza ve site araması: Google sonuçta doğrudan site içi arama kutusu gösterebilir.
  const structured = [
    { "@context": "https://schema.org", "@type": "Organization", name: "Remaks Mobilya", url: siteUrl(), logo: `${siteUrl()}/logo.png` },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Remaks Mobilya",
      url: siteUrl(),
      potentialAction: { "@type": "SearchAction", target: `${siteUrl()}/arama?q={search_term_string}`, "query-input": "required name=search_term_string" },
    },
  ];

  return (
    <>
      <MascotHints hints={mascotHints} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, "\\u003c") }} />
      <HomeSection id="vitrin"><RoomHero title={storefront.hero.title} text={fill(storefront.hero.text) ?? ""} total={total} imagePath={storefront.hero.imagePath} pins={pins} photoProducts={photoProducts} colors={colors} /></HomeSection>

      {(sideBanners.length > 0 || rating || infoBoxes.length > 0) && (
<HomeSection id="ust-kutular">        <div className="wrap mt-2 space-y-2 md:mt-3 md:space-y-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:gap-3 xl:grid-cols-3">
            {sideBanners.map((banner, index) => <PromoBanner key={banner.id} banner={banner} photo={sidePhotos[index]} />)}
            {rating && (
              // Mağaza puanı: tüm onaylı değerlendirmelerden, düşük puanlılar dahil; kaynak açıkça yazar.
              <section aria-label="Müşteri puanı" className="flex flex-col justify-between gap-3 rounded-[20px] bg-[#1c1917] p-4 text-white sm:col-span-2 md:p-6 xl:col-span-1">
                <div className="flex items-center gap-4">
                  <span className="price font-display text-[clamp(44px,3.6vw,72px)] font-semibold leading-none text-[#e0a93b]">{rating.average.toFixed(1).replace(".", ",")}</span>
                  <span>
                    <span className="flex gap-0.5" aria-hidden>
                      {Array.from({ length: 5 }, (_, index) => <Star key={index} className={`size-5 ${index < Math.round(rating.average) ? "fill-[#e0a93b] text-[#e0a93b]" : "text-white/30"}`} />)}
                    </span>
                    <span className="card-title mt-1 block">{rating.count.toLocaleString("tr-TR")} değerlendirme</span>
                    <span className="block text-[14px] text-white/70 md:text-[15px]">Değerlendirenlerin %{rating.fivePercent}&apos;i 5 yıldız verdi</span>
                  </span>
                </div>
                {reviews[0] && (
                  <figure className="rounded-2xl bg-white/8 p-3 md:p-4">
                    <blockquote className="line-clamp-2 text-[15px] leading-snug md:text-[clamp(15px,1vw,18px)]">&ldquo;{reviews[0].comment}&rdquo;</blockquote>
                    <figcaption className="mt-1.5 text-[13px] text-white/65">
                      <Link href={`/urun/${reviews[0].productSlug}`} className="underline-offset-2 hover:underline">{reviews[0].productName}</Link>
                    </figcaption>
                  </figure>
                )}
                <p className="text-[12px] leading-snug text-white/55">
                  {rating.trendyol > 0 ? `${rating.trendyol.toLocaleString("tr-TR")} değerlendirme Trendyol'da Remaks mağazasından alanlara ait. ` : ""}Düşük puanlılar dahil hepsi sayılır.
                </p>
              </section>
            )}
          </div>
          {infoBoxes.length > 0 && <section aria-label="Remaks ile alışveriş"><TrustTiles items={infoBoxes} /></section>}
        </div></HomeSection>
      )}

      {sections.serit && (
<HomeSection id="serit">        <div className="mt-[clamp(32px,3.5vw,64px)] hidden md:block">
          <CategoryMarquee items={leaves.map((leaf) => ({ ...leaf, cover: covers[leaf.id] ?? null }))} />
        </div></HomeSection>
      )}

      <div className="wrap">
        <RecentlyViewed />

        <HomeSection id="kategoriler"><section className="mt-5 md:mt-[clamp(32px,3vw,56px)]" aria-labelledby="kategori">
          <SectionHead id="kategori" title="Ne arıyorsun?" href="/arama" label="Tüm ürünler" />
          <ul className="tile-wall mt-3">
            {leaves.map((leaf, index) => (
              <li key={leaf.id} className="tile">
                <Link href={`/kategori/${leaf.slug}`} className="group absolute inset-0 block">
                  {covers[leaf.id] ? (
                    <>
                      {/* Fotoğraf olduğu gibi, net görünür; yalnızca alttaki yazının arkası koyulaşır. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={imageUrl(covers[leaf.id], true)} alt={`${leaf.name} modelleri`} loading="lazy" className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-105" />
                      <span aria-hidden className="absolute inset-x-0 bottom-0 h-[55%] bg-gradient-to-t from-black/75 via-black/30 to-transparent" />
                    </>
                  ) : (
                    <SceneArt kind={leaf.artKind} color="#C08A4E" />
                  )}
                  <span className={`absolute inset-x-2 bottom-1.5 block md:inset-x-3 md:bottom-2.5 ${covers[leaf.id] ? "text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.4)]" : "text-ink"}`}>
                    <span className="line-clamp-2 block font-display text-[14px] font-semibold leading-tight tracking-tight group-hover:underline md:text-[clamp(15px,1.05vw,20px)]">{leaf.name}</span>
                    {minPrices.has(leaf.id) && (
                      <span className="price hidden text-xs font-medium opacity-85 md:block">{formatTry(minPrices.get(leaf.id) as number)}&apos;den</span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
            <li className="tile bg-brand text-white">
              <Link href="/arama" className="group absolute inset-0 flex flex-col justify-between p-2.5 md:p-3">
                <span className="font-display text-[15px] font-semibold leading-tight tracking-tight group-hover:underline md:text-[clamp(15px,1.05vw,20px)]">{total} modelin hepsi</span>
                <ArrowRight aria-hidden className="size-5 self-end transition-transform group-hover:translate-x-1" />
              </Link>
            </li>
          </ul>
        </section></HomeSection>

        {onSale.items.length > 0 && (
          <HomeSection id="indirim"><section className="mt-6 md:mt-[clamp(32px,3.6vw,72px)]" aria-labelledby="indirim">
            {promo?.endsAt ? (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-accent p-3 text-white md:mb-5 md:rounded-[20px] md:p-5 md:px-8">
                <div>
                  <h2 id="indirim" className="section-title">{promo.name}</h2>
                  {promo.description && <p className="mt-1 text-[15px] opacity-90">{promo.description}</p>}
                </div>
                <Countdown endsAt={promo.endsAt.toISOString()} />
              </div>
            ) : (
              <div className="mb-3"><SectionHead id="indirim" title="İndirimdekiler" href="/arama?indirim=1" /></div>
            )}
            <ProductRail products={varied(onSale.items)} label="İndirimdeki ürünler" />
            {promo?.endsAt && (
              <Link href="/arama?indirim=1" className="btn btn-ghost mt-6 w-full sm:w-auto">Tüm indirimleri gör</Link>
            )}
          </section></HomeSection>
        )}
      </div>

      {sections.duvar && wall.length > 0 && (
        <HomeSection id="duvar"><section aria-labelledby="duvar-baslik" className="band bg-[#2f4238] text-white">
          <div className="wrap">
            <h2 id="duvar-baslik" className="section-title">Duvarını ölç, mobilyanı diz</h2>
            <p className="mt-1 hidden max-w-[60ch] text-[clamp(15px,1.05vw,19px)] text-white/85 md:block">Duvar genişliğini ayarla, rengi seç, ürünleri ekle. Sığıp sığmadığını ve toplam tutarı anında görürsün.</p>
            <div className="mt-3 md:mt-6"><WallBuilder options={wall} /></div>
          </div>
        </section></HomeSection>
      )}

      <div className="wrap">
        {sellers.length > 0 && (
          <HomeSection id="cok-satan"><section className="mt-7 md:mt-[clamp(32px,3.6vw,72px)]" aria-labelledby="cok-satan">
            <SectionHead id="cok-satan" title="Son 90 günün çok satanları" />
            <div className="mt-3 md:mt-5"><ProductRail products={sellers} label="Çok satanlar" ranked /></div>
          </section></HomeSection>
        )}
      </div>

      {/* Kartela en çok modeli olan 10 rengi gösterir: yüzlerce renk varyantı sayfayı taşırmasın. */}
      {sections.kartela && colors.length > 1 && <HomeSection id="kartela"><ColorStrips colors={colors.slice(0, 10)} photos={stripPhotos} /></HomeSection>}

      <div className="wrap">
        <HomeSection id="stokta"><section className="mt-7 md:mt-[clamp(32px,3.6vw,72px)]" aria-labelledby="stokta">
          <SectionHead id="stokta" title="Stokta, hemen kargoda" href="/arama?stok=1" />
          <div className="mt-3 md:mt-5"><ProductRail products={varied(inStock.items)} label="Stoktaki ürünler" /></div>
        </section></HomeSection>
      </div>

      {sections.kutu && boxItem && boxVariant && (
        <HomeSection id="kutu"><section aria-labelledby="kutu-baslik" className="band bg-[#e3cfc0]">
          <div className="wrap">
            <ShelfAssembly product={{ slug: boxItem.slug, name: boxItem.name, priceKurus: boxVariant.priceKurus, colorHex: boxVariant.colorHex, images: boxItem.images, colorName: boxVariant.colorName, artKind: boxItem.artKind }} />
          </div>
        </section></HomeSection>
      )}

      {midBanners.length > 0 && (
        <div className="wrap">
          <HomeSection id="bannerlar"><section className="mt-7 grid gap-3 md:mt-[clamp(32px,3.6vw,72px)] xl:grid-cols-[repeat(auto-fit,minmax(560px,1fr))]" aria-label="Öne çıkanlar">
            {midBanners.map((banner, index) => <PromoBanner key={banner.id} banner={banner} photo={midPhotos[index]} wide />)}
          </section></HomeSection>
        </div>
      )}

      <div className="wrap">
        {newArrivals.length > 0 && (
          <HomeSection id="yeni"><section className="mt-7 md:mt-[clamp(32px,3.6vw,72px)]" aria-labelledby="yeni">
            <SectionHead id="yeni" title="Yeni gelenler" href="/arama?sirala=yeni" />
            <div className="mt-3 md:mt-5"><ProductRail products={newArrivals} label="Yeni gelenler" /></div>
          </section></HomeSection>
        )}
        {homeRooms.length > 0 && (
          <HomeSection id="odalar"><section className="mt-7 md:mt-[clamp(32px,3.6vw,72px)]" aria-labelledby="odalar">
            <SectionHead id="odalar" title="Remi'nin odaları" href="/odalar" />
            <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))] gap-3 md:mt-5 md:gap-4">
              {homeRooms.map((room) => <li key={room.id}><RoomCard room={room} /></li>)}
            </ul>
          </section></HomeSection>
        )}
      </div>

      {sections.bosluk && (
        <HomeSection id="bosluk"><section className="band bg-brand text-white" aria-label="Ölçüne ve bütçene göre bul">
          <div className="wrap grid grid-cols-[minmax(0,1fr)] gap-4 md:gap-8 xl:grid-cols-[minmax(0,2.4fr)_minmax(320px,1fr)]">
            <FitFinder />
            <div>
              <h2 className="card-title">Bütçene göre</h2>
              <ul className="chips-scroll mt-2 md:block md:space-y-2">
                {bands.map((band) => (
                  <li key={band}>
                    <Link href={`/arama?max=${band / 100}&sirala=fiyat-artan`} className="price flex min-h-11 items-center justify-between gap-2 rounded-full bg-white/10 px-4 text-sm font-medium transition-colors hover:bg-white hover:text-ink md:min-h-[52px] md:rounded-2xl md:text-base">
                      {formatTry(band)} ve altı <ArrowRight aria-hidden className="size-4" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section></HomeSection>
      )}

      {reviews.length >= 4 && (
        <HomeSection id="yorumlar"><section className="mt-7 md:mt-[clamp(32px,3.6vw,72px)]" aria-labelledby="yorumlar">
          <div className="wrap">
            <SectionHead id="yorumlar" title="Alanlar ne diyor?" />
          </div>
          {/* Kayan şeritler sayfa kenarına kadar uzanır. */}
          <div className="mt-3 md:mt-5">
            <ReviewMarquee reviews={reviews} />
          </div>
        </section></HomeSection>
      )}

      {sections.bulucu && (
        <HomeSection id="bulucu"><section aria-labelledby="bulucu-baslik" className="band -mb-10 bg-accent-tint md:-mb-16">
          <div className="wrap">
            <FinderQuiz colors={colors.slice(0, 13)} bands={bands} roomPhotos={roomPhotos} />
          </div>
        </section></HomeSection>
      )}
    </>
  );
}
