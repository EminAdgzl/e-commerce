// Ölçüye göre arama: yazılan boşluğa sığan ürünler, boşluğu en iyi dolduran önce gelir.
import { and, eq, exists, isNotNull, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { categories, products, variants } from "@/db/schema";

export type FitSpace = { w: number | null; d: number | null; h: number | null };
export type FitResult = { id: number; categoryId: number; score: number; spare: { w: number | null; d: number | null; h: number | null } };

const DIMS = [
  { key: "w", column: products.widthCm },
  { key: "d", column: products.depthCm },
  { key: "h", column: products.heightCm },
] as const;

export function parseSpace(params: Record<string, string | string[] | undefined>): FitSpace {
  const cm = (value: string | string[] | undefined) => {
    const parsed = Number.parseInt(Array.isArray(value) ? (value[0] ?? "") : (value ?? ""), 10);
    return Number.isInteger(parsed) && parsed > 0 && parsed <= 1000 ? parsed : null;
  };
  // Ana sayfadaki kutu arama sayfasının adlarıyla (genislik-max) gönderir; ikisi de kabul edilir.
  return {
    w: cm(params.genislik ?? params["genislik-max"]),
    d: cm(params.derinlik ?? params["derinlik-max"]),
    h: cm(params.yukseklik ?? params["yukseklik-max"]),
  };
}

/**
 * Doluluk puanı: her ölçüde ürünün boşluğun ne kadarını kapladığının ortalaması (0-1).
 * 1'e yakın olan boşluğu israf etmeden doldurur; çok küçük ürünler alta düşer.
 */
export function fitScore(product: { widthCm: number | null; depthCm: number | null; heightCm: number | null }, space: FitSpace) {
  const values = { w: product.widthCm, d: product.depthCm, h: product.heightCm };
  const ratios: number[] = [];
  const spare: FitResult["spare"] = { w: null, d: null, h: null };
  for (const key of ["w", "d", "h"] as const) {
    const limit = space[key];
    const size = values[key];
    if (limit === null || size === null) continue;
    if (size > limit) return null;
    spare[key] = limit - size;
    ratios.push(size / limit);
  }
  if (!ratios.length) return null;
  return { score: ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length, spare };
}

/** Sığan ürünler. Ölçüsü girilmemiş ürün listelenmez: sığıp sığmadığı bilinmiyor. */
export async function findFitting(space: FitSpace): Promise<FitResult[]> {
  const conditions: (SQL | undefined)[] = [
    eq(products.status, "active"),
    exists(db.select({ one: sql`1` }).from(variants).where(and(eq(variants.productId, products.id), eq(variants.isActive, true)))),
  ];
  for (const { key, column } of DIMS) {
    const limit = space[key];
    if (limit !== null) conditions.push(isNotNull(column), lte(column, limit));
  }
  if (conditions.length === 2) return [];
  const rows = await db
    .select({ id: products.id, categoryId: products.categoryId, widthCm: products.widthCm, depthCm: products.depthCm, heightCm: products.heightCm })
    .from(products)
    .where(and(...conditions));
  return rows
    .flatMap((row) => {
      const fit = fitScore(row, space);
      return fit ? [{ id: row.id, categoryId: row.categoryId, ...fit }] : [];
    })
    .sort((a, b) => b.score - a.score || a.id - b.id);
}

/** Sonuçların ana kategorilere dağılımı (filtre çipleri için). */
export async function topCategoriesOf(results: FitResult[]) {
  const all = await db.select({ id: categories.id, parentId: categories.parentId, name: categories.name, slug: categories.slug }).from(categories);
  const rootOf = (id: number) => {
    let current = all.find((cat) => cat.id === id);
    while (current?.parentId) current = all.find((cat) => cat.id === current!.parentId);
    return current;
  };
  const counts = new Map<number, { id: number; name: string; slug: string; count: number }>();
  for (const result of results) {
    const root = rootOf(result.categoryId);
    if (!root) continue;
    const entry = counts.get(root.id) ?? { id: root.id, name: root.name, slug: root.slug, count: 0 };
    entry.count += 1;
    counts.set(root.id, entry);
  }
  return { roots: [...counts.values()].sort((a, b) => b.count - a.count), rootOf };
}
