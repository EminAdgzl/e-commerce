import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { reviewAccess, submitReview } from "@/lib/engagement";
import { deleteProductImage, ImageRejected, saveProductImage } from "@/lib/media";
import { takeToken } from "@/lib/rate-limit";

const MAX_FILES = 3;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_BODY_BYTES = MAX_FILES * MAX_FILE_BYTES + 64 * 1024;

const schema = z.object({
  productId: z.coerce.number().int().positive().max(2_147_483_647),
  rating: z.coerce.number().int().min(1, "Puan seç.").max(5),
  comment: z.string().trim().min(5, "Yorumun en az 5 karakter olmalı.").max(2000),
});

/** Müşteri yorumu; önce onaya düşer, görseller yeniden kodlanarak saklanır. */
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 403 });
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Dosyalar çok büyük. Görsel başına en fazla 5 MB." }, { status: 413 });
  }
  const customer = await getCurrentCustomer();
  if (!customer) return NextResponse.json({ error: "Yorum yazmak için giriş yap." }, { status: 401 });
  if (!takeToken(`yorum:${customer.id}`, 10, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Çok fazla deneme yaptın. Biraz sonra tekrar dene." }, { status: 429 });
  }

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Form okunamadı." }, { status: 400 });
  const parsed = schema.safeParse({ productId: form.get("productId"), rating: form.get("rating"), comment: form.get("comment") });
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });

  // Görsel kaydetmeden önce: yorum yazamayacak biri diske dosya bırakamaz.
  const access = await reviewAccess(customer.id, parsed.data.productId);
  if (access !== "ok") {
    return NextResponse.json({ error: access === "already" ? "Bu ürünü zaten değerlendirdin." : "Yalnızca teslim aldığın ürünleri değerlendirebilirsin." }, { status: 403 });
  }

  const files = form.getAll("dosya").filter((item): item is File => item instanceof File && item.size > 0);
  if (files.length > MAX_FILES) return NextResponse.json({ error: `En fazla ${MAX_FILES} görsel ekleyebilirsin.` }, { status: 400 });
  // Önce hepsinin boyutu kontrol edilir; biri bile hatalıysa hiçbir dosya diske yazılmaz.
  const tooBig = files.find((file) => file.size > MAX_FILE_BYTES);
  if (tooBig) return NextResponse.json({ error: `${tooBig.name} 5 MB'den büyük.` }, { status: 400 });

  const images: string[] = [];
  // Yorum kaydedilemezse yazılan görseller silinir: diskte sahipsiz dosya kalmaz.
  const discard = () => Promise.all(images.map(deleteProductImage)).catch(() => undefined);
  for (const file of files) {
    try {
      images.push(await saveProductImage(Buffer.from(await file.arrayBuffer())));
    } catch (error) {
      await discard();
      if (error instanceof ImageRejected) return NextResponse.json({ error: `${file.name}: ${error.message}` }, { status: 400 });
      console.error("[yorum] görsel kaydedilemedi", error);
      return NextResponse.json({ error: "Görsel kaydedilemedi. Tekrar dene." }, { status: 500 });
    }
  }

  const error = await submitReview(customer, { ...parsed.data, images }).catch(async (failure) => {
    await discard();
    throw failure;
  });
  if (error) {
    await discard();
    return NextResponse.json({ error }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
