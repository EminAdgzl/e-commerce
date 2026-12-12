// Rehber (blog): yayındaki yazılar ve paneldeki düzenleme.
import { and, desc, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { posts, products } from "@/db/schema";
import { listCardsByIds } from "@/lib/catalog";
import { slugify } from "@/lib/text";

export const postSchema = z.object({
  id: z.number().int().positive().nullable(),
  title: z.string().trim().min(5, "Başlık en az 5 karakter olmalı.").max(140),
  slug: z.string().trim().max(120),
  excerpt: z.string().trim().max(300, "Özet en fazla 300 karakter olabilir."),
  body: z.string().max(60_000, "Yazı çok uzun."),
  coverPath: z.string().regex(/^[a-f0-9]{32}\.webp$/).nullable(),
  status: z.enum(["draft", "published"]),
  seoTitle: z.string().trim().max(70),
  seoDescription: z.string().trim().max(170),
});
export type PostInput = z.infer<typeof postSchema>;

export async function savePost(input: PostInput): Promise<{ error: string } | { id: number; slug: string }> {
  const slug = slugify(input.slug || input.title).slice(0, 120);
  if (!slug) return { error: "Başlıktan adres üretilemedi." };
  if (input.status === "published" && input.body.trim().length < 200) return { error: "Yayınlamak için yazı en az birkaç paragraf olmalı (200 karakter)." };
  const values = {
    title: input.title,
    slug,
    excerpt: input.excerpt,
    body: input.body,
    coverPath: input.coverPath,
    status: input.status,
    seoTitle: input.seoTitle || null,
    seoDescription: input.seoDescription || null,
    updatedAt: new Date(),
  };
  try {
    if (input.id) {
      const [current] = await db.select({ publishedAt: posts.publishedAt }).from(posts).where(eq(posts.id, input.id));
      if (!current) return { error: "Yazı bulunamadı." };
      // İlk yayın tarihi korunur; taslağa alıp yeniden yayınlamak tarihi değiştirmez.
      const publishedAt = input.status === "published" ? (current.publishedAt ?? new Date()) : current.publishedAt;
      await db.update(posts).set({ ...values, publishedAt }).where(eq(posts.id, input.id));
      return { id: input.id, slug };
    }
    const [created] = await db.insert(posts).values({ ...values, publishedAt: input.status === "published" ? new Date() : null }).returning({ id: posts.id });
    return { id: created.id, slug };
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code === "23505") return { error: "Bu adresle başka bir yazı var. Adresi değiştir." };
    throw error;
  }
}

const published = () => and(eq(posts.status, "published"), isNotNull(posts.publishedAt), lte(posts.publishedAt, new Date()));

export async function listPublishedPosts(limit = 60) {
  return db
    .select({ id: posts.id, slug: posts.slug, title: posts.title, excerpt: posts.excerpt, coverPath: posts.coverPath, publishedAt: posts.publishedAt, words: sql<number>`array_length(regexp_split_to_array(trim(${posts.body}), '\\s+'), 1)` })
    .from(posts)
    .where(published())
    .orderBy(desc(posts.publishedAt))
    .limit(limit);
}

export async function getPublishedPost(slug: string) {
  const [post] = await db.select().from(posts).where(and(eq(posts.slug, slug), published())).limit(1);
  return post ?? null;
}

/** Yazıdaki ürün kartları: adrese göre. */
export async function productsForSlugs(slugs: string[]) {
  if (!slugs.length) return new Map();
  const rows = await db.select({ id: products.id, slug: products.slug }).from(products).where(inArray(products.slug, slugs));
  const cards = await listCardsByIds(rows.map((row) => row.id));
  return new Map(cards.map((card) => [card.slug, card]));
}

export async function hasPublishedPosts() {
  const [row] = await db.select({ id: posts.id }).from(posts).where(published()).limit(1);
  return Boolean(row);
}
