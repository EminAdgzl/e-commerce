import { NextResponse } from "next/server";
import sharp from "sharp";
import { readMedia } from "@/lib/media";

/**
 * Ürün görselinin JPEG hali: Meta (Facebook/Instagram) kataloğu WebP kabul etmediği için.
 * Adres /medya-jpg/<ad>.jpg; içerik aynı WebP dosyadan anında çevrilir ve uzun süre önbelleğe alınır.
 */
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const name = (await params).file.replace(/\.jpg$/, ".webp");
  const data = await readMedia(name);
  if (!data) return new NextResponse("Bulunamadı", { status: 404 });
  const jpeg = await sharp(data).flatten({ background: "#ffffff" }).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
  return new NextResponse(new Uint8Array(jpeg), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
}
