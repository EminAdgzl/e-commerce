import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { savedCarts } from "@/db/schema";

/** Sepet değişmediyse dokunulmaz: hatırlatma süresi yeniden başlamaz. */
export async function rememberCart(customerId: number, items: { variantId: number; quantity: number }[]) {
  if (items.length === 0) {
    await db.delete(savedCarts).where(eq(savedCarts.customerId, customerId));
    return;
  }
  await db
    .insert(savedCarts)
    .values({ customerId, items })
    .onConflictDoUpdate({
      target: savedCarts.customerId,
      set: { items, updatedAt: new Date(), remindedAt: null },
      setWhere: sql`${savedCarts.items} is distinct from excluded.items`,
    });
}
