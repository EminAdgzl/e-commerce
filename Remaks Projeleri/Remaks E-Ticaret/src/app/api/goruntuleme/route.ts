import { and, eq, sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { productDailyViews, products } from "@/db/schema";
import { takeToken } from "@/lib/rate-limit";
import { clientIp } from "@/lib/site-url";

const schema = z.object({ productId: z.number().int().positive().max(2_147_483_647) });

/** Günlük görüntülenme sayacı. Kişi bilgisi tutulmaz, hata alışverişi bozmaz. */
export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new NextResponse(null, { status: 400 });
  const { productId } = parsed.data;
  // Aynı ziyaretçi aynı ürünü 6 saatte bir kez sayar; tek adresten günde en fazla 300 görüntülenme.
  const ip = clientIp(request.headers) ?? "bilinmiyor";
  if (!takeToken(`gor:${ip}`, 300, 24 * 60 * 60 * 1000) || !takeToken(`gor:${ip}:${productId}`, 1, 6 * 60 * 60 * 1000)) {
    return new NextResponse(null, { status: 204 });
  }
  const [exists] = await db.select({ id: products.id }).from(products).where(and(eq(products.id, productId), eq(products.status, "active"))).limit(1);
  if (!exists) return new NextResponse(null, { status: 204 });
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  await db
    .insert(productDailyViews)
    .values({ productId, day, views: 1 })
    .onConflictDoUpdate({
      target: [productDailyViews.productId, productDailyViews.day],
      set: { views: sql`${productDailyViews.views} + 1` },
    });
  return new NextResponse(null, { status: 204 });
}
