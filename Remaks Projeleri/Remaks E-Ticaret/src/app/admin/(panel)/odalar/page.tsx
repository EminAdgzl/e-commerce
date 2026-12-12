import { ExternalLink, Plus, Sofa } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { imageUrl } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import { listRooms } from "@/lib/rooms";

export const metadata: Metadata = { title: "Kombin odalar" };

export default async function RoomsAdminPage() {
  await requireAdmin("promotions");
  const rooms = await listRooms(false);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Kombin odalar</h1>
          <p className="mt-0.5 max-w-[75ch] text-[15px] text-muted">Ürünlerinden hazır oda takımları kur (öğrenci odası, küçük antre...). Müşteri tek tıkla hepsini sepete ekler; takım indirimi bağlarsan indirimli fiyat da yazar.</p>
        </div>
        <div className="flex gap-2">
          <a href="/odalar" target="_blank" rel="noreferrer" className="btn btn-ghost min-h-11"><ExternalLink aria-hidden className="size-4" /> Sitedeki sayfa</a>
          <Link href="/admin/odalar/yeni" className="btn btn-primary min-h-11"><Plus aria-hidden className="size-4" /> Yeni oda</Link>
        </div>
      </div>
      {rooms.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-white p-10 text-center">
          <Sofa aria-hidden className="mx-auto size-10 text-accent" />
          <p className="mt-2 text-lg font-semibold">Henüz oda yok</p>
          <p className="mt-1 text-[15px] text-muted">İlk odanı kur; sitede &quot;Remi&apos;nin odaları&quot; bölümü oda eklenince görünür.</p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {rooms.map((room) => (
            <li key={room.id}>
              <Link href={`/admin/odalar/${room.id}`} className="block overflow-hidden rounded-2xl border border-line bg-white hover:border-ink">
                <span className="block aspect-[4/3] bg-paper">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {room.cover && <img src={imageUrl(room.cover, true)} alt="" className="size-full object-cover" />}
                </span>
                <span className="block p-3">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">{room.title}</span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-medium ${room.isActive ? "bg-green-50 text-stock" : "bg-paper text-muted"}`}>{room.isActive ? "Sitede" : "Gizli"}</span>
                  </span>
                  <span className="price text-[13px] text-muted">{room.count} ürün · {formatTry(room.totalKurus)}{room.percent ? ` · %${room.percent} takım indirimi` : ""}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
