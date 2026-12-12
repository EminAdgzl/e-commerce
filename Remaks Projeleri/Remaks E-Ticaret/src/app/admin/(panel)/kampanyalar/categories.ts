import { asc } from "drizzle-orm";
import { db } from "@/db";
import { categories } from "@/db/schema";

/** Üst kategori seçilirse alt kategorileri de kapsar. */
export async function allCategoryOptions() {
  const rows = await db.select().from(categories).orderBy(asc(categories.parentId), asc(categories.sortOrder));
  const nameById = new Map(rows.map((row) => [row.id, row.name]));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    parentName: row.parentId ? (nameById.get(row.parentId) ?? null) : null,
  }));
}
