import { NextResponse, type NextRequest } from "next/server";
import { isAdmin } from "@/lib/auth";
import { applyImport, ExcelRejected, parseWorkbook, previewImport } from "@/lib/products/excel";

const MAX_BYTES = 20 * 1024 * 1024;

/**
 * Excel önizleme ve uygulama. Uygulamada dosya yeniden okunur:
 * tarayıcının gönderdiği önizleme sonucuna güvenilmez.
 */
export async function POST(request: NextRequest) {
  if (!(await isAdmin("products"))) return NextResponse.json({ error: "Oturumun kapanmış. Tekrar giriş yap." }, { status: 401 });

  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 403 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("dosya");
  if (!(file instanceof File)) return NextResponse.json({ error: "Excel dosyası seç." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Dosya 20 MB'den büyük olamaz." }, { status: 400 });

  try {
    const { rows, recognized } = await parseWorkbook(Buffer.from(await file.arrayBuffer()));
    if (form?.get("mod") === "uygula") return NextResponse.json({ result: await applyImport(rows) });
    return NextResponse.json({ lines: await previewImport(rows), recognized });
  } catch (error) {
    if (error instanceof ExcelRejected) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[excel] işlenemedi", error);
    return NextResponse.json({ error: "Dosya işlenemedi. Hiçbir ürün değiştirilmedi." }, { status: 500 });
  }
}
