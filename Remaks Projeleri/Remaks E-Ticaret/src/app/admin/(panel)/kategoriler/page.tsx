import { asc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { CategoryManager } from "@/components/admin/category-manager";
import { db } from "@/db";
import { categories, products } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "Kategoriler" };

export default async function CategoriesPage() {
  await requireAdmin("products");
  const rows = await db
    .select({
      id: categories.id,
      name: categories.name,
      slug: categories.slug,
      parentId: categories.parentId,
      artKind: categories.artKind,
      sortOrder: categories.sortOrder,
      count: sql<number>`count(${products.id})::int`,
    })
    .from(categories)
    .leftJoin(products, eq(products.categoryId, categories.id))
    .groupBy(categories.id)
    .orderBy(asc(categories.sortOrder), asc(categories.name));
  return (
    <>
      <h1 className="font-display text-3xl font-semibold">Kategoriler</h1>
      <p className="mt-0.5 mb-5 text-[15px] text-muted">Ana kategoriler sitedeki menüde görünür, alt kategoriler onların içinde listelenir.</p>
      <CategoryManager categories={rows} />
    </>
  );
}
