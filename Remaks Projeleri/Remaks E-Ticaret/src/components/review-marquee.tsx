import { Star } from "lucide-react";
import Link from "next/link";
import { imageUrl } from "@/lib/media-url";

type Review = {
  id: number;
  rating: number;
  comment: string;
  authorName: string;
  source: "site" | "trendyol";
  productName: string;
  productSlug: string;
  image: string | null;
};

function Card({ review }: { review: Review }) {
  return (
    <li className="flex w-[min(340px,78vw)] shrink-0 flex-col rounded-2xl border border-line bg-white p-4 md:w-[clamp(320px,22vw,420px)] md:p-5">
      <span className="flex gap-0.5" role="img" aria-label={`5 üzerinden ${review.rating} puan`}>
        {Array.from({ length: 5 }, (_, index) => (
          <Star key={index} aria-hidden className={`size-4 ${index < review.rating ? "fill-accent text-accent" : "text-line"}`} />
        ))}
      </span>
      <p className="mt-2 line-clamp-4 flex-1 text-[15px] leading-relaxed">“{review.comment}”</p>
      <Link href={`/urun/${review.productSlug}`} className="group mt-4 flex items-center gap-3 border-t border-line pt-3">
        <span className="block size-11 shrink-0 overflow-hidden rounded-lg bg-paper">
          {review.image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageUrl(review.image, true)} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
          )}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium group-hover:underline">{review.productName}</span>
          <span className="block text-[12px] text-muted">{review.authorName}{review.source === "trendyol" ? ", Trendyol'da yazdı" : ""}</span>
        </span>
      </Link>
    </li>
  );
}

/** Bir sıra: aynı liste iki kez yan yana durur, ilki sola kayınca ikincisi yerine geçer (dikişsiz döngü). */
function Row({ reviews, reverse, duration }: { reviews: Review[]; reverse?: boolean; duration: number }) {
  const style = { "--d": `${duration}s` } as React.CSSProperties;
  return (
    <div className="review-marquee">
      <ul className={`review-track ${reverse ? "review-track-reverse" : ""}`} style={style}>
        {reviews.map((review) => <Card key={review.id} review={review} />)}
      </ul>
      <ul className={`review-track ${reverse ? "review-track-reverse" : ""}`} style={style} aria-hidden>
        {reviews.map((review) => <Card key={review.id} review={review} />)}
      </ul>
    </div>
  );
}

/**
 * "Alanlar ne diyor?": farklı ürünlere yazılmış rastgele yorumlar iki sırada ters yönlere kayar.
 * Üstüne gelince durur; hareket azaltma tercihinde kaydırılabilir sabit liste olur.
 */
export function ReviewMarquee({ reviews }: { reviews: Review[] }) {
  if (reviews.length < 4) return null;
  const half = Math.ceil(reviews.length / 2);
  const top = reviews.slice(0, half);
  const bottom = reviews.slice(half);
  return (
    <div className="space-y-3 md:space-y-4">
      <Row reviews={top} duration={top.length * 7} />
      {bottom.length >= 2 && <Row reviews={bottom} reverse duration={bottom.length * 8} />}
    </div>
  );
}
