import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { DOCUMENT_NAME } from "./document-name";

const MAX_PIXELS = 60_000_000;
const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp", "avif", "heif"]);
export const IMAGE_MAX = { width: 1200, height: 1800 };
export const THUMB_MAX = { width: 600, height: 900 };

// Yayında kalıcı bir diske veya nesne depolamaya yönlendirilir.
function uploadDir() {
  return process.env.UPLOAD_DIR ?? path.join(process.cwd(), ".data", "uploads");
}

export class ImageRejected extends Error {}

/**
 * Yüklenen dosyaya güvenilmez: içerik çözülüp WebP olarak yeniden yazılır.
 * Böylece dosya uzantısı yanıltamaz, konum gibi gizli bilgiler (EXIF) silinir.
 */
export async function saveProductImage(buffer: Buffer): Promise<string> {
  let format: string | undefined;
  try {
    format = (await sharp(buffer, { limitInputPixels: MAX_PIXELS }).metadata()).format;
  } catch {
    throw new ImageRejected("Bu dosya okunamadı. JPG, PNG veya WebP yükle.");
  }
  if (!format || !ALLOWED_FORMATS.has(format)) throw new ImageRejected("Yalnızca JPG, PNG veya WebP yükleyebilirsin.");

  const source = () => sharp(buffer, { limitInputPixels: MAX_PIXELS }).rotate();
  const [large, thumbnail] = await Promise.all([
    // Standart ürün görseli 1200x1800. Farklı oranlı dosya kırpılmaz, bu kutunun içine sığdırılır.
    source().resize(IMAGE_MAX.width, IMAGE_MAX.height, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer(),
    source().resize(THUMB_MAX.width, THUMB_MAX.height, { fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer(),
  ]);

  const dir = uploadDir();
  await mkdir(dir, { recursive: true });
  const name = randomBytes(16).toString("hex");
  await writeFile(path.join(dir, `${name}.webp`), large);
  await writeFile(path.join(dir, `${name}-k.webp`), thumbnail);
  return `${name}.webp`;
}

/** Kullanılmayan ürün/yorum görselini (büyük + küçük) siler. Ad biçimi doğrulanır. */
export async function deleteProductImage(fileName: string) {
  if (!/^[a-f0-9]{32}\.webp$/.test(fileName)) return;
  const dir = uploadDir();
  await Promise.all([rm(path.join(dir, fileName), { force: true }), rm(path.join(dir, fileName.replace(/\.webp$/, "-k.webp")), { force: true })]);
}

/** Montaj şeması: içeriği gerçekten PDF olmalı, ad sunucuda üretilir. */
export async function saveDocument(buffer: Buffer): Promise<string> {
  if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") throw new ImageRejected("Yalnızca PDF yükleyebilirsin.");
  const dir = uploadDir();
  await mkdir(dir, { recursive: true });
  const name = `${randomBytes(16).toString("hex")}.pdf`;
  await writeFile(path.join(dir, name), buffer);
  return name;
}

export async function readDocument(fileName: string) {
  if (!DOCUMENT_NAME.test(fileName)) return null;
  try {
    return await readFile(path.join(uploadDir(), fileName));
  } catch {
    return null;
  }
}

/** Ad önceden doğrulanır: klasör dışına çıkılamaz. */
export async function readMedia(fileName: string) {
  if (!/^[a-f0-9]{32}(-k)?\.webp$/.test(fileName)) return null;
  try {
    return await readFile(path.join(uploadDir(), fileName));
  } catch {
    return null;
  }
}
