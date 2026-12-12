"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { posts } from "@/db/schema";
import { logAudit } from "@/lib/activity";
import { requireAdmin } from "@/lib/auth";
import { postSchema, savePost } from "@/lib/posts";

export async function savePostAction(input: unknown): Promise<{ error: string } | { id: number; slug: string }> {
  const admin = await requireAdmin("content");
  const parsed = postSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Bilgileri kontrol et." };
  const result = await savePost(parsed.data);
  if ("id" in result) await logAudit(db, admin.name, "post", result.id, `Rehber yazısı kaydedildi (${parsed.data.status === "published" ? "yayında" : "taslak"})`);
  revalidatePath("/rehber", "layout");
  revalidatePath("/admin/rehber");
  revalidatePath("/sitemap.xml");
  return result;
}

export async function deletePostAction(id: number) {
  const admin = await requireAdmin("content");
  await db.delete(posts).where(eq(posts.id, id));
  await logAudit(db, admin.name, "post", id, "Rehber yazısı silindi");
  revalidatePath("/rehber", "layout");
  revalidatePath("/admin/rehber");
}
