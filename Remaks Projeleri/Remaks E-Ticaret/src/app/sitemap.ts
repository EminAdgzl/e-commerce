import { eq } from "drizzle-orm";
import type { MetadataRoute } from "next";
import { db } from "@/db";
import { categories, posts, products, rooms } from "@/db/schema";
import { LEGAL_LINKS } from "@/lib/legal-docs";
import { siteUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const [productRows, categoryRows, postRows, roomRows] = await Promise.all([
    db.select({ slug: products.slug, updatedAt: products.updatedAt }).from(products).where(eq(products.status, "active")),
    db.select({ slug: categories.slug }).from(categories),
    db.select({ slug: posts.slug, updatedAt: posts.updatedAt }).from(posts).where(eq(posts.status, "published")),
    db.select({ slug: rooms.slug, updatedAt: rooms.updatedAt }).from(rooms).where(eq(rooms.isActive, true)),
  ]);
  return [
    { url: base },
    ...["/ozel-olcu-raf", "/olcuye-gore", "/hediye-karti", "/toptan", "/kampanyalar", "/hakkimizda", "/iletisim", ...(postRows.length ? ["/rehber"] : []), ...(roomRows.length ? ["/odalar"] : [])].map((path) => ({ url: `${base}${path}` })),
    ...LEGAL_LINKS.map((link) => ({ url: `${base}/yasal/${link.slug}` })),
    ...categoryRows.map((row) => ({ url: `${base}/kategori/${row.slug}` })),
    ...productRows.map((row) => ({ url: `${base}/urun/${row.slug}`, lastModified: row.updatedAt })),
    ...postRows.map((row) => ({ url: `${base}/rehber/${row.slug}`, lastModified: row.updatedAt })),
    ...roomRows.map((row) => ({ url: `${base}/odalar/${row.slug}`, lastModified: row.updatedAt })),
  ];
}
