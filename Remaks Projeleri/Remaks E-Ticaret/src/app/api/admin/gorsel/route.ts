import { NextResponse, type NextRequest } from "next/server";
import { isAdmin } from "@/lib/auth";
import { ImageRejected, saveProductImage } from "@/lib/media";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 12;

/** Panelden ürün görseli yükler; dosya adlarını döner, ürüne form kaydedilince bağlanır. */
export async function POST(request: NextRequest) {
  // Ürün görseli ürün yetkisiyle, vitrin bannerı ayar yetkisiyle yüklenir.
  // Rehber yazısı görselleri içerik yetkisiyle yüklenir.
  if (!(await isAdmin("products")) && !(await isAdmin("settings")) && !(await isAdmin("content"))) return NextResponse.json({ error: "Oturumun kapanmış. Tekrar giriş yap." }, { status: 401 });

  // Başka siteden gönderilen formlar reddedilir.
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 403 });
  }

  const form = await request.formData().catch(() => null);
  const files = form?.getAll("dosya").filter((item): item is File => item instanceof File) ?? [];
  if (files.length === 0) return NextResponse.json({ error: "Dosya seç." }, { status: 400 });
  if (files.length > MAX_FILES) return NextResponse.json({ error: `Tek seferde en fazla ${MAX_FILES} görsel yükleyebilirsin.` }, { status: 400 });

  const paths: string[] = [];
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: `${file.name} 10 MB'den büyük.` }, { status: 400 });
    try {
      paths.push(await saveProductImage(Buffer.from(await file.arrayBuffer())));
    } catch (error) {
      if (error instanceof ImageRejected) return NextResponse.json({ error: `${file.name}: ${error.message}` }, { status: 400 });
      console.error("[görsel] kaydedilemedi", error);
      return NextResponse.json({ error: "Görsel kaydedilemedi. Tekrar dene." }, { status: 500 });
    }
  }
  return NextResponse.json({ paths });
}
