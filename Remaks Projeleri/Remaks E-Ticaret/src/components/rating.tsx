import { Star } from "lucide-react";

/** Puan gösterimi: renk tek başına bilgi taşımaz, sayı da yazılır. */
export function RatingStars({ sum, count, showCount = true }: { sum: number; count: number; showCount?: boolean }) {
  if (count === 0) return null;
  const average = sum / count;
  return (
    <span className="price flex items-center gap-1 text-[13px]" aria-label={`5 üzerinden ${average.toFixed(1)}, ${count} değerlendirme`}>
      <Star aria-hidden className="size-4 fill-accent text-accent" />
      <span className="font-medium">{average.toFixed(1).replace(".", ",")}</span>
      {showCount && <span className="text-muted">({count})</span>}
    </span>
  );
}
