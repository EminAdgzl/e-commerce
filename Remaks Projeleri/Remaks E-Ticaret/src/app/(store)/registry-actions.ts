"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { registries, registryItems } from "@/db/schema";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { addToRegistry, ensureRegistry, REGISTRY_KINDS } from "@/lib/registry";

/** Ürünü ev listesine ekler; liste yoksa açılır. */
export async function addToRegistryAction(variantId: number, quantity: number): Promise<{ error: string | null; needsLogin?: boolean }> {
  const customer = await getCurrentCustomer();
  if (!customer) return { error: "Listeye eklemek için giriş yap.", needsLogin: true };
  if (!Number.isInteger(variantId) || variantId <= 0) return { error: "Ürün seçilemedi." };
  const result = await addToRegistry(customer.id, variantId, quantity);
  revalidatePath("/hesabim/ev-listem");
  return { error: result.error };
}

const settingsSchema = z.object({
  title: z.string().trim().min(2, "Listeye bir ad ver.").max(80),
  kind: z.enum(Object.keys(REGISTRY_KINDS) as [keyof typeof REGISTRY_KINDS, ...(keyof typeof REGISTRY_KINDS)[]]),
  eventDate: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarihi gün.ay.yıl olarak seç.")]),
  message: z.string().trim().max(400, "Mesaj en fazla 400 karakter olabilir."),
  isPublic: z.boolean(),
});

export type RegistrySettingsState = { error: string | null; done?: boolean };

export async function saveRegistryAction(_: RegistrySettingsState, form: FormData): Promise<RegistrySettingsState> {
  const customer = await getCurrentCustomer();
  if (!customer) return { error: "Giriş yap." };
  const parsed = settingsSchema.safeParse({
    title: form.get("title"),
    kind: form.get("kind"),
    eventDate: form.get("eventDate") ?? "",
    message: form.get("message") ?? "",
    isPublic: form.get("isPublic") === "on",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Bilgileri kontrol et." };
  const registry = await ensureRegistry(customer.id);
  await db
    .update(registries)
    .set({ ...parsed.data, eventDate: parsed.data.eventDate || null, updatedAt: new Date() })
    .where(eq(registries.id, registry.id));
  revalidatePath("/hesabim/ev-listem");
  revalidatePath(`/liste/${registry.token}`);
  return { error: null, done: true };
}

/** Listedeki ürünün adedi, "aldım" işareti ya da silinmesi. Yalnızca listenin sahibi değiştirebilir. */
export async function updateRegistryItemAction(itemId: number, change: { wantedQty?: number; received?: boolean; remove?: boolean }) {
  const customer = await getCurrentCustomer();
  if (!customer) return;
  const registry = await ensureRegistry(customer.id);
  const own = and(eq(registryItems.id, itemId), eq(registryItems.registryId, registry.id));
  if (change.remove) await db.delete(registryItems).where(own);
  else if (change.received !== undefined) {
    const [item] = await db.select({ wanted: registryItems.wantedQty }).from(registryItems).where(own);
    if (item) await db.update(registryItems).set({ purchasedQty: change.received ? item.wanted : 0 }).where(own);
  } else if (change.wantedQty !== undefined) {
    const qty = Math.min(Math.max(Math.trunc(change.wantedQty), 1), 99);
    await db.update(registryItems).set({ wantedQty: qty }).where(own);
  }
  revalidatePath("/hesabim/ev-listem");
  revalidatePath(`/liste/${registry.token}`);
}
