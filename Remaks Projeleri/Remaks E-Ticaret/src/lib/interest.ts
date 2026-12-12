import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { productDailyCarts, productDailyViews, searchTerms } from "@/db/schema";

const isoDay = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(date);

/** Aramayı tek biçime getirir: küçük harf, tek boşluk, en fazla 40 harf. Kısa ya da kod gibi olanlar sayılmaz. */
export function normalizeSearchTerm(raw: string) {
  const term = raw.toLocaleLowerCase("tr").replace(/\s+/g, " ").trim().slice(0, 40);
  if (term.length < 2 || !/\p{L}/u.test(term)) return null;
  return term;
}

/** Sonuç getiren bir aramayı sayar. */
export async function recordSearch(raw: string) {
  const term = normalizeSearchTerm(raw);
  if (!term) return;
  await db
    .insert(searchTerms)
    .values({ term, searches: 1 })
    .onConflictDoUpdate({ target: searchTerms.term, set: { searches: sql`${searchTerms.searches} + 1`, lastAt: sql`now()` } });
}

// Popüler sayılmak için en az bu kadar arama: tek tük denemeler listeye girmez.
export const POPULAR_MIN = 3;

/** Son 60 günde en çok aranan ve sonuç getiren kelimeler. */
export async function popularSearches(limit = 8) {
  const rows = await db
    .select({ term: searchTerms.term })
    .from(searchTerms)
    .where(and(gte(searchTerms.searches, POPULAR_MIN), gte(searchTerms.lastAt, sql`now() - interval '60 days'`)))
    .orderBy(desc(searchTerms.searches), searchTerms.term)
    .limit(limit);
  return rows.map((row) => row.term);
}

/** Ürünün bugünkü sepete eklenme sayısını bir artırır. */
export async function recordCartAdd(productId: number) {
  const day = isoDay(new Date());
  await db
    .insert(productDailyCarts)
    .values({ productId, day, adds: 1 })
    .onConflictDoUpdate({ target: [productDailyCarts.productId, productDailyCarts.day], set: { adds: sql`${productDailyCarts.adds} + 1` } });
}

// Bu sayıların altında bilgi gösterilmez: "1 kez sepete eklendi" güven vermez, tersine çalışır.
export const INTEREST_MIN_ADDS = 3;
export const INTEREST_MIN_VIEWS = 10;

/** Ürün sayfasındaki ilgi bilgisi: dün ve bugün sepete eklenme, bugün görüntülenme (gerçek sayılar). */
export async function productInterest(productId: number) {
  const today = isoDay(new Date());
  const yesterday = isoDay(new Date(Date.now() - 24 * 60 * 60 * 1000));
  const [carts, views] = await Promise.all([
    db
      .select({ adds: sql<number>`coalesce(sum(${productDailyCarts.adds}), 0)::int` })
      .from(productDailyCarts)
      .where(and(eq(productDailyCarts.productId, productId), inArray(productDailyCarts.day, [today, yesterday]))),
    db
      .select({ views: productDailyViews.views })
      .from(productDailyViews)
      .where(and(eq(productDailyViews.productId, productId), eq(productDailyViews.day, today))),
  ]);
  const adds = carts[0]?.adds ?? 0;
  const viewsToday = views[0]?.views ?? 0;
  return { adds: adds >= INTEREST_MIN_ADDS ? adds : 0, views: viewsToday >= INTEREST_MIN_VIEWS ? viewsToday : 0 };
}
