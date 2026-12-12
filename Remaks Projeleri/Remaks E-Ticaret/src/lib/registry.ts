// "Ev kuruyorum" listesi: müşteri ihtiyaç listesini oluşturur, bağlantıyı paylaşır; yakınları listeden alır
// ya da hediye kartıyla cüzdanına para yükler. Listeden alınanlar ödeme alınınca "alındı" sayılır.
import { randomBytes } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { customers, giftCards, orderItems, products, registries, registryItems, variants } from "@/db/schema";
import { queueEmail } from "@/lib/mail";
import { siteUrl } from "@/lib/site-url";

type Tx = NodePgDatabase<typeof schema>;

export const REGISTRY_KINDS = {
  ev: "Yeni ev",
  dugun: "Düğün / nişan",
  ogrenci: "Öğrenci evi / yurt",
  bebek: "Bebek odası",
  diger: "Diğer",
} as const;
export type RegistryKind = keyof typeof REGISTRY_KINDS;
export const REGISTRY_CART_KEY = "remaks-liste";
export const MAX_REGISTRY_ITEMS = 60;

export const registryUrl = (token: string) => `/liste/${token}`;

export async function registryOf(customerId: number) {
  const [row] = await db.select().from(registries).where(eq(registries.customerId, customerId)).limit(1);
  return row ?? null;
}

/** Müşterinin listesi yoksa açılır. Başlık ilk açılışta adından üretilir, sonra değiştirilebilir. */
export async function ensureRegistry(customerId: number) {
  const existing = await registryOf(customerId);
  if (existing) return existing;
  const [owner] = await db.select({ firstName: customers.firstName }).from(customers).where(eq(customers.id, customerId));
  const [created] = await db
    .insert(registries)
    .values({ customerId, token: randomBytes(9).toString("base64url"), title: `${owner?.firstName ?? "Benim"} evi` })
    .onConflictDoNothing({ target: registries.customerId })
    .returning();
  return created ?? (await registryOf(customerId))!;
}

export async function addToRegistry(customerId: number, variantId: number, quantity: number) {
  const [variant] = await db
    .select({ id: variants.id, productId: variants.productId })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(variants.id, variantId), eq(variants.isActive, true), eq(products.status, "active")))
    .limit(1);
  if (!variant) return { error: "Bu ürün artık satışta değil." };
  const registry = await ensureRegistry(customerId);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(registryItems).where(eq(registryItems.registryId, registry.id));
  if (n >= MAX_REGISTRY_ITEMS) return { error: `Listede en fazla ${MAX_REGISTRY_ITEMS} ürün olabilir.` };
  const qty = Math.min(Math.max(Math.trunc(quantity) || 1, 1), 99);
  await db
    .insert(registryItems)
    .values({ registryId: registry.id, productId: variant.productId, variantId: variant.id, wantedQty: qty })
    .onConflictDoUpdate({ target: [registryItems.registryId, registryItems.variantId], set: { wantedQty: sql`least(${registryItems.wantedQty} + ${qty}, 99)` } });
  await db.update(registries).set({ updatedAt: new Date() }).where(eq(registries.id, registry.id));
  return { error: null, token: registry.token };
}

/** Liste ve ürünleri: kart verisi + istenen/alınan adet. */
export async function registryItemsOf(registryId: number) {
  return db
    .select({
      id: registryItems.id,
      productId: registryItems.productId,
      variantId: registryItems.variantId,
      wantedQty: registryItems.wantedQty,
      purchasedQty: registryItems.purchasedQty,
      name: products.name,
      slug: products.slug,
      artKind: products.artKind,
      status: products.status,
      colorName: variants.colorName,
      colorHex: variants.colorHex,
      sizeLabel: variants.sizeLabel,
      priceKurus: variants.priceKurus,
      comparePriceKurus: variants.comparePriceKurus,
      stock: variants.stock,
      isActive: variants.isActive,
      image: sql<string | null>`(select i.path from product_images i where i.product_id = ${products.id} and (i.color_name = ${variants.colorName} or i.color_name is null) order by (i.color_name is null), i.sort_order limit 1)`,
    })
    .from(registryItems)
    .innerJoin(products, eq(products.id, registryItems.productId))
    .innerJoin(variants, eq(variants.id, registryItems.variantId))
    .where(eq(registryItems.registryId, registryId))
    .orderBy(sql`${registryItems.purchasedQty} >= ${registryItems.wantedQty}`, asc(registryItems.createdAt));
}

export async function publicRegistry(token: string) {
  const [row] = await db
    .select({ registry: registries, firstName: customers.firstName, lastName: customers.lastName })
    .from(registries)
    .innerJoin(customers, eq(customers.id, registries.customerId))
    .where(eq(registries.token, token))
    .limit(1);
  if (!row || !row.registry.isPublic) return null;
  const [items, [funds]] = await Promise.all([
    registryItemsOf(row.registry.id),
    db
      .select({ total: sql<number>`coalesce(sum(${giftCards.amountKurus}), 0)::int`, count: sql<number>`count(*)::int` })
      .from(giftCards)
      .where(and(eq(giftCards.registryId, row.registry.id), inArray(giftCards.status, ["paid", "redeemed"]))),
  ]);
  return { ...row.registry, ownerName: `${row.firstName} ${row.lastName.charAt(0)}.`, items, giftFundKurus: funds.total, giftFundCount: funds.count };
}

/** Sipariş ekranında gönderilen liste anahtarını doğrular: liste açık olmalı, sahibi kendisi olmamalı. */
export async function registryIdForOrder(tx: Pick<Tx, "select">, token: string | null | undefined, customerId: number | null) {
  if (!token) return null;
  const [row] = await tx.select({ id: registries.id, customerId: registries.customerId, isPublic: registries.isPublic }).from(registries).where(eq(registries.token, token)).limit(1);
  if (!row?.isPublic || row.customerId === customerId) return null;
  return row.id;
}

/**
 * Ödeme alınınca: siparişteki ürünler listede varsa "alındı" sayısı artar (istenen adedi geçmez)
 * ve liste sahibine e-posta gider. Aynı ödeme iki kez işlenmez (çağıran ödeme kilidini tutar).
 */
export async function markRegistryPurchases(tx: Tx, order: { id: number; number: string; registryId: number | null; fullName: string }) {
  if (!order.registryId) return;
  const items = await tx.select({ variantId: orderItems.variantId, quantity: orderItems.quantity, name: orderItems.productName }).from(orderItems).where(eq(orderItems.orderId, order.id));
  const bought: string[] = [];
  for (const item of items) {
    if (!item.variantId) continue;
    const [updated] = await tx
      .update(registryItems)
      .set({ purchasedQty: sql`least(${registryItems.purchasedQty} + ${item.quantity}, ${registryItems.wantedQty})` })
      .where(and(eq(registryItems.registryId, order.registryId), eq(registryItems.variantId, item.variantId), sql`${registryItems.purchasedQty} < ${registryItems.wantedQty}`))
      .returning({ id: registryItems.id });
    if (updated) bought.push(item.name);
  }
  if (!bought.length) return;
  const [owner] = await tx
    .select({ email: customers.email, firstName: customers.firstName })
    .from(registries)
    .innerJoin(customers, eq(customers.id, registries.customerId))
    .where(eq(registries.id, order.registryId));
  if (!owner) return;
  const giver = order.fullName.split(/\s+/)[0] ?? "Bir yakının";
  await queueEmail(
    tx,
    `registry-bought:${order.id}`,
    owner.email,
    `${giver} ev listenden hediye aldı`,
    `Merhaba ${owner.firstName},\n\n${giver} ev listenden şunları aldı:\n${bought.map((name) => `- ${name}`).join("\n")}\n\nListende "alındı" olarak işaretlendi; aynı ürünü başkası almasın diye.\n\nListen: ${siteUrl()}/hesabim/ev-listem`,
  );
}

export const registryTotals = (items: { wantedQty: number; purchasedQty: number; priceKurus: number }[]) => ({
  wanted: items.reduce((sum, item) => sum + item.wantedQty, 0),
  purchased: items.reduce((sum, item) => sum + Math.min(item.purchasedQty, item.wantedQty), 0),
  remainingKurus: items.reduce((sum, item) => sum + Math.max(item.wantedQty - item.purchasedQty, 0) * item.priceKurus, 0),
});

export const formatRegistryDate = (value: string | null) =>
  value ? new Date(`${value}T12:00:00Z`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" }) : null;
