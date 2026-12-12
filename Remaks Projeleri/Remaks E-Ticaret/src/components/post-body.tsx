import { Lightbulb } from "lucide-react";
import Link from "next/link";
import type { ProductCardData } from "@/lib/catalog";
import { imageUrl } from "@/lib/media-url";
import type { Inline, PostBlock } from "@/lib/post-format";
import { ProductCard } from "./product-card";

function Text({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((part, index) =>
        part.kind === "bold" ? (
          <strong key={index} className="font-semibold">{part.text}</strong>
        ) : part.kind === "link" ? (
          part.href.startsWith("/") ? (
            <Link key={index} href={part.href} className="font-medium text-accent underline underline-offset-2">{part.text}</Link>
          ) : (
            <a key={index} href={part.href} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-accent underline underline-offset-2">{part.text}</a>
          )
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

/** Rehber yazısının gövdesi. Ürün kartları gerçek katalogdan; bulunmayan ürün (önizlemede) yer tutucu gösterir. */
export function PostBody({ blocks, products }: { blocks: PostBlock[]; products: Map<string, ProductCardData> | null }) {
  return (
    <div className="post-body space-y-5 text-[17px] leading-[1.75] text-ink/90">
      {blocks.map((block, index) => {
        switch (block.type) {
          case "h2":
            return <h2 key={index} id={block.id} className="scroll-mt-28 pt-4 font-display text-[clamp(24px,2.4vw,32px)] leading-tight font-semibold text-ink"><Text parts={block.inline} /></h2>;
          case "h3":
            return <h3 key={index} className="pt-2 text-xl font-semibold text-ink"><Text parts={block.inline} /></h3>;
          case "quote":
            return (
              <p key={index} className="flex gap-3 rounded-2xl bg-[#f6ead2] p-4 text-[16px]">
                <Lightbulb aria-hidden className="mt-1 size-5 shrink-0 text-accent" />
                <span><Text parts={block.inline} /></span>
              </p>
            );
          case "list":
            return (
              <ul key={index} className="list-disc space-y-1.5 pl-6 marker:text-accent">
                {block.items.map((item, i) => <li key={i}><Text parts={item} /></li>)}
              </ul>
            );
          case "image":
            return (
              <figure key={index}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imageUrl(block.path)} alt={block.caption || ""} loading="lazy" className="w-full rounded-2xl bg-paper" />
                {block.caption && <figcaption className="mt-2 text-center text-[14px] text-muted">{block.caption}</figcaption>}
              </figure>
            );
          case "products": {
            const cards = block.slugs.map((slug) => ({ slug, card: products?.get(slug) ?? null }));
            return (
              <div key={index} className={`not-prose my-2 grid gap-3 ${cards.length === 1 ? "max-w-[280px]" : "grid-cols-2 sm:grid-cols-3"}`}>
                {cards.map(({ slug, card }) =>
                  card ? (
                    <ProductCard key={slug} product={card} />
                  ) : (
                    <div key={slug} className="flex aspect-[2/3] items-center justify-center rounded-2xl border border-dashed border-line bg-paper p-3 text-center text-[13px] text-muted">
                      {products ? `"${slug}" adresli ürün yayında değil` : `Ürün kartı: ${slug}`}
                    </div>
                  ),
                )}
              </div>
            );
          }
          default:
            return <p key={index}><Text parts={block.inline} /></p>;
        }
      })}
    </div>
  );
}
