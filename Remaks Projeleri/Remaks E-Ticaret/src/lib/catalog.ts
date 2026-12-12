import { and, arrayOverlaps, asc, desc, eq, exists, gte, ilike, inArray, isNotNull, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { productBadges, salesScore, viewScore, type ProductBadge } from "./badges";
import { categories, packages, productImages, products, variants } from "@/db/schema";
import type { ProductImageRef } from "./media-url";
import { normalizeTr } from "./text";

export type CardVariant = {
  id: number;
  sku: string;
  colorName: string;
  colorHex: string;
  sizeLabel: string | null;
  priceKurus: number;
  comparePriceKurus: number | null;
  stock: number;
};

export type ProductCardData = {
  id: number;
  name: string;
  slug: string;
  artKind: string;
  stockShipDays: number;
  productionDays: number;
  ratingSum: number;
  ratingCount: number;
  widthCm: number | null;
  depthCm: number | null;
  heightCm: number | null;
  variants: CardVariant[];
  images: ProductImageRef[];
  // Kategorisinde en çok satan / değerlendirilen / ziyaret edilen ise görselin köşesinde etiket.
  badges?: ProductBadge[];
};

export type ListingSort = "onerilen" | "fiyat-artan" | "fiyat-azalan" | "yeni" | "cok-satan" | "cok-degerlendirilen" | "cok-ziyaret";

export type ListingFilters = {
  categoryIds?: number[];
  artKinds?: string[];
  q?: string;
  colors?: string[];
  usageAreas?: string[];
  doorCounts?: number[];
  // Ölçüsü girilmemiş ürün, ölçü filtresinde görünmez: sığıp sığmadığı bilinmiyor.
  minWidthCm?: number;
  maxWidthCm?: number;
  maxDepthCm?: number;
  maxHeightCm?: number;
  minKurus?: number;
  maxKurus?: number;
  inStock?: boolean;
  onSale?: boolean;
  sort?: ListingSort;
  page?: number;
  perPage?: number;
};

const activeVariant = and(eq(variants.productId, products.id), eq(variants.isActive, true));

function baseConditions(f: ListingFilters): SQL | undefined {
  const conditions: (SQL | undefined)[] = [eq(products.status, "active")];
  if (f.categoryIds?.length) conditions.push(inArray(products.categoryId, f.categoryIds));
  if (f.artKinds?.length) conditions.push(inArray(products.artKind, f.artKinds));
  const q = f.q ? normalizeTr(f.q) : "";
  if (q) {
    // Her kelime ürün metninde geçmeli; % ve _ arama karakteri olarak yorumlanmaz.
    for (const word of q.split(" ").slice(0, 8)) {
      const escaped = word.replace(/[\\%_]/g, "\\$&");
      conditions.push(ilike(products.searchText, `%${escaped}%`));
    }
  }
  if (f.usageAreas?.length) conditions.push(arrayOverlaps(products.usageAreas, f.usageAreas));
  if (f.doorCounts?.length) conditions.push(inArray(products.doorCount, f.doorCounts));
  if (f.minWidthCm != null) conditions.push(gte(products.widthCm, f.minWidthCm));
  if (f.maxWidthCm != null) conditions.push(lte(products.widthCm, f.maxWidthCm));
  if (f.maxDepthCm != null) conditions.push(lte(products.depthCm, f.maxDepthCm));
  if (f.maxHeightCm != null) conditions.push(lte(products.heightCm, f.maxHeightCm));
  if (f.colors?.length) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(variants)
          .where(and(activeVariant, inArray(variants.colorName, f.colors))),
      ),
    );
  }
  if (f.onSale) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(variants)
          .where(and(activeVariant, isNotNull(variants.comparePriceKurus))),
      ),
    );
  }
  return and(...conditions);
}

export async function listProducts(filters: ListingFilters) {
  const perPage = filters.perPage ?? 24;
  const page = Math.max(filters.page ?? 1, 1);

  const having: SQL[] = [];
  if (filters.minKurus != null) having.push(sql`min(${variants.priceKurus}) >= ${filters.minKurus}`);
  if (filters.maxKurus != null) having.push(sql`min(${variants.priceKurus}) <= ${filters.maxKurus}`);
  if (filters.inStock) having.push(sql`sum(${variants.stock}) > 0`);

  const matching = db
    .select({
      id: products.id,
      minPrice: sql<number>`min(${variants.priceKurus})`.as("min_price"),
      totalStock: sql<number>`sum(${variants.stock})`.as("total_stock"),
    })
    .from(products)
    .innerJoin(variants, activeVariant)
    .where(baseConditions(filters))
    .groupBy(products.id)
    .having(having.length ? and(...having) : undefined)
    .as("matching");

  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(matching);

  const orderBy = {
    onerilen: [sql`case when ${matching.totalStock} > 0 then 0 else 1 end`, asc(products.name)],
    "fiyat-artan": [asc(matching.minPrice), asc(products.id)],
    "fiyat-azalan": [desc(matching.minPrice), asc(products.id)],
    yeni: [desc(products.createdAt), desc(products.id)],
    "cok-satan": [desc(salesScore(products.id)), desc(products.ratingCount), asc(products.id)],
    "cok-degerlendirilen": [desc(products.ratingCount), asc(products.id)],
    "cok-ziyaret": [desc(viewScore(products.id)), asc(products.id)],
  }[filters.sort ?? "onerilen"];

  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      slug: products.slug,
      artKind: products.artKind,
      stockShipDays: products.stockShipDays,
      productionDays: products.productionDays,
      ratingSum: products.ratingSum,
      ratingCount: products.ratingCount,
      widthCm: products.widthCm,
      depthCm: products.depthCm,
      heightCm: products.heightCm,
    })
    .from(matching)
    .innerJoin(products, eq(products.id, matching.id))
    .orderBy(...orderBy)
    .limit(perPage)
    .offset((page - 1) * perPage);

  return {
    items: await attachVariants(rows),
    total,
    page,
    pageCount: Math.max(Math.ceil(total / perPage), 1),
  };
}

async function attachVariants<T extends { id: number }>(rows: T[]) {
  if (rows.length === 0) return [];
  const all = await db
    .select({
      id: variants.id,
      sku: variants.sku,
      productId: variants.productId,
      colorName: variants.colorName,
      colorHex: variants.colorHex,
      sizeLabel: variants.sizeLabel,
      priceKurus: variants.priceKurus,
      comparePriceKurus: variants.comparePriceKurus,
      stock: variants.stock,
    })
    .from(variants)
    .where(
      and(
        inArray(variants.productId, rows.map((r) => r.id)),
        eq(variants.isActive, true),
      ),
    )
    .orderBy(asc(variants.sortOrder), asc(variants.id));

  const byProduct = new Map<number, CardVariant[]>();
  for (const { productId, ...variant } of all) {
    const list = byProduct.get(productId) ?? [];
    list.push(variant);
    byProduct.set(productId, list);
  }
  const imageRows = await db
    .select({ productId: productImages.productId, path: productImages.path, colorName: productImages.colorName })
    .from(productImages)
    .where(inArray(productImages.productId, rows.map((r) => r.id)))
    .orderBy(asc(productImages.sortOrder));
  const imagesByProduct = new Map<number, ProductImageRef[]>();
  for (const { productId, ...image } of imageRows) {
    imagesByProduct.set(productId, [...(imagesByProduct.get(productId) ?? []), image]);
  }
  const badges = await productBadges();
  return rows.map((row) => ({
    ...row,
    variants: byProduct.get(row.id) ?? [],
    images: imagesByProduct.get(row.id) ?? [],
    badges: badges.get(row.id) ?? [],
  }));
}

/** Filtre panelindeki renk listesi (kumaş kartelası). */
/**
 * Filtre panelindeki renkler: ada göre tekil (aynı ad farklı tonla kayıtlıysa en sık kullanılan ton),
 * en çok ürünü olan renk önce (panelde ilk 10'u açık durur).
 */
export async function listColors(filters: Pick<ListingFilters, "categoryIds" | "q">) {
  const rows = await db
    .select({ name: variants.colorName, hex: sql<string>`mode() within group (order by ${variants.colorHex})`, count: sql<number>`count(distinct ${products.id})::int` })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(variants.isActive, true), baseConditions(filters)))
    .groupBy(variants.colorName)
    .orderBy(desc(sql`count(distinct ${products.id})`), asc(variants.colorName));
  return rows;
}

/** Filtre panelindeki kapak sayıları. */
export async function listDoorCounts(filters: Pick<ListingFilters, "categoryIds" | "q">) {
  const rows = await db
    .selectDistinct({ doorCount: products.doorCount })
    .from(products)
    .where(and(isNotNull(products.doorCount), baseConditions(filters)))
    .orderBy(asc(products.doorCount));
  return rows.flatMap((row) => (row.doorCount === null ? [] : [row.doorCount]));
}

/** Kategori başına yayındaki ürün sayısı. */
export async function getCategoryCounts() {
  const rows = await db
    .select({ categoryId: products.categoryId, count: sql<number>`count(*)::int` })
    .from(products)
    .where(eq(products.status, "active"))
    .groupBy(products.categoryId);
  return new Map(rows.map((row) => [row.categoryId, row.count]));
}

export async function getCategoryTree() {
  const rows = await db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name));
  return rows
    .filter((c) => c.parentId === null)
    .map((parent) => ({ ...parent, children: rows.filter((c) => c.parentId === parent.id) }));
}

export async function getCategoryBySlug(slug: string) {
  const [category] = await db.select().from(categories).where(eq(categories.slug, slug)).limit(1);
  if (!category) return null;
  const children = await db
    .select()
    .from(categories)
    .where(eq(categories.parentId, category.id))
    .orderBy(asc(categories.sortOrder));
  const parent = category.parentId
    ? (await db.select().from(categories).where(eq(categories.id, category.parentId)).limit(1))[0]
    : null;
  return { category, children, parent };
}

export async function getProductBySlug(slug: string) {
  const [row] = await db
    .select({ product: products, categoryName: categories.name, categorySlug: categories.slug })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(products.slug, slug), eq(products.status, "active")))
    .limit(1);
  if (!row) return null;
  const [withVariants] = await attachVariants([row.product]);
  const productPackages = await db
    .select()
    .from(packages)
    .where(eq(packages.productId, row.product.id))
    .orderBy(asc(packages.id));
  return {
    ...withVariants,
    categoryName: row.categoryName,
    categorySlug: row.categorySlug,
    packages: productPackages,
  };
}

/** Verilen sırayla yayındaki ürünlerin kartları. */
export async function listCardsByIds(ids: number[]) {
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      slug: products.slug,
      artKind: products.artKind,
      stockShipDays: products.stockShipDays,
      productionDays: products.productionDays,
      ratingSum: products.ratingSum,
      ratingCount: products.ratingCount,
      widthCm: products.widthCm,
      depthCm: products.depthCm,
      heightCm: products.heightCm,
    })
    .from(products)
    .where(and(inArray(products.id, ids), eq(products.status, "active")));
  const cards = (await attachVariants(rows)).filter((card) => card.variants.length > 0);
  return cards.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

export async function getSimilarProducts(categoryId: number, excludeId: number, limit = 4) {
  const { items } = await listProducts({ categoryIds: [categoryId], perPage: limit + 1 });
  return items.filter((item) => item.id !== excludeId).slice(0, limit);
}
