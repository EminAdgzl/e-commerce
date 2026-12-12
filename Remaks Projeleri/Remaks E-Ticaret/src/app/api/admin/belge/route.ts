import { NextResponse, type NextRequest } from "next/server";
import { isAdmin } from "@/lib/auth";
import { ImageRejected, saveDocument } from "@/lib/media";

const MAX_BYTES = 25 * 1024 * 1024;

export async function POST(request: NextRequest) {
  if (!(await isAdmin("products"))) return NextResponse.json({ error: "Oturumun kapanmış. Tekrar giriş yap." }, { status: 401 });
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 403 });
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get("dosya");
  if (!(file instanceof File)) return NextResponse.json({ error: "Dosya seç." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Dosya 25 MB'den büyük." }, { status: 400 });
  try {
    return NextResponse.json({ path: await saveDocument(Buffer.from(await file.arrayBuffer())) });
  } catch (error) {
    if (error instanceof ImageRejected) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[belge] kaydedilemedi", error);
    return NextResponse.json({ error: "Dosya kaydedilemedi. Tekrar dene." }, { status: 500 });
  }
}
