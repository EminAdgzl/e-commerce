// Otomatik SEO: panelde elle yazılmadıysa başlık, açıklama ve görsel alt metinleri ürünün/sayfanın kendi
// verisinden kurulur. Uydurma bilgi eklenmez; yalnızca ad, kategori, ölçü, renk, fiyat ve stok kullanılır.
import { formatTry } from "./money";

const TITLE_MAX = 60;
const DESCRIPTION_MAX = 158;

/** Metni kelime ortasından kesmeden kısaltır. */
export function clip(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max * 0.6)).replace(/[\s,;:.|-]+$/, "")}…`;
}

/** Pazaryeri adlarındaki büyük harf yığınını ve tekrarları sadeleştirir: "5 RAFLI KİTAPLIK" -> "5 Raflı Kitaplık". */
export function tidyName(name: string) {
  const words = name.replace(/\s*\|\s*/g, " | ").split(/\s+/);
  return words
    .map((word) => (word.length > 3 && word === word.toLocaleUpperCase("tr") && /\p{L}/u.test(word) ? word.charAt(0) + word.slice(1).toLocaleLowerCase("tr") : word))
    .join(" ");
}

type SeoProduct = {
  name: string;
  categoryName: string;
  widthCm: number | null;
  depthCm: number | null;
  heightCm: number | null;
  variants: { priceKurus: number; colorName: string; stock: number }[];
  stockShipDays: number;
  productionDays: number;
  ratingSum?: number;
  ratingCount?: number;
};

export function productTitle(product: SeoProduct) {
  // " | Remaks Mobilya" şablonla eklenir; ad uzunsa önce ad kısalır, kategori sığarsa eklenir.
  const name = tidyName(product.name).split(" | ")[0];
  const withCategory = name.toLocaleLowerCase("tr").includes(product.categoryName.toLocaleLowerCase("tr")) ? name : `${name} - ${product.categoryName}`;
  return clip(withCategory.length <= TITLE_MAX ? withCategory : name, TITLE_MAX);
}

export function productDescription(product: SeoProduct, freeShipMinKurus: number) {
  const prices = product.variants.map((variant) => variant.priceKurus);
  const colors = [...new Set(product.variants.map((variant) => variant.colorName))];
  const dims = [product.widthCm, product.depthCm, product.heightCm].every(Boolean) ? `${product.widthCm}x${product.depthCm}x${product.heightCm} cm` : null;
  const inStock = product.variants.some((variant) => variant.stock > 0);
  const parts = [
    `${tidyName(product.name).split(" | ")[0]}`,
    [dims, colors.length > 1 ? `${colors.length} renk` : colors[0] ? `${colors[0]} renk` : null, prices.length ? `${formatTry(Math.min(...prices))}'den` : null].filter(Boolean).join(", "),
    inStock ? `Stokta, ${product.stockShipDays} iş gününde kargoda` : `Siparişe özel üretim, ${product.productionDays} iş gününde kargoda`,
    product.ratingCount ? `${product.ratingCount} değerlendirmede ${((product.ratingSum ?? 0) / product.ratingCount).toFixed(1).replace(".", ",")} puan` : null,
    freeShipMinKurus > 0 ? `${formatTry(freeShipMinKurus)} üzeri kargo bedava` : null,
  ].filter(Boolean);
  return clip(`${parts.join(". ")}.`, DESCRIPTION_MAX);
}

/** Ürün görseli alt metni: ad, renk, kategori ve kaçıncı görsel olduğu. */
export function imageAlt(name: string, colorName: string | null, categoryName?: string | null, index = 0) {
  const base = tidyName(name).split(" | ")[0];
  return [base, colorName && `${colorName} renk`, categoryName && index === 0 ? categoryName : null, index > 0 ? `görsel ${index + 1}` : null].filter(Boolean).join(", ");
}
