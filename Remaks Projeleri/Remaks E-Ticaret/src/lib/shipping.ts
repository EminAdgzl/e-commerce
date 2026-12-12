export type ShippingConfig = {
  freeMinKurus: number;
  overLimitPerDesiKurus: number;
  rates: { maxDesi: number; priceKurus: number }[];
};

export function shippingPriceOf(totalDesi: number, cartAfterDiscountKurus: number, config: ShippingConfig): number {
  if (totalDesi <= 0 || config.rates.length === 0 || cartAfterDiscountKurus >= config.freeMinKurus) return 0;
  const rates = [...config.rates].sort((a, b) => a.maxDesi - b.maxDesi);
  const rate = rates.find((r) => totalDesi <= r.maxDesi);
  if (rate) return rate.priceKurus;
  const last = rates[rates.length - 1];
  return last.priceKurus + (totalDesi - last.maxDesi) * config.overLimitPerDesiKurus;
}
