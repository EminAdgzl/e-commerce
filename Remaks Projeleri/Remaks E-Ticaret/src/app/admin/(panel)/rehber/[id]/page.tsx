import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PostEditor } from "@/components/admin/post-editor";
import { db } from "@/db";
import { posts } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { catalogPickList } from "@/lib/rooms";

export const metadata: Metadata = { title: "Rehber yazısı" };

export default async function PostEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin("content");
  const { id } = await params;
  const postId = id === "yeni" ? null : Number.parseInt(id, 10);
  const [post] = postId ? await db.select().from(posts).where(eq(posts.id, postId)).limit(1) : [null];
  if (postId && !post) notFound();
  const catalog = await catalogPickList();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-3xl font-semibold">{post ? "Yazıyı düzenle" : "Yeni yazı"}</h1>
        <Link href="/admin/rehber" className="btn btn-ghost min-h-11">Tüm yazılar</Link>
      </div>
      <PostEditor
        catalog={catalog}
        initial={{
          id: post?.id ?? null,
          title: post?.title ?? "",
          slug: post?.slug ?? "",
          excerpt: post?.excerpt ?? "",
          body: post?.body ?? "",
          coverPath: post?.coverPath ?? null,
          status: post?.status ?? "draft",
          seoTitle: post?.seoTitle ?? "",
          seoDescription: post?.seoDescription ?? "",
        }}
      />
    </div>
  );
}
