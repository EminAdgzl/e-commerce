// Ürün etiketlerinin sıralama kuralı: veritabanından bağımsız, testle korunur (bkz. badges.ts).

export type ProductBadge = { kind: "cok-satan" | "cok-degerlendirilen" | "cok-sevilen" | "cok-ziyaret"; label: string; rank: number; category: string };

// Etiket sırası: bir ürün yalnızca bir etiket alır, öncelik bu sıradadır. Üstteki etiketi almış ürün alttaki
// listede atlanır, o sıradaki yer bir sonraki ürüne geçer (en çok satan #1 aynı zamanda en sevilense, "en çok sevilen #1"
// bir sonraki ürüne gider).
const ORDER: { kind: ProductBadge["kind"]; label: string }[] = [
  { kind: "cok-satan", label: "En çok satan" },
  { kind: "cok-degerlendirilen", label: "En çok değerlendirilen" },
  { kind: "cok-sevilen", label: "En çok sevilen" },
  { kind: "cok-ziyaret", label: "En çok ziyaret edilen" },
];
const TOP = 10;
// "En çok sevilen" için puan ortalamasının anlamlı olması gereken en az değerlendirme.
const MIN_REVIEWS_FOR_LOVED = 5;

type Scored = { id: number; group: number; category: string; sales: number; reviews: number; average: number; views: number };

/** Saf hesap (test edilir): ana kategori içinde her etiket için ilk 10, bir ürüne tek etiket. */
export function rankBadges(rows: Scored[]): Map<number, ProductBadge> {
  const result = new Map<number, ProductBadge>();
  const groups = new Map<number, Scored[]>();
  for (const row of rows) groups.set(row.group, [...(groups.get(row.group) ?? []), row]);
  const score: Record<ProductBadge["kind"], (row: Scored) => number[]> = {
    "cok-satan": (row) => [row.sales, row.reviews],
    "cok-degerlendirilen": (row) => [row.reviews, row.average],
    "cok-sevilen": (row) => (row.reviews >= MIN_REVIEWS_FOR_LOVED ? [row.average, row.reviews] : [0, 0]),
    "cok-ziyaret": (row) => [row.views, row.sales],
  };
  for (const list of groups.values()) {
    for (const { kind, label } of ORDER) {
      const ranked = list
        .filter((row) => !result.has(row.id) && score[kind](row)[0] > 0)
        .sort((a, b) => {
          const [a1, a2] = score[kind](a);
          const [b1, b2] = score[kind](b);
          return b1 - a1 || b2 - a2 || a.id - b.id;
        })
        .slice(0, TOP);
      ranked.forEach((row, index) => result.set(row.id, { kind, label, rank: index + 1, category: row.category }));
    }
  }
  return result;
}

