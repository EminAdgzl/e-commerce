import { imageUrl, pickImages, type ProductImageRef } from "@/lib/media-url";
import { FurnitureArt, SceneArt } from "./furniture-art";

/** Ürün fotoğrafı; fotoğraf yoksa renge boyanan çizim. `scene` çizimi odaya yerleştirir. */
export function ProductVisual({
  images,
  colorName,
  kind,
  colorHex,
  alt,
  thumbnail,
  scene,
  className,
}: {
  images: ProductImageRef[];
  colorName: string | null;
  kind: string;
  colorHex: string;
  alt?: string;
  thumbnail?: boolean;
  scene?: boolean;
  className?: string;
}) {
  const image = pickImages(images, colorName)[0];
  if (!image) {
    return scene ? (
      <SceneArt kind={kind} color={colorHex} title={alt} className={className} />
    ) : (
      <FurnitureArt kind={kind} color={colorHex} title={alt} className={className} />
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={imageUrl(image.path, thumbnail)}
      alt={alt ?? ""}
      loading="lazy"
      decoding="async"
      className={`object-contain ${scene ? "bg-paper" : ""} ${className ?? ""}`}
    />
  );
}
