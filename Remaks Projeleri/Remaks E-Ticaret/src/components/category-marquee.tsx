import Link from "next/link";
import { imageUrl } from "@/lib/media-url";
import { SceneArt } from "./furniture-art";

type Item = { id: number; name: string; slug: string; artKind: string; cover?: string | null };

function Track({ items, hidden }: { items: Item[]; hidden?: boolean }) {
  return (
    <ul className="marquee-track" aria-hidden={hidden || undefined}>
      {items.map((item) => (
        <li key={item.id}>
          <Link href={`/kategori/${item.slug}`} tabIndex={hidden ? -1 : undefined} className="marquee-item">
            <span className="block size-[1.15em] shrink-0 overflow-hidden rounded-full bg-white ring-2 ring-white/15">
              {item.cover ? (
                // Kategorinin gerçek ürün fotoğrafı.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={imageUrl(item.cover, true)} alt={`${item.name} modelleri`} loading="lazy" className="size-full object-cover" />
              ) : (
                <SceneArt kind={item.artKind} color="#c08a4e" className="block size-full" />
              )}
            </span>
            {item.name}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** İki kopya uç uca kayar; ikincisi yardımcı teknolojilerden ve sekme sırasından gizlidir. */
export function CategoryMarquee({ items }: { items: Item[] }) {
  if (items.length === 0) return null;
  return (
    <nav aria-label="Kategoriler" className="marquee">
      <Track items={items} />
      <Track items={items} hidden />
    </nav>
  );
}
