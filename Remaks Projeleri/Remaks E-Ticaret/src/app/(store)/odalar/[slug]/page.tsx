import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RoomBuilder } from "@/components/room-builder";
import { RoomCard } from "@/components/room-card";
import { listCardsByIds } from "@/lib/catalog";
import { imageUrl } from "@/lib/media-url";
import { getRoom, listRooms } from "@/lib/rooms";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await getRoom((await params).slug);
  if (!data) return { title: "Oda bulunamadı" };
  return {
    title: `${data.room.title} | Remi'nin odaları`,
    description: data.room.description || `${data.room.title}: birbirine uyan demonte mobilyalar, tek tıkla sepete.`,
    alternates: { canonical: `/odalar/${data.room.slug}` },
    openGraph: data.room.coverPath ? { images: [{ url: imageUrl(data.room.coverPath) }] } : undefined,
  };
}

export default async function RoomPage({ params }: Props) {
  const data = await getRoom((await params).slug);
  if (!data) notFound();
  const { room, productIds, promotion } = data;
  const [cards, all] = await Promise.all([listCardsByIds(productIds), listRooms(true)]);
  if (cards.length < 2) notFound();
  const others = all.filter((other) => other.id !== room.id).slice(0, 4);

  return (
    <div className="wrap pt-4 pb-14 md:pt-6">
      <RoomBuilder
        title={room.title}
        description={room.description}
        cover={room.coverPath ?? cards[0].images[0]?.path ?? null}
        percent={promotion?.value ?? null}
        pieces={cards.map((card) => ({
          id: card.id,
          name: card.name,
          slug: card.slug,
          images: card.images,
          stockShipDays: card.stockShipDays,
          productionDays: card.productionDays,
          variants: card.variants.map(({ id, colorName, colorHex, priceKurus, stock }) => ({ id, colorName, colorHex, priceKurus, stock })),
        }))}
      />
      {others.length > 0 && (
        <section aria-labelledby="diger-odalar" className="mt-10">
          <h2 id="diger-odalar" className="section-title">Diğer odalar</h2>
          <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))] gap-3 md:gap-4">
            {others.map((other) => <li key={other.id}><RoomCard room={other} /></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
