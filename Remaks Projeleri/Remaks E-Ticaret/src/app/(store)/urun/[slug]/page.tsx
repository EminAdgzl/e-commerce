import { BadgePercent, Building2, ChevronDown, ChevronRight, CircleCheck, CirclePlay, Factory, FileText, PackageOpen, ShieldCheck, Truck, Undo2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BuyBox } from "@/components/buy-box";
import { BadgeLine, BadgeStack } from "@/components/product-badges";
import { productBadges } from "@/lib/badges";
import { DimensionDrawing, FitChecker } from "@/components/fit-checker";
import { ProductCouponCard } from "@/components/product-coupon-card";
import { ProductDescription } from "@/components/product-description";
import { ProductTabs } from "@/components/product-tabs";
import { imageAlt, productDescription, productTitle } from "@/lib/seo";
import { MascotHints, MascotOfferSetter, type MascotHint, type MascotOffer } from "@/components/shop-mascot";
import { ProductRail } from "@/components/product-card";
import { QuestionForm, ReviewForm } from "@/components/product-engagement";
import { BundleCard } from "@/components/bundle-card";
import { ReviewBrowser } from "@/components/review-browser";
import { TrackEvent } from "@/components/track-event";
import { RatingStars } from "@/components/rating";
import { CompareButton, FavoriteButton, RecentlyViewed, ViewTracker } from "@/components/store-lists";
import { desiOf } from "@/lib/availability";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { productImages, promotionProducts } from "@/db/schema";
import { RoomPlacer } from "@/components/room-placer";
import { getProductBySlug, getSimilarProducts, listCardsByIds } from "@/lib/catalog";
import { bundleNeed } from "@/lib/promotions/engine";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { boughtTogetherIds, listPublicQuestions, reviewAccess, siteRating } from "@/lib/engagement";
import { listReviewsPage, reviewSummary, reviewTopics } from "@/lib/reviews";
import { imageUrl } from "@/lib/media-url";
import { cartSuggestions, promotionsForProduct } from "@/lib/merchandising";
import { formatTry } from "@/lib/money";
import { buildQuote } from "@/lib/checkout/quote";
import { offeredCoupons } from "@/lib/offered-coupons";
import { followRedirect } from "@/lib/redirects";
import { getSiteSettings, transferDiscountPercent } from "@/lib/settings";
import { siteUrl } from "@/lib/site-url";
import { videoEmbedUrl } from "@/lib/video";
import { productInterest } from "@/lib/interest";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ renk?: string }> };

const shortDate = (date: Date) => date.toLocaleDateString("tr-TR", { dateStyle: "long", timeZone: "Europe/Istanbul" });

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await getProductBySlug((await params).slug);
  if (!product) return { title: "Ürün bulunamadı" };
  // Panelde SEO yazılmadıysa ürünün kendi verisinden: ad, kategori, ölçü, renk, fiyat, stok, puan.
  const site = await getSiteSettings();
  const title = product.seoTitle || productTitle(product);
  const description = product.seoDescription || productDescription(product, site.shipping.freeMinKurus);
  const image = product.images[0];
  return {
    title,
    description,
    alternates: { canonical: `/urun/${product.slug}` },
    openGraph: { type: "website", title, description, images: image ? [{ url: imageUrl(image.path), alt: imageAlt(product.name, image.colorName, product.categoryName) }] : undefined },
  };
}

export default async function ProductPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { renk } = await searchParams;
  const product = await getProductBySlug(slug);
  if (!product || product.variants.length === 0) {
    await followRedirect(`/urun/${slug}`);
    notFound();
  }

  const [badgeMap, ownRating, similar, site, customer, questions, reviews, togetherIds, allPromotions, cutoutRows, interest, topics] = await Promise.all([
    productBadges(),
    siteRating(product.id),
    getSimilarProducts(product.categoryId, product.id),
    getSiteSettings(),
    getCurrentCustomer(),
    listPublicQuestions(product.id),
    Promise.all([reviewSummary(product.id), listReviewsPage(product.id, { page: 1, sort: "yeni", rating: null, photos: false, q: "" })]),
    boughtTogetherIds(product.id),
    promotionsForProduct(product.id, product.categoryId),
    db.select({ path: productImages.path, cutout: productImages.cutout }).from(productImages).where(eq(productImages.productId, product.id)),
    productInterest(product.id),
    reviewTopics(product.id),
  ]);
  const cutouts = new Map(cutoutRows.map((row) => [row.path, row.cutout]));
  // Set indirimi ("Takımı tamamla") ayrı kartta gösterilir; diğer kampanyalar her zamanki kartlarında.
  const promotions = allPromotions.filter((promotion) => promotion.discountType !== "bundle");
  const bundle = allPromotions.find((promotion) => promotion.discountType === "bundle") ?? null;
  const bundleProducts = bundle
    ? await listCardsByIds((await db.select({ id: promotionProducts.productId }).from(promotionProducts).where(eq(promotionProducts.promotionId, bundle.id))).map((row) => row.id))
    : [];
  const firstVariant = product.variants.find((variant) => variant.stock > 0) ?? product.variants[0];
  const buyer = { customerId: customer?.id ?? null, email: customer?.email ?? null };
  const [couponOffers, singleQuote] = await Promise.all([
    offeredCoupons([{ variantId: firstVariant.id, quantity: 1 }], buyer),
    // Sepete bu üründen bir tane konsa otomatik kampanyalar ne kadar düşer: kartta bu tutar yazar.
    promotions.length > 0 ? buildQuote([{ variantId: firstVariant.id, quantity: 1 }], null, buyer) : null,
  ]);
  const promotionSavings = new Map((singleQuote?.applied ?? []).map((applied) => [applied.promotionId, applied.discountKurus]));
  const usableCoupon = couponOffers.find((offer) => !offer.problem);
  const conditionalCoupon = couponOffers.find((offer) => offer.problem);
  const mascotOffer: MascotOffer | null = usableCoupon
    ? { code: usableCoupon.code, text: `Psst! Bu üründe ${usableCoupon.code} kuponu var, ${formatTry(usableCoupon.savingKurus)} kazandırıyor. Kullanmayı unutma!` }
    : promotions[0]
      ? {
          code: null,
          text: (promotionSavings.get(promotions[0].id) ?? 0) > 0
            ? `${promotions[0].name} bu üründe ${formatTry(promotionSavings.get(promotions[0].id) as number)} kazandırıyor. Sepette kendiliğinden düşer.`
            : `Bu üründe kampanya var: ${promotions[0].name}. Sepette kendiliğinden uygulanır.`,
        }
      : conditionalCoupon
        ? { code: null, text: `${conditionalCoupon.code} kuponu da var. ${conditionalCoupon.problem}` }
        : null;
  // Dolabın bu sayfada söyleyeceği önemli konular: hepsi ürünün gerçek verisinden.
  const discounted = product.variants
    .filter((variant) => variant.comparePriceKurus && variant.comparePriceKurus > variant.priceKurus)
    .sort((a, b) => (b.comparePriceKurus as number) - b.priceKurus - ((a.comparePriceKurus as number) - a.priceKurus))[0];
  const cheapest = Math.min(...product.variants.map((variant) => variant.priceKurus));
  const inStock = product.variants.some((variant) => variant.stock > 0);
  const freeShipMin = site.shipping.freeMinKurus;
  const bestFree = site.installments.enabled ? site.installments.rows.filter((row) => row.markupPercent === 0).sort((a, b) => b.months - a.months)[0] : undefined;
  const mascotHints: MascotHint[] = [
    ...(discounted
      ? [{ text: `Bu üründe indirim var: ${formatTry(discounted.comparePriceKurus as number)} yerine ${formatTry(discounted.priceKurus)}${product.variants.length > 1 ? ` (${discounted.colorName})` : ""}. Tam ${formatTry((discounted.comparePriceKurus as number) - discounted.priceKurus)} kazanıyorsun.` }]
      : []),
    ...promotions.flatMap((promotion) => {
      const saving = promotionSavings.get(promotion.id) ?? 0;
      return saving > 0 ? [{ text: `${promotion.name}: bu ürünü sepete koyunca ${formatTry(saving)} daha düşüyor, kod gerekmez.` }] : [];
    }),
    inStock
      ? { text: `Stokta var: ${product.stockShipDays} iş gününde kargoya verilir.` }
      : { text: `Stokta yok ama senin için üretilir: ${product.productionDays} iş gününde kargoya verilir.` },
    ...(freeShipMin > 0
      ? [cheapest >= freeShipMin ? { text: "Bu ürünle kargo bedava, ayrıca ücret ödemezsin." } : { text: `Bu ürüne ${formatTry(freeShipMin - cheapest)} daha eklersen kargo bedava olur.`, href: "/arama", label: "Yanına ürün bak" }]
      : []),
    ...(product.ratingCount > 0 ? [{ text: `${product.ratingCount} değerlendirmede ortalama ${(product.ratingSum / product.ratingCount).toFixed(1).replace(".", ",")} puan almış. Yorumlar aşağıda.` }] : []),
    ...(bestFree ? [{ text: `${bestFree.months} aya kadar vade farksız taksit var: aylık ${formatTry(Math.ceil(cheapest / bestFree.months))}.` }] : []),
  ];
  const together = await listCardsByIds(togetherIds);
  const complements = together.length > 0 ? together : await cartSuggestions([product.variants[0].id], 0, 4);
  const canReview = customer ? (await reviewAccess(customer.id, product.id)) === "ok" : false;
  const embed = videoEmbedUrl(product.videoUrl);
  const fit = product.widthCm && product.depthCm && product.heightCm ? { widthCm: product.widthCm, depthCm: product.depthCm, heightCm: product.heightCm } : null;


  // Cevaplar bu ürünün ve ayarların gerçek değerlerinden gelir.
  const freeMin = site.shipping.freeMinKurus;
  const faqs = [
    {
      q: "Ne zaman kargoya verilir?",
      a: `Stoktaysa ${product.stockShipDays} iş gününde kargoya verilir. Stokta yoksa senin için üretilir ve ${product.productionDays} iş gününde kargoya verilir. Seçtiğin rengin durumu sayfanın üst kısmında yazar.`,
    },
    {
      q: "Kargo ücreti ne kadar?",
      a: `${freeMin > 0 ? `${formatTry(freeMin)} ve üzeri siparişlerde kargo ücretsizdir. Altındaki siparişlerde ` : ""}kargo ücreti ürünün desisine göre hesaplanır ve sepette, ödemeden önce görünür.`,
    },
    ...(product.isFlatPack
      ? [{ q: "Kurulumu zor mu?", a: `Ürün demonte gönderilir, montaj şemasıyla kendin kurarsın.${product.assemblyDocPath ? " Şemayı bu sayfadan indirip önceden inceleyebilirsin." : ""}` }]
      : []),
    { q: "Vazgeçersem iade edebilir miyim?", a: "Teslimden itibaren 14 gün içinde cayma hakkını kullanabilirsin. Talebini hesabındaki siparişin üzerinden açarsın." },
    ...(site.installments.enabled ? [{ q: "Taksit yapılıyor mu?", a: "Evet. Taksit seçeneklerini fiyatın altında görebilirsin. Kesin seçenekler kartına göre ödeme adımında gösterilir." }] : []),
  ];

  const prices = product.variants.map((v) => v.priceKurus);
  const structured = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.seoDescription || product.description.slice(0, 500) || productDescription(product, site.shipping.freeMinKurus),
    sku: product.variants[0].sku,
    image: product.images.slice(0, 5).map((image) => `${siteUrl()}${imageUrl(image.path)}`),
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "TRY",
      lowPrice: (Math.min(...prices) / 100).toFixed(2),
      highPrice: (Math.max(...prices) / 100).toFixed(2),
      offerCount: prices.length,
      // Stokta olmayan ürün üretilip gönderilir, yani her zaman satılabilir.
      availability: "https://schema.org/InStock",
      url: `${siteUrl()}/urun/${product.slug}`,
    },
    brand: { "@type": "Brand", name: "Remaks" },
    // Yalnızca bu sitede yazılan değerlendirmeler: başka siteden aktarılan puan yıldız olarak verilmez.
    ...(ownRating.count > 0
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: (ownRating.sum / ownRating.count).toFixed(1), reviewCount: ownRating.count } }
      : {}),
  };

  // Trendyol'daki gibi taranabilir özellik kutuları: uzun satır listesi yerine.
  const specs = [
    // Ölçüler ayrı ayrı gösterilir: biri girilmemiş olsa da diğerleri kaybolmaz.
    product.widthCm && { label: "Genişlik", value: `${product.widthCm} cm` },
    product.depthCm && { label: "Derinlik", value: `${product.depthCm} cm` },
    product.heightCm && { label: "Yükseklik", value: `${product.heightCm} cm` },
    product.doorCount !== null && { label: "Kapak", value: `${product.doorCount} adet` },
    product.shelfCount !== null && { label: "Raf", value: `${product.shelfCount} adet` },
    product.material && { label: "Malzeme", value: product.material },
    product.usageAreas.length > 0 && { label: "Kullanım alanı", value: product.usageAreas.join(", ") },
    product.isFlatPack && { label: "Kurulum", value: "Demonte gelir, şemayla kurulur" },
    product.packages.length > 0 && {
      label: "Kargo",
      value: `${product.packages.length} koli, ${product.packages.reduce((sum, p) => sum + desiOf(p.widthCm, p.depthCm, p.heightCm, p.weightGrams), 0)} desi`,
    },
  ].filter((spec): spec is { label: string; value: string } => Boolean(spec));

  const colorNames = [...new Set(product.variants.map((variant) => variant.colorName))];
  const sizeLabels = [...new Set(product.variants.flatMap((variant) => (variant.sizeLabel ? [variant.sizeLabel] : [])))];

  // Üstteki maddeler yalnızca kayıtlı değerlerden üretilir, uydurma özellik yazılmaz.
  const highlights = [
    product.material,
    [product.doorCount ? `${product.doorCount} kapak` : "", product.shelfCount ? `${product.shelfCount} raf` : ""].filter(Boolean).join(", "),
    colorNames.length > 1 ? `${colorNames.length} renk seçeneği: ${colorNames.join(", ")}` : "",
    sizeLabels.length > 1 ? `${sizeLabels.length} ölçü seçeneği` : "",
    product.isFlatPack ? "Demonte gelir, montaj şemasıyla kurulur" : "",
    `Stoktaysa ${product.stockShipDays} iş gününde kargoda`,
  ].filter((item): item is string => Boolean(item));

  const details = [
    { label: "Kategori", value: product.categoryName },
    { label: "Stok kodu", value: firstVariant.sku },
    ...specs,
    { label: "Renkler", value: colorNames.join(", ") },
    ...(sizeLabels.length > 0 ? [{ label: "Ölçü seçenekleri", value: sizeLabels.map((size) => `${size} cm`).join(", ") }] : []),
    { label: "Stoktan kargo süresi", value: `${product.stockShipDays} iş günü` },
    { label: "Üretimle kargo süresi", value: `${product.productionDays} iş günü` },
  ];

  return (
    <div className="wrap-product pt-3 pb-24 md:pt-4 md:pb-0">
      <ViewTracker productId={product.id} />
      <MascotOfferSetter offer={mascotOffer} />
      <MascotHints hints={mascotHints} />
      <script
        type="application/ld+json"
        // Metin içindeki "<" kaçırılır: yapısal veri HTML'i bozamaz.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, "\\u003c") }}
      />
      <nav aria-label="Konum" className="mb-2 truncate text-[13px] text-muted md:mb-3">
        <Link href="/" className="hover:underline">Ana sayfa</Link>
        {" / "}
        <Link href={`/kategori/${product.categorySlug}`} className="hover:underline">{product.categoryName}</Link>
        <span className="hidden md:inline">{" / "}<span className="text-ink">{product.name}</span></span>
      </nav>

      <TrackEvent
        event="view_item"
        items={[{ id: product.variants[0].sku, name: product.name, priceKurus: Math.min(...product.variants.map((v) => v.priceKurus)), variant: product.variants[0].colorName }]}
        valueKurus={Math.min(...product.variants.map((v) => v.priceKurus))}
      />
      <BuyBox
        name={product.name}
        artKind={product.artKind}
        variants={product.variants}
        images={product.images}
        stockShipDays={product.stockShipDays}
        productionDays={product.productionDays}
        installments={site.installments}
        transferPercent={transferDiscountPercent(site)}
        initialColor={typeof renk === "string" ? renk.slice(0, 60) : null}
        loyalty={
          site.loyalty.enabled
            ? { earnPercent: site.loyalty.earnPercent, perOrderPoints: site.loyalty.perOrderPoints, earnTiers: site.loyalty.earnTiers, signupPoints: site.loyalty.signupPoints, balanceKurus: customer ? customer.pointsKurus : null }
            : undefined
        }
        dimensions={fit}
        extras={{ productPath: `/urun/${product.slug}` }}
        video={embed}
        interest={interest}
        rating={
          product.ratingCount > 0 ? (
            <a href="#yorumlar" className="hover:underline">
              <RatingStars sum={product.ratingSum} count={product.ratingCount} />
            </a>
          ) : null
        }
        favorite={<FavoriteButton productId={product.id} name={product.name} />}
        badges={<BadgeStack badges={badgeMap.get(product.id)} large />}
        badgeLine={<BadgeLine badges={badgeMap.get(product.id) ?? []} />}
        compare={<CompareButton productId={product.id} label />}
        side={
          <>
            {bundle && bundleProducts.length >= 2 && (
              <BundleCard
                currentId={product.id}
                percent={bundle.value}
                need={bundleNeed({ minQuantity: bundle.minQuantity, productIds: bundleProducts.map((item) => item.id) })}
                endsAt={bundle.endsAt?.toISOString() ?? null}
                items={bundleProducts.map((item) => {
                  const variant = item.variants.find((v) => v.stock > 0) ?? item.variants[0];
                  return { id: item.id, name: item.name, slug: item.slug, variantId: variant.id, priceKurus: variant.priceKurus, image: item.images[0]?.path ?? null, artKind: item.artKind, colorHex: variant.colorHex };
                })}
              />
            )}
            {usableCoupon && <ProductCouponCard code={usableCoupon.code} title={usableCoupon.title} savingKurus={usableCoupon.savingKurus} />}
            {/* Her kampanya kendi kartında; kazanç sepetteki hesapla aynı yerden gelir. */}
            {promotions.slice(0, 3).map((promotion) => {
              const saving = promotionSavings.get(promotion.id) ?? 0;
              const condition =
                promotion.discountType === "buy_x_get_y"
                  ? `${promotion.buyQuantity + promotion.getQuantity} al ${promotion.buyQuantity} öde`
                  : promotion.minCartKurus > 0
                    ? `Sepet ${formatTry(promotion.minCartKurus)} olunca geçerli`
                    : null;
              return (
                <Link key={promotion.id} href="/kampanyalar" className="block rounded-2xl border border-line bg-white p-3 hover:border-accent">
                  <span className="flex items-start gap-2">
                    <BadgePercent aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />
                    <span className="min-w-0 text-[15px] 2xl:text-base leading-snug font-semibold">{promotion.name}</span>
                  </span>
                  {saving > 0 ? (
                    <span className="mt-2 flex items-baseline justify-between gap-2 rounded-xl bg-deal-tint px-2.5 py-2">
                      <span className="text-sm 2xl:text-[15px] font-medium text-deal">Bu üründe kazancın</span>
                      <span className="price font-display text-lg font-bold text-deal">{formatTry(saving)}</span>
                    </span>
                  ) : (
                    condition && <span className="mt-1.5 block text-sm 2xl:text-[15px] font-medium text-stock">{condition}</span>
                  )}
                  <span className="mt-1.5 block text-[13px] text-muted">
                    Sepette kendiliğinden düşer{promotion.endsAt ? `, ${shortDate(promotion.endsAt)} tarihine kadar` : ""}.
                  </span>
                </Link>
              );
            })}
            <ul className="space-y-1.5 rounded-2xl border border-line bg-white p-3 text-sm 2xl:text-[15px]">
              <li className="flex items-center gap-2"><Undo2 aria-hidden className="size-4 shrink-0 text-accent" /> 14 gün cayma hakkı</li>
              <li className="flex items-center gap-2"><ShieldCheck aria-hidden className="size-4 shrink-0 text-accent" /> Kart bilgin bizde saklanmaz</li>
              {product.isFlatPack && <li className="flex items-center gap-2"><PackageOpen aria-hidden className="size-4 shrink-0 text-accent" /> Demonte gelir, kendin kurarsın</li>}
            </ul>
            <Link href={`/toptan?urun=${product.slug}#teklif`} className="group flex items-center gap-3 rounded-2xl border border-line bg-white p-3 hover:border-accent">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-tint text-accent"><Building2 aria-hidden className="size-5" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold leading-snug 2xl:text-base">Toptan mı alacaksın?</span>
                <span className="block text-[13px] text-muted">25 adetten itibaren firmana özel fiyat teklifi al.</span>
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
            </Link>
            {/* Tek bir ölçü bile girilmişse kutu çıkar: eksik ölçü sorulmaz. */}
            {(product.widthCm || product.depthCm || product.heightCm) && (
              <FitChecker dimensions={{ widthCm: product.widthCm, depthCm: product.depthCm, heightCm: product.heightCm }} />
            )}
            {product.images.length > 0 && (
              <RoomPlacer
                name={product.name}
                images={product.images.map((image) => ({ ...image, cutout: cutouts.get(image.path) ?? null }))}
                colorName={null}
                widthCm={product.widthCm}
                heightCm={product.heightCm}
              />
            )}
          </>
        }
      >
        {specs.length > 0 && (
          <dl className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {specs.map((spec) => (
              <div key={spec.label} className="min-w-0 rounded-xl bg-paper px-2.5 py-1.5">
                <dt className="truncate text-[13px] text-muted">{spec.label}</dt>
                <dd className="price mt-0.5 line-clamp-2 text-sm 2xl:text-[15px] font-medium leading-snug">{spec.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {(product.assemblyDocPath || embed) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {product.assemblyDocPath && (
              <a href={`/belge/${product.assemblyDocPath}`} target="_blank" rel="noreferrer" className="btn btn-ghost !min-h-11 text-[15px] 2xl:text-base">
                <FileText aria-hidden className="size-4" /> Montaj şeması
              </a>
            )}
            {embed && (
              <a href="#aciklama" className="btn btn-ghost !min-h-11 text-[15px] 2xl:text-base">
                <CirclePlay aria-hidden className="size-4" /> Ürün videosu
              </a>
            )}
          </div>
        )}
      </BuyBox>

      <ProductTabs
        tabs={[
          {
            id: "aciklama",
            label: "Ürün açıklaması",
            content: (
              <div>
                <div className="min-w-0">
                  {highlights.length > 0 && (
                    <ul className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                      {highlights.map((item) => (
                        <li key={item} className="flex items-center gap-2.5 rounded-xl bg-green-50 px-3 py-2 text-[15px] font-medium">
                          <CircleCheck aria-hidden className="size-5 shrink-0 text-stock" /> {item}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="mt-3"><ProductDescription text={product.description} /></div>
                  {product.usageAreas.length > 0 && (
                    <div className="mt-4">
                      <p className="text-sm font-semibold">Nerede kullanılır?</p>
                      <ul className="mt-1.5 flex flex-wrap gap-1.5">
                        {product.usageAreas.map((area) => (
                          <li key={area}>
                            <Link href={`/arama?alan=${encodeURIComponent(area)}`} className="flex min-h-9 items-center rounded-full bg-paper px-3 text-sm font-medium hover:bg-brand-tint">{area}</Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {embed && (
                    <div className="mt-5">
                      <p className="text-sm font-semibold">Ürün videosu</p>
                      <iframe
                        src={embed}
                        title={`${product.name} videosu`}
                        loading="lazy"
                        allowFullScreen
                        referrerPolicy="strict-origin-when-cross-origin"
                        sandbox="allow-scripts allow-same-origin allow-presentation"
                        className="mt-1.5 aspect-video w-full max-w-2xl rounded-2xl border border-line"
                      />
                    </div>
                  )}
                </div>
              </div>
            ),
          },
          {
            id: "ozellikler",
            label: "Ölçüler ve özellikler",
            content: (
              <div className={`grid grid-cols-[minmax(0,1fr)] gap-6 ${fit ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-8" : ""}`}>
                {fit && (
                  <figure className="overflow-hidden rounded-2xl bg-paper p-3 md:p-4">
                    <DimensionDrawing dimensions={fit} color={product.variants[0].colorHex} className="mx-auto block w-full max-w-[480px]" />
                    <figcaption className="price mt-2 text-center text-[15px] font-medium">Genişlik {fit.widthCm} cm · Derinlik {fit.depthCm} cm · Yükseklik {fit.heightCm} cm</figcaption>
                  </figure>
                )}
                <dl className={`grid content-start gap-x-8 ${fit ? "" : "md:grid-cols-2"}`}>
                  {details.map((row) => (
                    <div key={row.label} className="flex justify-between gap-4 border-b border-line py-2 text-[15px]">
                      <dt className="shrink-0 text-muted">{row.label}</dt>
                      <dd className="price min-w-0 text-right font-semibold">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ),
          },
          {
            id: "kargo",
            half: true,
            label: "Kutu ve kargo",
            content: (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                <div className="min-w-0">
                  <p className="font-semibold">Kargo</p>
                  <p className="mt-0.5 text-sm text-muted">Anlaşmalı kargo firmalarıyla gönderilir. Takip numarası e-postana gelir, kargonun nerede olduğunu sipariş sayfandan izlersin.</p>
                  <ul className="mt-2 space-y-1.5 text-[15px]">
                    <li className="flex items-start gap-2"><Truck aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" /> Stoktaysa {product.stockShipDays} iş gününde kargoya verilir.</li>
                    <li className="flex items-start gap-2"><Factory aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" /> Stokta yoksa üretilir, {product.productionDays} iş gününde kargoya verilir.</li>
                    {freeMin > 0 && <li className="price flex items-start gap-2"><BadgePercent aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" /> {formatTry(freeMin)} ve üzeri siparişlerde kargo bedava.</li>}
                    <li className="flex items-start gap-2"><Undo2 aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" /> Teslimden sonra 14 gün cayma hakkın var.</li>
                  </ul>
                  {product.assemblyDocPath && (
                    <a href={`/belge/${product.assemblyDocPath}`} target="_blank" rel="noreferrer" className="btn btn-ghost mt-3">
                      <FileText aria-hidden className="size-4" /> Montaj şemasını indir
                    </a>
                  )}
                </div>
                {product.packages.length > 0 && (
                  <div className="min-w-0">
                    <p className="font-semibold">Kapına gelecek koliler</p>
                    <ul className="mt-2 space-y-1.5">
                      {product.packages.map((box) => (
                        <li key={box.label} className="price flex items-center justify-between gap-3 rounded-xl bg-paper px-3 py-2 text-sm">
                          <span className="flex items-center gap-2 font-medium"><PackageOpen aria-hidden className="size-4 text-accent" /> {box.label}</span>
                          <span className="text-right text-muted">{box.widthCm} x {box.depthCm} x {box.heightCm} cm, {Math.round(box.weightGrams / 1000)} kg</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ),
          },
          {
            id: "sss",
            half: true,
            label: "Sık sorulanlar",
            content: (
              <div className="divide-y divide-line">
                {faqs.map((faq) => (
                  <details key={faq.q} className="group py-1">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-medium">
                      {faq.q}
                      <ChevronDown aria-hidden className="size-5 shrink-0 transition-transform group-open:rotate-180" />
                    </summary>
                    <p className="pb-2 max-w-[75ch] text-sm text-muted">{faq.a}</p>
                  </details>
                ))}
              </div>
            ),
          },
          {
            id: "yorumlar",
            label: "Değerlendirmeler",
            count: product.ratingCount,
            content: (
              <div className="space-y-4">
                {canReview && <ReviewForm productId={product.id} reward={site.loyalty.enabled ? { base: site.loyalty.reviewPoints, photo: site.loyalty.reviewPhotoPoints } : null} />}
                {product.ratingCount === 0 && reviews[1].total === 0 ? (
                  <p className="text-sm text-muted">Henüz değerlendirme yok. Ürünü teslim alanlar yorum yazabilir.</p>
                ) : (
                  <ReviewBrowser
                    productId={product.id}
                    average={product.ratingCount ? product.ratingSum / product.ratingCount : 0}
                    ratingCount={product.ratingCount}
                    summary={reviews[0]}
                    initial={reviews[1]}
                    topics={topics}
                  />
                )}
              </div>
            ),
          },
          {
            id: "sorular",
            label: "Sorular",
            count: questions.length,
            content: (
              <div>
                <QuestionForm productId={product.id} slug={product.slug} loggedIn={Boolean(customer)} />
                {questions.length > 0 && (
                  <ul className="mt-3 grid gap-2 md:grid-cols-2">
                    {questions.map((question) => (
                      <li key={question.id} className="rounded-2xl border border-line p-3 text-sm">
                        <p className="font-medium">{question.question}</p>
                        <p className="text-xs text-muted">{question.authorName}</p>
                        <p className="mt-1.5 rounded-xl bg-paper p-2.5"><span className="font-medium">Remaks:</span> {question.answer}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ),
          },
        ]}
      />

      {complements.length > 0 && (
        <section className="mt-6" aria-labelledby="birlikte">
          <h2 id="birlikte" className="section-title !text-[clamp(22px,2vw,32px)]">{together.length > 0 ? "Bununla birlikte alınanlar" : "Yanına yakışanlar"}</h2>
          <div className="mt-3"><ProductRail products={complements} label="Yanına yakışan ürünler" /></div>
        </section>
      )}

      {similar.length > 0 && (
        <section className="mt-6" aria-labelledby="benzer">
          <h2 id="benzer" className="section-title !text-[clamp(22px,2vw,32px)]">Bunlara da bakabilirsin</h2>
          <div className="mt-3"><ProductRail products={similar} label="Benzer ürünler" /></div>
        </section>
      )}

      <RecentlyViewed excludeId={product.id} />
    </div>
  );
}
