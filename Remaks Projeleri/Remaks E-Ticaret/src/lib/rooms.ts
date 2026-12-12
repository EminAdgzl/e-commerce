// Kombin sayfaları ("Remi'nin odaları"): panelde seçilen ürünlerden hazır oda takımları.
// Not: alt sorgularda dış tablo "rooms"."id" diye açık yazılır; tek tablolu seçimde sütun adı nitelenmez.
import { and, asc, desc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { products, promotions, roomItems, rooms } from "@/db/schema";
import { slugify } from "@/lib/text";

export const MAX_ROOM_ITEMS = 12;

export type CatalogPick = { id: number; name: string; slug: string; image: string | null; priceKurus: number | null };

/** Seçiciler için yayındaki ürünler: ilk fotoğraf ve en düşük fiyatla. */
export async function catalogPickList(): Promise<CatalogPick[]> {
  const { rows } = await db.execute<{ id: number; name: string; slug: string; image: string | null; price: number | null }>(sql`
    select p.id, p.name, p.slug,
      (select i.path from product_images i where i.product_id = p.id order by i.sort_order, i.id limit 1) as image,
      (select min(v.price_kurus)::int from variants v where v.product_id = p.id and v.is_active) as price
    from products p
    where p.status = 'active'
    order by p.name
  `);
  return rows.map((row) => ({ id: row.id, name: row.name, slug: row.slug, image: row.image, priceKurus: row.price }));
}

export const roomSchema = z.object({
  id: z.number().int().positive().nullable(),
  title: z.string().trim().min(3, "Oda adı en az 3 karakter olmalı.").max(80),
  slug: z.string().trim().max(80),
  description: z.string().trim().max(600, "Açıklama en fazla 600 karakter olabilir."),
  coverPath: z.string().regex(/^[a-f0-9]{32}\.webp$/).nullable(),
  promotionId: z.number().int().positive().nullable(),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(999),
  productIds: z.array(z.number().int().positive()).min(2, "Bir odaya en az 2 ürün ekle.").max(MAX_ROOM_ITEMS, `Bir odada en fazla ${MAX_ROOM_ITEMS} ürün olabilir.`),
});
export type RoomInput = z.infer<typeof roomSchema>;

export async function saveRoom(input: RoomInput): Promise<{ error: string } | { id: number }> {
  const slug = slugify(input.slug || input.title).slice(0, 80);
  if (!slug) return { error: "Oda adından adres üretilemedi." };
  const ids = [...new Set(input.productIds)];
  const found = await db.select({ id: products.id }).from(products).where(inArray(products.id, ids));
  if (found.length !== ids.length) return { error: "Seçilen ürünlerden biri silinmiş. Listeyi yenile." };
  try {
    return await db.transaction(async (tx) => {
      const values = { title: input.title, slug, description: input.description, coverPath: input.coverPath, promotionId: input.promotionId, isActive: input.isActive, sortOrder: input.sortOrder, updatedAt: new Date() };
      const [room] = input.id
        ? await tx.update(rooms).set(values).where(eq(rooms.id, input.id)).returning({ id: rooms.id })
        : await tx.insert(rooms).values(values).returning({ id: rooms.id });
      if (!room) throw new Error("Oda bulunamadı");
      await tx.delete(roomItems).where(eq(roomItems.roomId, room.id));
      await tx.insert(roomItems).values(ids.map((productId, index) => ({ roomId: room.id, productId, sortOrder: index })));
      return { id: room.id };
    });
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause;
    if (cause?.code === "23505") return { error: "Bu adresle başka bir oda var. Adresi değiştir." };
    throw error;
  }
}

const livePromotion = (now = new Date()) =>
  and(eq(promotions.isActive, true), or(isNull(promotions.startsAt), lt(promotions.startsAt, now)), or(isNull(promotions.endsAt), gt(promotions.endsAt, now)));

/** Odalar ve özetleri: ürün sayısı, takım fiyatı (her ürünün en düşük fiyatı), kapak. */
export async function listRooms(activeOnly: boolean) {
  const rows = await db
    .select({
      room: rooms,
      count: sql<number>`(select count(*)::int from room_items ri join products p on p.id = ri.product_id where ri.room_id = "rooms"."id" and p.status = 'active')`,
      // Sayfadaki "sepete ekle" ile aynı kural: stoktaki ilk renk, yoksa ilk renk.
      totalKurus: sql<number>`(select coalesce(sum((select v.price_kurus from variants v where v.product_id = ri.product_id and v.is_active order by (v.stock > 0) desc, v.sort_order, v.id limit 1)), 0)::int from room_items ri join products p on p.id = ri.product_id where ri.room_id = "rooms"."id" and p.status = 'active')`,
      // Kartın kolajı için parçaların ilk fotoğrafları (oda sırasıyla).
      pieces: sql<string[] | null>`(select array_agg(x.path order by x.sort_order) from (select ri.sort_order, (select i.path from product_images i where i.product_id = ri.product_id order by i.sort_order, i.id limit 1) as path from room_items ri join products p on p.id = ri.product_id where ri.room_id = "rooms"."id" and p.status = 'active') x where x.path is not null)`,
      fallbackCover: sql<string | null>`(select i.path from room_items ri join product_images i on i.product_id = ri.product_id where ri.room_id = "rooms"."id" order by ri.sort_order, i.sort_order limit 1)`,
      percent: sql<number | null>`(select p.value from promotions p where p.id = "rooms"."promotion_id" and p.is_active and p.discount_type = 'bundle' and (p.starts_at is null or p.starts_at < now()) and (p.ends_at is null or p.ends_at > now()))`,
    })
    .from(rooms)
    .where(activeOnly ? eq(rooms.isActive, true) : undefined)
    .orderBy(asc(rooms.sortOrder), desc(rooms.createdAt));
  return rows
    .map((row) => {
      const cover = row.room.coverPath ?? row.fallbackCover;
      return { ...row.room, count: row.count, totalKurus: row.totalKurus, cover, percent: row.percent, pieces: (row.pieces ?? []).filter((path) => path !== cover) };
    })
    .filter((room) => !activeOnly || room.count >= 2);
}

export async function getRoom(slug: string) {
  const [room] = await db.select().from(rooms).where(and(eq(rooms.slug, slug), eq(rooms.isActive, true))).limit(1);
  if (!room) return null;
  const [items, promotion] = await Promise.all([
    db.select({ productId: roomItems.productId }).from(roomItems).where(eq(roomItems.roomId, room.id)).orderBy(asc(roomItems.sortOrder)),
    room.promotionId
      ? db.select().from(promotions).where(and(eq(promotions.id, room.promotionId), eq(promotions.discountType, "bundle"), livePromotion())).limit(1).then((r) => r[0] ?? null)
      : Promise.resolve(null),
  ]);
  return { room, productIds: items.map((item) => item.productId), promotion };
}

export async function bundlePromotions() {
  return db.select({ id: promotions.id, name: promotions.name, value: promotions.value, isActive: promotions.isActive }).from(promotions).where(eq(promotions.discountType, "bundle")).orderBy(desc(promotions.createdAt));
}
