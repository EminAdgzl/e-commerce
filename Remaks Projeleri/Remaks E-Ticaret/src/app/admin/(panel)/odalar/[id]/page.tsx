import { asc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RoomEditor } from "@/components/admin/room-editor";
import { db } from "@/db";
import { roomItems, rooms } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { bundlePromotions, catalogPickList } from "@/lib/rooms";

export const metadata: Metadata = { title: "Oda düzenle" };

export default async function RoomEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin("promotions");
  const { id } = await params;
  const roomId = id === "yeni" ? null : Number.parseInt(id, 10);
  const [room] = roomId ? await db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1) : [null];
  if (roomId && !room) notFound();
  const [items, catalog, bundles] = await Promise.all([
    room ? db.select({ productId: roomItems.productId }).from(roomItems).where(eq(roomItems.roomId, room.id)).orderBy(asc(roomItems.sortOrder)) : Promise.resolve([]),
    catalogPickList(),
    bundlePromotions(),
  ]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-3xl font-semibold">{room ? room.title : "Yeni oda"}</h1>
        <div className="flex gap-2">
          {room && <a href={`/odalar/${room.slug}`} target="_blank" rel="noreferrer" className="btn btn-ghost min-h-11">Sitede gör</a>}
          <Link href="/admin/odalar" className="btn btn-ghost min-h-11">Tüm odalar</Link>
        </div>
      </div>
      <RoomEditor
        catalog={catalog}
        bundles={bundles}
        initial={{
          id: room?.id ?? null,
          title: room?.title ?? "",
          slug: room?.slug ?? "",
          description: room?.description ?? "",
          coverPath: room?.coverPath ?? null,
          promotionId: room?.promotionId ?? null,
          isActive: room?.isActive ?? true,
          sortOrder: room?.sortOrder ?? 0,
          productIds: items.map((item) => item.productId),
        }}
      />
    </div>
  );
}
