// İstemci ve sunucuda ortak: dosya sistemine dokunmaz.
export type ProductImageRef = { path: string; colorName: string | null };

export const IMAGE_NAME = /^[a-f0-9]{32}\.webp$/;

export function imageUrl(path: string, thumbnail = false) {
  return `/medya/${thumbnail ? path.replace(".webp", "-k.webp") : path}`;
}

/** Seçili rengin görseli, yoksa renksiz genel görsel, o da yoksa ilk görsel. */
export function pickImages(images: ProductImageRef[], colorName: string | null) {
  const own = images.filter((image) => image.colorName === colorName);
  const general = images.filter((image) => image.colorName === null);
  const ordered = [...own, ...general.filter((image) => !own.includes(image))];
  return ordered.length ? ordered : images;
}
