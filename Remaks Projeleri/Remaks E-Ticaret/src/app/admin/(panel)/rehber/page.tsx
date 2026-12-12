import { desc } from "drizzle-orm";
import { BookOpen, ExternalLink, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db";
import { posts } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { imageUrl } from "@/lib/media-url";

export const metadata: Metadata = { title: "Rehber yazıları" };

export default async function PostsAdminPage() {
  await requireAdmin("content");
  const rows = await db.select({ id: posts.id, title: posts.title, slug: posts.slug, status: posts.status, coverPath: posts.coverPath, publishedAt: posts.publishedAt, updatedAt: posts.updatedAt }).from(posts).orderBy(desc(posts.updatedAt));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Rehber yazıları</h1>
          <p className="mt-0.5 max-w-[75ch] text-[15px] text-muted">&quot;Küçük antre nasıl düzenlenir&quot; gibi yazılar Google&apos;dan ücretsiz ziyaretçi getirir. Yazının içine ürün kartı koyabilirsin; okuyan doğrudan sepete ekler.</p>
        </div>
        <div className="flex gap-2">
          <a href="/rehber" target="_blank" rel="noreferrer" className="btn btn-ghost min-h-11"><ExternalLink aria-hidden className="size-4" /> Sitedeki sayfa</a>
          <Link href="/admin/rehber/yeni" className="btn btn-primary min-h-11"><Plus aria-hidden className="size-4" /> Yeni yazı</Link>
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-white p-10 text-center">
          <BookOpen aria-hidden className="mx-auto size-10 text-accent" />
          <p className="mt-2 text-lg font-semibold">Henüz yazı yok</p>
          <p className="mt-1 text-[15px] text-muted">İlk yazını ekle; sitede &quot;Rehber&quot; bölümü ilk yazı yayınlanınca görünür.</p>
        </div>
      ) : (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-white">
          {rows.map((row) => (
            <li key={row.id}>
              <Link href={`/admin/rehber/${row.id}`} className="flex items-center gap-4 p-3 hover:bg-paper">
                <span className="block h-14 w-24 shrink-0 overflow-hidden rounded-lg bg-paper">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {row.coverPath && <img src={imageUrl(row.coverPath, true)} alt="" className="size-full object-cover" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-1 font-semibold">{row.title}</span>
                  <span className="text-[13px] text-muted">/rehber/{row.slug} · {row.updatedAt.toLocaleDateString("tr-TR", { dateStyle: "medium", timeZone: "Europe/Istanbul" })}</span>
                </span>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${row.status === "published" ? "bg-green-50 text-stock" : "bg-paper text-muted"}`}>{row.status === "published" ? "Yayında" : "Taslak"}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
