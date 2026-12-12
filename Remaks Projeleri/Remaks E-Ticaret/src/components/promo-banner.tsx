import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { imageUrl } from "@/lib/media-url";
import { BANNER_TONES, type StoreBanner } from "@/lib/storefront";
import { FurnitureArt } from "./furniture-art";

/**
 * Panelden yönetilen banner. Panelden görsel yüklendiyse o, yüklenmediyse sitedeki gerçek bir ürünün
 * fotoğrafı (photo) kullanılır; ikisi de yoksa ton ve mobilya çizimi. Fotoğraf sağda kırpılmadan kart
 * olarak durur, yazı solda rengin üstünde kalır.
 */
export function PromoBanner({ banner, wide, photo }: { banner: StoreBanner; wide?: boolean; photo?: string | null }) {
  const tone = BANNER_TONES[banner.tone];
  const image = banner.imagePath ?? photo ?? null;
  return (
    <Link
      href={banner.href}
      className={`group relative flex overflow-hidden rounded-[20px] p-4 md:p-6 ${tone.className} ${wide ? "min-h-[180px] items-center md:min-h-[260px] md:p-8" : "min-h-[200px] flex-col justify-between md:min-h-[clamp(240px,15vw,320px)]"}`}
    >
      {image ? (
        // Fotoğraf kırpılmadan, kendi oranında (2:3) bir kart olarak durur: ürün tamamen görünür.
        <span aria-hidden className="absolute inset-y-3 right-3 aspect-[2/3] overflow-hidden rounded-2xl bg-white/90 shadow-lg shadow-black/15 ring-1 ring-black/5 md:inset-y-4 md:right-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl(image, !banner.imagePath)} alt={banner.title} loading="lazy" className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
        </span>
      ) : (
        banner.artKind && (
          <FurnitureArt
            kind={banner.artKind}
            color={tone.art}
            className={`pointer-events-none absolute transition-transform duration-500 group-hover:scale-[1.04] ${wide ? "right-[2%] bottom-0 hidden h-[115%] md:block" : "-right-[8%] -bottom-[6%] w-[58%] max-w-[420px]"}`}
          />
        )
      )}
      <span className={`relative ${image ? "max-w-[calc(100%-clamp(130px,11vw,220px))] pr-3" : wide ? "max-w-xl" : "max-w-[62%] md:max-w-[70%]"}`}>
        <span className="card-title block">{banner.title}</span>
        {banner.text && <span className={`mt-2 block opacity-90 text-[15px] md:text-[clamp(15px,1vw,18px)] max-w-[32ch] leading-snug`}>{banner.text}</span>}
        {banner.buttonLabel && (
          <span className={`inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white/15 px-4 font-semibold group-hover:bg-white group-hover:text-ink ${wide ? "mt-4 text-base" : "mt-3 text-[15px] md:text-base"}`}>
            {banner.buttonLabel} <ArrowRight aria-hidden className="size-4" />
          </span>
        )}
      </span>
    </Link>
  );
}
