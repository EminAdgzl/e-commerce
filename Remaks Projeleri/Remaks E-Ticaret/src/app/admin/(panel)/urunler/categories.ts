import { asc } from "drizzle-orm";
import { db } from "@/db";
import { categories } from "@/db/schema";

export async function getCategoryOptions() {
  const rows = await db.select().from(categories).orderBy(asc(categories.sortOrder));
  const nameById = new Map(rows.map((row) => [row.id, row.name]));
  return rows
    .filter((row) => row.parentId !== null)
    .map((row) => ({
      id: row.id,
      name: row.name,
      parentName: row.parentId ? (nameById.get(row.parentId) ?? null) : null,
    }));
}
