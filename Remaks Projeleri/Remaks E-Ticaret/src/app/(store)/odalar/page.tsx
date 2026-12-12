import { Sofa } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { RoomCard } from "@/components/room-card";
import { listRooms } from "@/lib/rooms";

export const metadata: Metadata = {
  title: "Remi'nin odaları: hazır oda takımları",
  description: "Öğrenci odası, küçük antre, çalışma köşesi: birbirine uyan demonte mobilyalardan hazır oda takımları. Tek tıkla hepsini sepete ekle.",
  alternates: { canonical: "/odalar" },
};

export default async function RoomsPage() {
  const rooms = await listRooms(true);
  return (
    <div className="wrap pt-5 pb-14 md:pt-8">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium text-accent"><Sofa aria-hidden className="size-4" /> Remi&apos;nin odaları</p>
          <h1 className="mt-1 font-display text-[clamp(26px,2.6vw,42px)] leading-tight font-semibold">Birbirine uyan parçalar, tek seferde</h1>
        </div>
        <p className="max-w-[52ch] text-[15px] text-ink/70">Renkleri ve ölçüleri birbirine göre seçilmiş hazır takımlar. Odayı aç, istemediğin parçayı çıkar, kalanını tek tıkla sepete ekle.</p>
      </header>
      {rooms.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-line bg-white p-8 text-center text-muted">Odalar hazırlanıyor. Bu arada <Link href="/arama" className="underline">tüm ürünlere</Link> göz at.</p>
      ) : (
        <ul className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))] gap-3 md:gap-4">
          {rooms.map((room) => <li key={room.id}><RoomCard room={room} /></li>)}
        </ul>
      )}
    </div>
  );
}
