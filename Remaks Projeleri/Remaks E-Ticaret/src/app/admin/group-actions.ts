"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { customerGroups } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { addMembersByEmail, deleteGroup, removeMember } from "@/lib/customer-groups";

const id = z.number().int().positive().max(2_147_483_647);
const PATH = "/admin/musteri-gruplari";

export async function saveGroupAction(groupId: number | null, name: string, description: string): Promise<string | null> {
  await requireAdmin("customers");
  const parsed = z.object({ name: z.string().trim().min(2, "Grup adı en az 2 karakter olmalı.").max(60), description: z.string().trim().max(300) }).safeParse({ name, description });
  if (!parsed.success) return parsed.error.issues[0].message;
  if (groupId !== null && !id.safeParse(groupId).success) return "Grup bulunamadı.";
  const [taken] = await db.select({ id: customerGroups.id }).from(customerGroups).where(eq(customerGroups.name, parsed.data.name)).limit(1);
  if (taken && taken.id !== groupId) return "Bu adda bir grup zaten var.";
  if (groupId) await db.update(customerGroups).set(parsed.data).where(eq(customerGroups.id, groupId));
  else await db.insert(customerGroups).values(parsed.data);
  revalidatePath(PATH);
  return null;
}

export async function deleteGroupAction(groupId: number): Promise<string | null> {
  await requireAdmin("customers");
  if (!id.safeParse(groupId).success) return "Grup bulunamadı.";
  const error = await deleteGroup(groupId);
  revalidatePath(PATH);
  return error;
}

export async function addMembersAction(groupId: number, text: string) {
  await requireAdmin("customers");
  if (!id.safeParse(groupId).success) return { added: 0, missing: [] as string[] };
  const result = await addMembersByEmail(groupId, text.slice(0, 200_000).split(/[\s,;]+/).slice(0, 5000));
  revalidatePath(PATH);
  revalidatePath("/admin/musteriler");
  return result;
}

export async function removeMemberAction(groupId: number, customerId: number) {
  await requireAdmin("customers");
  if (!id.safeParse(groupId).success || !id.safeParse(customerId).success) return;
  await removeMember(groupId, customerId);
  revalidatePath(PATH);
  revalidatePath("/admin/musteriler");
}
