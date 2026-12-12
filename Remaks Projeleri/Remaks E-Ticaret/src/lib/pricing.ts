// Eski fiyat panelden elle girilebilir; girilmezse fiyat düşürüldüğünde bu penceredeki en düşük fiyattan hesaplanır.
export const DISCOUNT_WINDOW_DAYS = 10;

/**
 * Yeni fiyat için gösterilecek "önceki fiyat"ı hesaplar.
 * Penceredeki en düşük fiyat yeni fiyattan yüksek değilse indirim gösterilmez.
 */
export function computeComparePrice(
  newPriceKurus: number,
  pricesInWindow: number[],
): number | null {
  if (pricesInWindow.length === 0) return null;
  const lowest = Math.min(...pricesInWindow);
  return lowest > newPriceKurus ? lowest : null;
}

type InstallmentConfig = { enabled: boolean; rows: { months: number; markupPercent: number }[] };

/** Vade farksız en uzun taksit; ayarlarda yoksa null. */
export function bestInstallment(config: InstallmentConfig) {
  if (!config.enabled) return null;
  const free = config.rows.filter((row) => row.markupPercent === 0);
  return free.length ? free.reduce((best, row) => (row.months > best.months ? row : best)) : null;
}

/** Havale/EFT ile ödenecek birim fiyat (kuruş); sepetteki indirimle aynı yuvarlama. */
export function transferPrice(priceKurus: number, percent: number) {
  return priceKurus - Math.floor((priceKurus * percent) / 100);
}

export function discountPercent(priceKurus: number, comparePriceKurus: number | null) {
  if (!comparePriceKurus || comparePriceKurus <= priceKurus) return null;
  return Math.round(((comparePriceKurus - priceKurus) / comparePriceKurus) * 100);
}
