"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { rooms } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { roomSchema, saveRoom } from "@/lib/rooms";

export async function saveRoomAction(input: unknown): Promise<{ error: string } | { id: number }> {
  await requireAdmin("promotions");
  const parsed = roomSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Bilgileri kontrol et." };
  const result = await saveRoom(parsed.data);
  revalidatePath("/odalar", "layout");
  revalidatePath("/admin/odalar");
  return result;
}

export async function deleteRoomAction(id: number) {
  await requireAdmin("promotions");
  await db.delete(rooms).where(eq(rooms.id, id));
  revalidatePath("/odalar", "layout");
  revalidatePath("/admin/odalar");
}
