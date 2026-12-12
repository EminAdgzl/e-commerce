import type { WholesaleQuote } from "@/db/schema";

// Toptan satışın veritabanına dokunmayan kısmı: hem sunucu hem tarayıcı kullanır.

export type WholesaleStatus = "new" | "quoted" | "accepted" | "won" | "lost";

export const WHOLESALE_STATUS: Record<WholesaleStatus, { label: string; tone: string }> = {
  new: { label: "Yeni talep", tone: "bg-accent-tint text-accent" },
  quoted: { label: "Teklif gönderildi", tone: "bg-[#eef2ff] text-[#4338ca]" },
  accepted: { label: "Müşteri kabul etti", tone: "bg-green-50 text-stock" },
  won: { label: "Satışa döndü", tone: "bg-stock text-white" },
  lost: { label: "Olmadı", tone: "bg-paper text-muted" },
};

/** Talep numarası: TPT-00012. */
export const wholesaleNumber = (id: number) => `TPT-${String(id).padStart(5, "0")}`;

/** Toptan adet kademeleri: yalnızca bilgi ve yönlendirme, kesin fiyat teklifle verilir. */
export const WHOLESALE_TIERS = [
  { min: 25, title: "Bayi ve küçük işletme", perks: ["Adede göre birim fiyat", "Firma adına e-fatura", "Karışık ürün seçebilirsin"] },
  { min: 50, title: "Otel, yurt, ofis", perks: ["Proje bazlı fiyat", "Toplu ya da parça sevkiyat", "Kurulum için yönlendirme"] },
  { min: 300, title: "Proje ve ihracat", perks: ["Özel renk ve ölçü", "Üretim planına göre termin", "Paletli sevkiyat"] },
] as const;

export const WHOLESALE_MIN = WHOLESALE_TIERS[0].min;

/** Toplam adede göre kademe ve bir sonraki kademeye kalan adet. */
export function tierOf(quantity: number) {
  let index = -1;
  WHOLESALE_TIERS.forEach((tier, i) => {
    if (quantity >= tier.min) index = i;
  });
  const next = WHOLESALE_TIERS[index + 1] ?? null;
  return { index, tier: index >= 0 ? WHOLESALE_TIERS[index] : null, next, toNext: next ? next.min - quantity : 0 };
}

/** Teklifin tutarları. Fiyatlar KDV dahil kuruş. */
export function quoteTotals(quote: Pick<WholesaleQuote, "lines" | "shippingKurus">) {
  const lines = quote.lines.map((line) => {
    const totalKurus = line.unitPriceKurus * line.quantity;
    const listTotalKurus = line.listPriceKurus ? line.listPriceKurus * line.quantity : null;
    return { ...line, totalKurus, savingKurus: listTotalKurus !== null ? Math.max(listTotalKurus - totalKurus, 0) : 0 };
  });
  const productsKurus = lines.reduce((sum, line) => sum + line.totalKurus, 0);
  const savingKurus = lines.reduce((sum, line) => sum + line.savingKurus, 0);
  const quantity = lines.reduce((sum, line) => sum + line.quantity, 0);
  return { lines, productsKurus, savingKurus, quantity, totalKurus: productsKurus + quote.shippingKurus };
}

/** Liste fiyatından indirim yüzdesi; liste fiyatı yoksa null. */
export function discountOf(listKurus: number | null, unitKurus: number) {
  if (!listKurus || listKurus <= 0 || unitKurus >= listKurus) return null;
  return Math.round(((listKurus - unitKurus) / listKurus) * 1000) / 10;
}

/** Teklifin geçerlilik tarihi geçti mi (gün sonuna kadar geçerli, İstanbul saatiyle). */
export function quoteExpired(validUntil: string, now = new Date()) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(now);
  return validUntil < today;
}
