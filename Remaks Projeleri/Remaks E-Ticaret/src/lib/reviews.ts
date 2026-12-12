import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { productReviews } from "@/db/schema";

export const REVIEWS_PER_PAGE = 25;
export const REVIEW_SORTS = ["yeni", "eski", "yuksek", "dusuk", "fotografli"] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number];

export type ReviewQuery = { page: number; sort: ReviewSort; rating: number | null; photos: boolean; q: string };

/** Vitrinde gösterilen alanlar: müşteri ve sipariş kimliği dışarı verilmez. */
export type PublicReview = {
  id: number;
  authorName: string;
  rating: number;
  comment: string;
  images: string[];
  reply: string | null;
  source: "site" | "trendyol";
  createdAt: string;
};

const approved = (productId: number) => and(eq(productReviews.productId, productId), eq(productReviews.status, "approved"));

/** Puan dağılımı (tüm onaylı puanlar, yazısızlar dahil: ortalamayla tutarlı) ve yazılı/fotoğraflı yorum sayıları. */
export async function reviewSummary(productId: number) {
  const [rows, [counts]] = await Promise.all([
    db.select({ rating: productReviews.rating, n: sql<number>`count(*)::int` }).from(productReviews).where(approved(productId)).groupBy(productReviews.rating),
    db
      .select({
        written: sql<number>`count(*) filter (where ${productReviews.comment} <> '')::int`,
        photos: sql<number>`count(*) filter (where ${productReviews.comment} <> '' and cardinality(${productReviews.images}) > 0)::int`,
        trendyol: sql<number>`count(*) filter (where ${productReviews.source} = 'trendyol')::int`,
      })
      .from(productReviews)
      .where(approved(productId)),
  ]);
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const row of rows) distribution[row.rating as 1 | 2 | 3 | 4 | 5] = row.n;
  return { distribution, written: counts?.written ?? 0, photos: counts?.photos ?? 0, trendyol: counts?.trendyol ?? 0 };
}

export type ReviewSummary = Awaited<ReturnType<typeof reviewSummary>>;

/** Yazılı yorumlar, 25'li sayfalar halinde; puan, fotoğraf ve kelimeyle süzülür. */
export async function listReviewsPage(productId: number, query: ReviewQuery) {
  const conditions: SQL[] = [approved(productId) as SQL, sql`${productReviews.comment} <> ''`];
  if (query.rating) conditions.push(eq(productReviews.rating, query.rating));
  if (query.photos) conditions.push(sql`cardinality(${productReviews.images}) > 0`);
  const q = query.q.trim().slice(0, 60);
  if (q) {
    const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    conditions.push(sql`${productReviews.comment} ilike ${pattern}`);
  }
  const where = and(...conditions);
  const order =
    query.sort === "eski"
      ? [asc(productReviews.createdAt), asc(productReviews.id)]
      : query.sort === "yuksek"
        ? [desc(productReviews.rating), desc(productReviews.createdAt)]
        : query.sort === "dusuk"
          ? [asc(productReviews.rating), desc(productReviews.createdAt)]
          : query.sort === "fotografli"
            ? [desc(sql`cardinality(${productReviews.images}) > 0`), desc(productReviews.createdAt)]
            : [desc(productReviews.createdAt), desc(productReviews.id)];

  const [[{ total }], rows] = await Promise.all([
    db.select({ total: sql<number>`count(*)::int` }).from(productReviews).where(where),
    db
      .select({
        id: productReviews.id,
        authorName: productReviews.authorName,
        rating: productReviews.rating,
        comment: productReviews.comment,
        images: productReviews.images,
        reply: productReviews.reply,
        source: productReviews.source,
        createdAt: productReviews.createdAt,
      })
      .from(productReviews)
      .where(where)
      .orderBy(...order)
      .limit(REVIEWS_PER_PAGE)
      .offset((Math.max(query.page, 1) - 1) * REVIEWS_PER_PAGE),
  ]);
  const pages = Math.max(Math.ceil(total / REVIEWS_PER_PAGE), 1);
  const items: PublicReview[] = rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  return { items, total, page: Math.min(Math.max(query.page, 1), pages), pages };
}

export type ReviewPage = Awaited<ReturnType<typeof listReviewsPage>>;

// Yorumlarda en sık geçen konular: etiket, yorumlarda aranan kelimeyle aynıdır (tıklanınca o yorumlar süzülür).
export const REVIEW_TOPICS = [
  { label: "Sağlam", word: "sağlam" },
  { label: "Kaliteli", word: "kalite" },
  { label: "Kurulumu kolay", word: "kolay" },
  { label: "Montaj", word: "montaj" },
  { label: "Hızlı kargo", word: "hızlı" },
  { label: "Paketleme", word: "paket" },
  { label: "Fiyat/performans", word: "fiyat" },
  { label: "Şık duruyor", word: "şık" },
  { label: "Görseldeki gibi", word: "görseldeki" },
  { label: "Renk", word: "renk" },
] as const;

/** Yorum özet etiketleri: kelimenin geçtiği yazılı yorum sayısı; en az 2 yorumda geçenler, çoktan aza. */
export async function reviewTopics(productId: number) {
  const [row] = await db
    .select(
      Object.fromEntries(
        REVIEW_TOPICS.map((topic, index) => [`t${index}`, sql<number>`count(*) filter (where ${productReviews.comment} ilike ${`%${topic.word}%`})::int`]),
      ),
    )
    .from(productReviews)
    .where(approved(productId));
  return REVIEW_TOPICS.map((topic, index) => ({ ...topic, count: Number((row as Record<string, number> | undefined)?.[`t${index}`] ?? 0) }))
    .filter((topic) => topic.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
}

export type ReviewTopic = Awaited<ReturnType<typeof reviewTopics>>[number];
