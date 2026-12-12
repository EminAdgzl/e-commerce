import { and, asc, desc, eq, ilike, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { categories, products, variants } from "@/db/schema";
import { normalizeTr } from "@/lib/text";

export const PRODUCT_TABS: { key: string; label: string; condition: SQL | undefined }[] = [
  { key: "tum", label: "Tüm ürünler", condition: undefined },
  { key: "yayinda", label: "Yayında", condition: eq(products.status, "active") },
  { key: "stoksuz", label: "Stoğu bitenler", condition: and(eq(products.status, "active"), eq(variants.stock, 0)) },
  { key: "taslak", label: "Taslak", condition: eq(products.status, "draft") },
  { key: "arsiv", label: "Arşivde", condition: eq(products.status, "archived") },
];

export type ProductSearch = Record<string, string | string[] | undefined>;

const text = (value: string | string[] | undefined, max = 100) =>
  (Array.isArray(value) ? value[0] : value)?.trim().slice(0, max) ?? "";
const like = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

export async function parseProductSearch(params: ProductSearch) {
  const tab = PRODUCT_TABS.find((t) => t.key === text(params.sekme)) ?? PRODUCT_TABS[0];
  const conditions: (SQL | undefined)[] = [tab.condition];

  const name = text(params.ad);
  if (name) conditions.push(ilike(products.searchText, like(normalizeTr(name))));
  const barcode = text(params.barkod);
  if (barcode) conditions.push(ilike(variants.barcode, like(barcode)));
  const sku = text(params.sku);
  if (sku) conditions.push(ilike(variants.sku, like(sku)));
  const model = text(params.model);
  if (model) conditions.push(ilike(products.modelCode, like(model)));

  const categoryId = Number.parseInt(text(params.kategori), 10);
  if (Number.isSafeInteger(categoryId) && categoryId > 0) {
    // Üst kategori seçilince alt kategorileri de gelir.
    const children = await db.select({ id: categories.id }).from(categories).where(eq(categories.parentId, categoryId));
    conditions.push(inArray(products.categoryId, [categoryId, ...children.map((c) => c.id)]));
  }

  const sort = text(params.sirala);
  const orderBy = {
    "ad": [asc(products.name), asc(variants.sortOrder)],
    "fiyat-artan": [asc(variants.priceKurus), asc(variants.id)],
    "fiyat-azalan": [desc(variants.priceKurus), asc(variants.id)],
    "stok-artan": [asc(variants.stock), asc(variants.id)],
    "stok-azalan": [desc(variants.stock), asc(variants.id)],
  }[sort] ?? [desc(products.createdAt), asc(products.id), asc(variants.sortOrder)];

  const size = Number.parseInt(text(params.adet), 10);
  return {
    tab,
    where: and(...conditions),
    orderBy,
    sort: sort || "yeni",
    perPage: [20, 50, 100].includes(size) ? size : 20,
    page: Math.max(Number.parseInt(text(params.sayfa), 10) || 1, 1),
  };
}

export async function productTabCounts() {
  const counts = await Promise.all(
    PRODUCT_TABS.map(async (tab) => {
      const [{ total }] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .where(tab.condition);
      return [tab.key, total] as const;
    }),
  );
  return new Map(counts);
}
