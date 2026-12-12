export type Availability = {
  inStock: boolean;
  label: string;
};

export function availabilityOf(
  stock: number,
  stockShipDays: number,
  productionDays: number,
): Availability {
  return stock > 0
    ? { inStock: true, label: `Stokta, ${stockShipDays} iş gününde kargoda` }
    : { inStock: false, label: `Sipariş üzerine üretilir, ${productionDays} iş gününde kargoda` };
}

/** Sipariş satırını stoktan gidecek ve üretilecek adetlere böler. */
export function splitFulfillment(quantity: number, stock: number) {
  const fromStock = Math.min(quantity, Math.max(stock, 0));
  return { fromStock, toProduce: quantity - fromStock };
}

/** İş günü ekler: cumartesi ve pazar sayılmaz. Resmi tatiller henüz hesaba katılmıyor. */
export function addBusinessDays(from: Date, days: number) {
  const date = new Date(from);
  let left = days;
  while (left > 0) {
    date.setDate(date.getDate() + 1);
    const day = date.getDay();
    if (day !== 0 && day !== 6) left--;
  }
  return date;
}

/** Standart desi hesabı: (en x boy x yükseklik) / 3000 ile kilonun büyüğü. */
export function desiOf(widthCm: number, depthCm: number, heightCm: number, weightGrams: number) {
  return Math.ceil(Math.max((widthCm * depthCm * heightCm) / 3000, weightGrams / 1000));
}
