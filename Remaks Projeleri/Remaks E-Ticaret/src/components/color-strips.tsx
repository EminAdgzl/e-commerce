import Link from "next/link";
import { imageUrl } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import { FurnitureArt } from "./furniture-art";

const ART_ORDER = ["wardrobe", "tvunit", "bookcase", "dresser", "shoe", "kitchen", "console"];

/** Açık renkli şeritte koyu, koyu şeritte açık yazı. */
function textOn(hex: string) {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  const luminance = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return luminance > 0.55 ? "#1c1917" : "#ffffff";
}

/** Kenardan kenara kaplama kartelası. Sayılar, fiyatlar ve fotoğraflar yayındaki üründen gelir. */
export function ColorStrips({ colors, photos = {} }: { colors: { name: string; hex: string; count: number; minKurus: number }[]; photos?: Record<string, string> }) {
  return (
    <section aria-labelledby="kartela-baslik" className="band !bg-transparent !py-0">
      <div className="wrap">
        <h2 id="kartela-baslik" className="section-title">Önce rengini seç, sonra mobilyasını</h2>
      </div>
      <ul className="strips mt-3 md:mt-5">
        {colors.map((color, index) => (
          <li key={color.name} className="contents">
            <Link
              href={`/arama?renk=${encodeURIComponent(color.name)}`}
              className="strip"
              style={{ "--swatch": color.hex, "--on-strip": textOn(color.hex) } as React.CSSProperties}
            >
              {photos[color.name] ? (
                // Bu renkteki gerçek bir ürünün fotoğrafı, üzerine gelince açılır.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={imageUrl(photos[color.name], true)} alt={`${color.name} renk mobilya`} loading="lazy" className="strip-art strip-photo" />
              ) : (
                <FurnitureArt kind={ART_ORDER[index % ART_ORDER.length]} color={color.hex} className="strip-art" />
              )}
              <span className="relative flex w-full items-baseline justify-between gap-3 md:flex-col md:items-start md:justify-start">
                <span className="font-display text-[clamp(20px,1.5vw,32px)] font-semibold leading-none tracking-tight">{color.name}</span>
                <span className="price text-sm font-medium md:text-[15px]">
                  {color.count} model, {formatTry(color.minKurus)}&apos;den
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
