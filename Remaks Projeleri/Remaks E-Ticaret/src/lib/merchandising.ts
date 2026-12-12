// Vitrin sorguları. Gösterilen her sayı gerçek veriden gelir; veri yoksa bölüm hiç çıkmaz.
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { categories, orderItems, orders, productImages, productReviews, products, promotionCategories, promotionProducts, variants } from "@/db/schema";
import { getCategoryTree, listCardsByIds, listProducts, type ProductCardData } from "./catalog";
import { listLivePromotions } from "./promotions/load";
import { normalizeTr } from "./text";
import type { WallOption } from "./wall";

const CLOSED_ORDERS = ["pending_payment", "payment_failed", "expired", "cancelled"] as const;

/** Kategori başına yayındaki en düşük fiyat. */
export async function categoryMinPrices() {
  const rows = await db
    .select({ categoryId: products.categoryId, price: sql<number>`min(${variants.priceKurus})::int` })
    .from(products)
    .innerJoin(variants, and(eq(variants.productId, products.id), eq(variants.isActive, true)))
    .where(eq(products.status, "active"))
    .groupBy(products.categoryId);
  return new Map(rows.map((row) => [row.categoryId, row.price]));
}

/** Kartela: yayındaki her renkte kaç model var, en düşük fiyat ne. */
export async function colorCounts() {
  return db
    .select({
      name: variants.colorName,
      hex: sql<string>`min(${variants.colorHex})`,
      count: sql<number>`count(distinct ${products.id})::int`,
      minKurus: sql<number>`min(${variants.priceKurus})::int`,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(variants.isActive, true), eq(products.status, "active")))
    .groupBy(variants.colorName)
    .orderBy(desc(sql`count(distinct ${products.id})`), asc(variants.colorName));
}

/**
 * Kategori kapakları: kategoriyi en iyi anlatan ürünün ana fotoğrafı. Kategori ortalamasının çok
 * altındaki fiyatlı ilanlar (ölçüye özel sipariş, bilgi kartı gibi) kapak olmaz; en çok fotoğrafı olan
 * ürün seçilir, çünkü tam çekimi yapılmış ürün odur. Fotoğrafı olmayan kategori çizimle kalır.
 */
export async function categoryCovers(): Promise<Record<number, string>> {
  const { rows } = await db.execute<{ category_id: number; path: string }>(sql`
    with listed as (
      select p.id, p.category_id, min(v.price_kurus) as price,
        (select count(*) from product_images i where i.product_id = p.id) as images
      from products p
      join variants v on v.product_id = p.id and v.is_active
      where p.status = 'active'
      group by p.id
    ),
    typical as (
      select category_id, percentile_cont(0.5) within group (order by price) as median from listed group by category_id
    )
    select distinct on (l.category_id) l.category_id,
      (select i.path from product_images i where i.product_id = l.id order by i.sort_order, i.id limit 1) as path
    from listed l
    join typical t on t.category_id = l.category_id
    where l.images > 0
    order by l.category_id, (l.price >= t.median * 0.35) desc, l.images desc, l.id
  `);
  return Object.fromEntries(rows.map((row) => [row.category_id, row.path]));
}

/**
 * Oda kapakları ("3 soruda bulalım"): o odaya en özgü ürünün ana fotoğrafı. Az odaya atanmış ürün
 * önce gelir (Banyo için çok amaçlı dolap değil, çamaşır makinesi dolabı), sonra en çok fotoğraflı olan.
 * Bir fotoğraf iki odada kullanılmaz.
 */
export async function areaCovers(): Promise<Record<string, string>> {
  const { rows } = await db.execute<{ area: string; path: string }>(sql`
    select a.area, i.path
    from products p
    cross join lateral unnest(p.usage_areas) as a(area)
    join lateral (select path from product_images where product_id = p.id order by sort_order, id limit 1) i on true
    where p.status = 'active'
    order by a.area, cardinality(p.usage_areas), (select count(*) from product_images x where x.product_id = p.id) desc, p.id
  `);
  const covers: Record<string, string> = {};
  const used = new Set<string>();
  for (const row of rows) {
    if (covers[row.area] || used.has(row.path)) continue;
    covers[row.area] = row.path;
    used.add(row.path);
  }
  return covers;
}

/** Kartela: her rengin gerçek fotoğrafı. O renge bağlı fotoğraf, yoksa tek renkli ürünün ana fotoğrafı. */
export async function colorPhotos(): Promise<Record<string, string>> {
  const { rows } = await db.execute<{ color: string; path: string }>(sql`
    select distinct on (v.color_name) v.color_name as color, i.path
    from variants v
    join products p on p.id = v.product_id and p.status = 'active'
    join product_images i on i.product_id = p.id and (i.color_name = v.color_name or i.color_name is null)
    where v.is_active
    order by v.color_name, (i.color_name is not null) desc, (select count(*) from product_images x where x.product_id = p.id) desc, i.sort_order, i.id
  `);
  return Object.fromEntries(rows.map((row) => [row.color, row.path]));
}

/** "Kutudan çıkar, kendin kur" bölümü: ölçüye göre kesilen raf ürünü; yoksa fotoğraflı ilk raf. */
export async function customShelfProduct() {
  const { rows } = await db.execute<{ id: number }>(sql`
    select p.id from products p
    where p.status = 'active' and exists (select 1 from variants v where v.product_id = p.id and v.is_active)
      and ((p.name ilike any (array['%ölçü%', '%ÖLÇÜ%', '%Ölçü%']) and p.name ilike any (array['%raf%', '%RAF%'])) or p.art_kind = 'shelf')
    order by (p.name ilike any (array['%ölçü%', '%ÖLÇÜ%', '%Ölçü%'])) desc, (select count(*) from variants v where v.product_id = p.id) desc,
      (select count(*) from product_images i where i.product_id = p.id) desc, p.id
    limit 1
  `);
  const [item] = await listCardsByIds(rows.map((row) => row.id));
  return item ?? null;
}

/** Ana görsele kendiliğinden gelen ürünler: fotoğrafı olan, her tipten bir tane, en çok satan önce. */
export async function heroProducts(limit = 3) {
  const { rows } = await db.execute<{ id: number }>(sql`
    select id from (
      select distinct on (p.art_kind) p.id,
        coalesce((select sum(oi.quantity) from order_items oi join variants v on v.id = oi.variant_id where v.product_id = p.id), 0) as sold
      from products p
      where p.status = 'active'
        and exists (select 1 from product_images i where i.product_id = p.id)
        and exists (select 1 from variants v where v.product_id = p.id and v.is_active)
      order by p.art_kind, sold desc, p.id
    ) picked
    order by sold desc, id
    limit ${limit}
  `);
  return listCardsByIds(rows.map((row) => row.id));
}

/** Bu ürüne gerçekten uygulanan herkese açık otomatik kampanyalar. */
export async function promotionsForProduct(productId: number, categoryId: number) {
  const live = await listLivePromotions();
  if (live.length === 0) return [];
  const ids = live.map((promotion) => promotion.id);
  const [cats, prods, [category]] = await Promise.all([
    db.select().from(promotionCategories).where(inArray(promotionCategories.promotionId, ids)),
    db.select().from(promotionProducts).where(inArray(promotionProducts.promotionId, ids)),
    db.select({ parentId: categories.parentId }).from(categories).where(eq(categories.id, categoryId)),
  ]);
  const ownCategories = [categoryId, ...(category?.parentId ? [category.parentId] : [])];
  return live.filter((promotion) => {
    if (promotion.appliesTo === "categories") return cats.some((row) => row.promotionId === promotion.id && ownCategories.includes(row.categoryId));
    if (promotion.appliesTo === "products") return prods.some((row) => row.promotionId === promotion.id && row.productId === productId);
    return true;
  });
}

/**
 * Duvar kurucu: her kategori ve renkte bir model. Tip, ürünün kategorisidir (Ahşap Kitaplık, TV Ünitesi...).
 * Ölçüsü ve fotoğrafı olmayan, ölçü seçenekli ürünler giremez. En çok değerlendirilen, sonra en uygun fiyatlı
 * model seçilir; liste de bu sırayla döner ki "renk fark etmez" seçiminde ilk eşleşen en iyisi olsun.
 */
export async function wallOptions(): Promise<WallOption[]> {
  const { rows } = await db.execute<{
    variant_id: number; slug: string; product_name: string; kind: string; kind_label: string; width_cm: number; height_cm: number;
    color_name: string; color_hex: string; price_kurus: number; image_path: string; rank: number;
  }>(sql`
    select * from (
      select distinct on (c.slug, v.color_name)
        v.id as variant_id, p.slug, p.name as product_name, c.slug as kind, c.name as kind_label, p.width_cm, p.height_cm,
        v.color_name, v.color_hex, v.price_kurus, p.rating_count as rank,
        (select i.path from product_images i where i.product_id = p.id and (i.color_name = v.color_name or i.color_name is null)
          order by i.color_name is null, i.sort_order, i.id limit 1) as image_path
      from variants v
      join products p on p.id = v.product_id and p.status = 'active'
      join categories c on c.id = p.category_id
      where v.is_active and v.size_label is null and p.width_cm is not null and p.height_cm is not null
        and exists (select 1 from product_images i where i.product_id = p.id)
      order by c.slug, v.color_name, p.rating_count desc, v.price_kurus, v.id
    ) picked
    where image_path is not null
    order by rank desc, price_kurus
  `);
  return rows.map((row) => ({
    variantId: row.variant_id,
    slug: row.slug,
    productName: row.product_name,
    artKind: row.kind,
    kindLabel: row.kind_label,
    widthCm: row.width_cm,
    heightCm: row.height_cm,
    colorName: row.color_name,
    colorHex: row.color_hex,
    priceKurus: row.price_kurus,
    imagePath: row.image_path,
  }));
}

/** Bütçe kısayolları: katalogdaki fiyat dağılımına göre, 500 TL'ye yuvarlı. */
export async function priceBands() {
  const [row] = await db
    .select({
      low: sql<number | null>`percentile_cont(0.25) within group (order by ${variants.priceKurus})`,
      mid: sql<number | null>`percentile_cont(0.5) within group (order by ${variants.priceKurus})`,
      high: sql<number | null>`percentile_cont(0.75) within group (order by ${variants.priceKurus})`,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(variants.isActive, true), eq(products.status, "active")));
  const round = (value: number | null) => (value === null ? 0 : Math.max(Math.round(Number(value) / 50_000) * 50_000, 50_000));
  return [...new Set([round(row?.low ?? null), round(row?.mid ?? null), round(row?.high ?? null)])].filter(Boolean);
}

/** Son 90 günde en çok satanlar. Hiç satış yoksa boş döner. */
export async function bestSellers(limit = 4) {
  const since = new Date(Date.now() - 90 * 86_400_000);
  const rows = await db
    .select({ id: variants.productId, sold: sql<number>`sum(${orderItems.quantity})::int` })
    .from(orderItems)
    .innerJoin(variants, eq(variants.id, orderItems.variantId))
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(gte(orders.createdAt, since), notInArray(orders.status, [...CLOSED_ORDERS])))
    .groupBy(variants.productId)
    .orderBy(desc(sql`sum(${orderItems.quantity})`), asc(variants.productId))
    .limit(limit);
  return listCardsByIds(rows.map((row) => row.id));
}

/** Mağazanın genel puanı: yayındaki ürünlerin tüm onaylı değerlendirmeleri (düşük puanlılar dahil), kaynağa göre sayılarıyla. */
export async function storeRating() {
  const [row] = await db
    .select({
      sum: sql<number>`coalesce(sum(${productReviews.rating}), 0)::int`,
      count: sql<number>`count(*)::int`,
      trendyol: sql<number>`count(*) filter (where ${productReviews.source} = 'trendyol')::int`,
      five: sql<number>`count(*) filter (where ${productReviews.rating} = 5)::int`,
    })
    .from(productReviews)
    .innerJoin(products, eq(products.id, productReviews.productId))
    .where(and(eq(productReviews.status, "approved"), eq(products.status, "active")));
  return row && row.count > 0 ? { average: row.sum / row.count, count: row.count, trendyol: row.trendyol, fivePercent: Math.round((row.five / row.count) * 100) } : null;
}

/** Onaylı, yüksek puanlı, yazılı yorumlar. */
/**
 * "Alanlar ne diyor?" havuzu: her ürün için bir yorum, rastgele seçilir. Sayfa her açılışta farklı
 * kişilerin farklı ürünlere yazdıklarını gösterir. Yalnızca 4-5 yıldızlı, okunabilir uzunlukta yorumlar.
 */
export async function featuredReviews(limit = 3) {
  const { rows } = await db.execute<{
    id: number;
    rating: number;
    comment: string;
    authorName: string;
    source: "site" | "trendyol";
    productName: string;
    productSlug: string;
    productId: number;
    artKind: string;
    image: string | null;
    createdAt: string;
  }>(sql`
    select * from (
      select distinct on (r.product_id)
        r.id, r.rating, r.comment, r.author_name as "authorName", r.source, r.created_at as "createdAt",
        p.name as "productName", p.slug as "productSlug", p.id as "productId", p.art_kind as "artKind",
        (select i.path from product_images i where i.product_id = p.id order by i.sort_order, i.id limit 1) as image
      from product_reviews r
      join products p on p.id = r.product_id
      where r.status = 'approved' and r.rating >= 4 and p.status = 'active'
        and length(r.comment) between 40 and 280
      order by r.product_id, random()
    ) picked
    order by random()
    limit ${limit}
  `);
  return rows;
}

/** Bitişi en yakın herkese açık kampanya; geri sayım yalnızca gerçek bitiş tarihine bakar. */
export async function nextEndingPromotion() {
  const live = await listLivePromotions();
  return (
    live
      .filter((promotion) => promotion.endsAt)
      .sort((a, b) => (a.endsAt as Date).getTime() - (b.endsAt as Date).getTime())[0] ?? null
  );
}

/** Sıra korunur: her ürün tipinden listedeki ilk ürün (fiyata göre sıralıysa en uygunu) alınır. */
const onePerKind = <T extends { artKind: string }>(items: T[], limit: number) => {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(item.artKind) && seen.add(item.artKind)).slice(0, limit);
};

/**
 * Sepete önerilenler: önce gerçekten birlikte alınanlar, sonra kargo barajını geçirecek
 * en uygun fiyatlı ürünler. Sepette olan ürün tipi tekrar önerilmez.
 */
export async function cartSuggestions(variantIds: number[], needKurus: number, limit = 3): Promise<ProductCardData[]> {
  const inCart = variantIds.length
    ? await db
        .selectDistinct({ productId: variants.productId, artKind: products.artKind })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .where(inArray(variants.id, variantIds))
    : [];
  const productIds = inCart.map((row) => row.productId);
  const kinds = new Set(inCart.map((row) => row.artKind));

  let together: number[] = [];
  if (productIds.length) {
    const own = db
      .select({ orderId: orderItems.orderId })
      .from(orderItems)
      .innerJoin(variants, eq(variants.id, orderItems.variantId))
      .where(inArray(variants.productId, productIds));
    const rows = await db
      .select({ id: variants.productId })
      .from(orderItems)
      .innerJoin(variants, eq(variants.id, orderItems.variantId))
      .where(and(inArray(orderItems.orderId, own), notInArray(variants.productId, productIds)))
      .groupBy(variants.productId)
      .orderBy(desc(sql`count(distinct ${orderItems.orderId})`))
      .limit(limit);
    together = rows.map((row) => row.id);
  }

  const picked = await listCardsByIds(together);
  if (picked.length >= limit) return picked.slice(0, limit);

  const { items } = await listProducts({ inStock: true, minKurus: needKurus > 0 ? needKurus : undefined, sort: "fiyat-artan", perPage: 48 });
  const rest = items.filter((item) => !productIds.includes(item.id) && !kinds.has(item.artKind) && !picked.some((p) => p.id === item.id));
  return [...picked, ...onePerKind(rest, limit - picked.length)];
}

export type SearchSuggestion = {
  categories: { name: string; slug: string }[];
  products: { id: number; name: string; slug: string; artKind: string; colorHex: string; priceKurus: number; imagePath: string | null }[];
  total: number;
};

export async function searchSuggestions(rawQuery: string): Promise<SearchSuggestion> {
  const query = normalizeTr(rawQuery);
  if (query.length < 2) return { categories: [], products: [], total: 0 };
  const [tree, result] = await Promise.all([getCategoryTree(), listProducts({ q: rawQuery, perPage: 5 })]);
  return {
    categories: tree
      .flatMap((parent) => [parent, ...parent.children])
      .filter((category) => normalizeTr(category.name).includes(query))
      .slice(0, 3)
      .map(({ name, slug }) => ({ name, slug })),
    products: result.items.map((item) => ({
      id: item.id,
      name: item.name,
      slug: item.slug,
      artKind: item.artKind,
      colorHex: item.variants[0]?.colorHex ?? "#c08a4e",
      priceKurus: Math.min(...item.variants.map((variant) => variant.priceKurus)),
      imagePath: item.images[0]?.path ?? null,
    })),
    total: result.total,
  };
}

export type ShowcaseLabel = "En çok satan" | "En çok ziyaret edilen" | "En çok değerlendirilen";

/**
 * Vitrin havuzu: son 90 günün en çok satanları, son 30 günün en çok ziyaret edilenleri ve en çok
 * değerlendirilenleri. Yalnızca fotoğraflı, yayındaki ürünler; bir ürün havuzda bir kez (ilk etiketiyle) yer alır.
 */
export async function showcasePool(perGroup = 6) {
  const since90 = new Date(Date.now() - 90 * 86_400_000);
  const since30 = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const { rows } = await db.execute<{ id: number; grp: number; rank: number }>(sql`
    with eligible as (
      select p.id from products p
      where p.status = 'active'
        and exists (select 1 from product_images i where i.product_id = p.id)
        and exists (select 1 from variants v where v.product_id = p.id and v.is_active)
    ),
    sold as (
      select v.product_id as id, sum(oi.quantity) as score
      from order_items oi join variants v on v.id = oi.variant_id join orders o on o.id = oi.order_id
      where o.created_at >= ${since90} and o.status not in ('pending_payment', 'payment_failed', 'expired', 'cancelled')
      group by v.product_id
    ),
    viewed as (
      select product_id as id, sum(views) as score from product_daily_views where day >= ${since30} group by product_id
    ),
    rated as (
      select id, rating_count as score from products where rating_count > 0
    ),
    ranked as (
      select id, 0 as grp, row_number() over (order by score desc, id) as rank from sold where id in (select id from eligible)
      union all
      select id, 1, row_number() over (order by score desc, id) from viewed where id in (select id from eligible)
      union all
      select id, 2, row_number() over (order by score desc, id) from rated where id in (select id from eligible)
    )
    select id, grp, rank::int from ranked where rank <= ${perGroup} order by rank, grp
  `);
  const labels: ShowcaseLabel[] = ["En çok satan", "En çok ziyaret edilen", "En çok değerlendirilen"];
  const labelOf = new Map<number, ShowcaseLabel>();
  for (const row of rows) if (!labelOf.has(row.id)) labelOf.set(row.id, labels[row.grp]);
  const cards = await listCardsByIds([...labelOf.keys()]);
  return cards.map((card) => ({ ...card, label: labelOf.get(card.id) as ShowcaseLabel }));
}
