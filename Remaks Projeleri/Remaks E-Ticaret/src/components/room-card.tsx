import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { imageUrl } from "@/lib/media-url";
import { formatTry } from "@/lib/money";

export type RoomCardData = { slug: string; title: string; count: number; totalKurus: number; cover: string | null; pieces: string[]; percent: number | null };

/**
 * Oda kartı: solda kapak, sağda parçaların fotoğrafları (kolaj). Fotoğraflar ürün fotoğrafı olduğu için
 * kırpılmadan (contain) gösterilir; kart kısa kalır, tek bakışta takımda ne olduğu anlaşılır.
 */
export function RoomCard({ room }: { room: RoomCardData }) {
  // Yan sütun parça sayısına uyar: 2 kutu, 1 kutu ya da hiç (boş kutu kalmaz).
  const side = room.pieces.slice(0, 2);
  const more = room.pieces.length - side.length;
  const discounted = room.percent ? room.totalKurus - Math.round((room.totalKurus * room.percent) / 100) : null;
  return (
    <Link href={`/odalar/${room.slug}`} className="group flex h-full flex-col overflow-hidden rounded-[20px] bg-white ring-1 ring-line transition-shadow hover:shadow-lg hover:shadow-black/5 hover:ring-ink/40 focus-visible:ring-2 focus-visible:ring-ink">
      <span className={`grid aspect-[16/10] gap-1 bg-paper p-1 ${side.length ? "grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" : "grid-cols-1"} ${side.length === 2 ? "grid-rows-2" : "grid-rows-1"}`}>
        <span className={`relative overflow-hidden rounded-[14px] bg-white ${side.length === 2 ? "row-span-2" : ""}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {room.cover && (
            <>
              {/* Kapak kırpılmaz; kenarları aynı fotoğrafın bulanık hali doldurur. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl(room.cover, true)} alt="" aria-hidden loading="lazy" className="absolute inset-0 size-full scale-110 object-cover opacity-60 blur-xl" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl(room.cover, true)} alt="" loading="lazy" className="relative size-full object-contain transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none" />
            </>
          )}
          {room.percent ? <span className="price absolute top-2 left-2 rounded-full bg-deal px-2.5 py-0.5 text-[12px] font-semibold text-white">Takımda %{room.percent}</span> : null}
        </span>
        {side.map((path, index) => (
          <span key={path} className="relative overflow-hidden rounded-[12px] bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl(path, true)} alt="" loading="lazy" className="size-full object-contain p-1" />
            {index === side.length - 1 && more > 0 && (
              <span className="price absolute inset-0 flex items-center justify-center bg-ink/55 text-lg font-semibold text-white">+{more}</span>
            )}
          </span>
        ))}
      </span>
      <span className="flex flex-1 items-end justify-between gap-3 px-3.5 pt-2.5 pb-3">
        <span className="min-w-0">
          <span className="line-clamp-1 block font-semibold md:text-[17px]">{room.title}</span>
          <span className="price mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[13px] text-muted">
            <span>{room.count} parça</span>
            <span aria-hidden>·</span>
            {discounted ? (
              <>
                <span className="font-semibold text-deal">{formatTry(discounted)}</span>
                <s>{formatTry(room.totalKurus)}</s>
              </>
            ) : (
              <span className="font-semibold text-ink">{formatTry(room.totalKurus)}</span>
            )}
          </span>
        </span>
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-paper text-ink transition-colors group-hover:bg-ink group-hover:text-white">
          <ArrowUpRight className="size-4" />
        </span>
      </span>
    </Link>
  );
}
