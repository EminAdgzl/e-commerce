import { asc, eq, or, sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { productImages, products, variants } from "@/db/schema";
import { logAudit } from "@/lib/activity";
import { getAdmin, isAdmin } from "@/lib/auth";
import { ImageRejected, saveProductImage } from "@/lib/media";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_IMAGES = 20;

/** Dosya adından kodu çıkarır: "RMK-12-BEY_2.jpg" önce tam ad, sonra sıra eki atılmış haliyle aranır. */
function codesFromFileName(fileName: string) {
  const base = fileName.replace(/\.[^.]+$/, "").trim();
  const withoutOrder = base.replace(/[-_ ]\(?\d{1,2}\)?$/, "");
  return [...new Set([base, withoutOrder])].filter(Boolean);
}

/** Toplu yükleme: dosya adı stok kodu, barkod veya model koduyla eşleşen ürüne eklenir. */
export async function POST(request: NextRequest) {
  if (!(await isAdmin("products"))) return NextResponse.json({ error: "Oturumun kapanmış. Tekrar giriş yap." }, { status: 401 });
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 403 });
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get("dosya");
  if (!(file instanceof File)) return NextResponse.json({ error: "Dosya seç." }, { status: 400 });
  if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: "Dosya 10 MB'den büyük." }, { status: 400 });

  let match: { productId: number; name: string; colorName: string | null } | null = null;
  for (const code of codesFromFileName(file.name)) {
    const [variant] = await db
      .select({ productId: variants.productId, name: products.name, colorName: variants.colorName })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(or(eq(variants.sku, code), eq(variants.barcode, code)))
      .limit(1);
    if (variant) {
      match = variant;
      break;
    }
    const [model] = await db.select({ productId: products.id, name: products.name }).from(products).where(eq(products.modelCode, code)).orderBy(asc(products.id)).limit(1);
    if (model) {
      match = { ...model, colorName: null };
      break;
    }
  }
  if (!match) return NextResponse.json({ error: "Dosya adı hiçbir stok kodu, barkod veya model koduyla eşleşmedi." }, { status: 404 });
  const { productId, name, colorName } = match;

  let path: string;
  try {
    path = await saveProductImage(Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    if (error instanceof ImageRejected) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[görsel] kaydedilemedi", error);
    return NextResponse.json({ error: "Görsel kaydedilemedi. Tekrar dene." }, { status: 500 });
  }

  const actor = (await getAdmin())?.name ?? "Panel";
  const added = await db.transaction(async (tx) => {
    // Ürün kilitlenir: aynı anda yüklenen dosyalar sıra numarasında çakışmaz.
    await tx.select({ id: products.id }).from(products).where(eq(products.id, productId)).for("update");
    const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(productImages).where(eq(productImages.productId, productId));
    if (count >= MAX_IMAGES) return false;
    await tx.insert(productImages).values({ productId, path, colorName, sortOrder: count });
    await tx.update(products).set({ updatedAt: new Date() }).where(eq(products.id, productId));
    await logAudit(tx, actor, "product", productId, `Görsel eklendi: ${file.name}`);
    return true;
  });
  if (!added) return NextResponse.json({ error: `${name} ürününde zaten ${MAX_IMAGES} görsel var.` }, { status: 400 });
  return NextResponse.json({ productName: name });
}
