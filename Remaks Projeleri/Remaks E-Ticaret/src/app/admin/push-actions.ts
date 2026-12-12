"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { logAudit } from "@/lib/activity";
import { requireAdmin } from "@/lib/auth";
import { broadcastPush, flushPush, pushConfigured } from "@/lib/push";

const schema = z.object({
  title: z.string().trim().min(3, "Başlık yaz.").max(60, "Başlık en fazla 60 karakter."),
  body: z.string().trim().min(5, "Metni yaz.").max(160, "Metin en fazla 160 karakter."),
  url: z.string().trim().regex(/^\/(?!\/)[^\s]{0,200}$/, "Açılacak sayfa site içinde olmalı, / ile başlamalı."),
  membersOnly: z.boolean(),
});

export async function sendPushAction(input: unknown): Promise<{ error: string } | { recipients: number }> {
  const admin = await requireAdmin("promotions");
  if (!pushConfigured()) return { error: "Bildirim anahtarları (.env.local) tanımlı değil." };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Bilgileri kontrol et." };
  const recipients = await broadcastPush({ ...parsed.data, actor: admin.name });
  await logAudit(db, admin.name, "push", null, `Uygulama bildirimi: ${parsed.data.title} (${recipients} cihaz)`);
  // Sinyaller arka planda gider; çok cihaz varsa kalanını görev tamamlar.
  void flushPush(500).catch(() => undefined);
  revalidatePath("/admin/bildirim-gonder");
  return { recipients };
}
