// Duvar kurucunun hesabı. Arayüzden bağımsız: sığma ve renk kararı tek yerde, testle korunur.

export type WallOption = {
  variantId: number;
  slug: string;
  productName: string;
  // Ürünün kategorisi (slug) ve görünen adı: duvardaki tip budur.
  artKind: string;
  kindLabel: string;
  widthCm: number;
  heightCm: number;
  colorName: string;
  colorHex: string;
  priceKurus: number;
  imagePath: string | null;
};

export type WallLayout = {
  placed: (WallOption & { slot: number })[];
  // Sırası korunur: duvar büyüyünce veya renk değişince kendiliğinden geri gelirler.
  skipped: { slot: number; kind: string; reason: "renk" | "olcu" }[];
  usedCm: number;
  totalKurus: number;
};

export function layoutWall(options: WallOption[], kinds: string[], colorName: string, wallCm: number): WallLayout {
  const layout: WallLayout = { placed: [], skipped: [], usedCm: 0, totalKurus: 0 };
  kinds.forEach((kind, slot) => {
    // Renk boşsa "fark etmez": o tipin listedeki ilk (en çok değerlendirilen) modeli.
    const option = options.find((item) => item.artKind === kind && (colorName === "" || item.colorName === colorName));
    if (!option) {
      layout.skipped.push({ slot, kind, reason: "renk" });
    } else if (layout.usedCm + option.widthCm > wallCm) {
      layout.skipped.push({ slot, kind, reason: "olcu" });
    } else {
      layout.placed.push({ ...option, slot });
      layout.usedCm += option.widthCm;
      layout.totalKurus += option.priceKurus;
    }
  });
  return layout;
}
