import { and, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { products, variants } from "@/db/schema";
import { recordCartAdd } from "@/lib/interest";
import { takeToken } from "@/lib/rate-limit";
import { clientIp } from "@/lib/site-url";

const schema = z.object({ variantId: z.number().int().positive().max(2_147_483_647) });

/** Günlük sepete eklenme sayacı (ürün sayfasındaki ilgi bilgisi). Kişi bilgisi tutulmaz, hata alışverişi bozmaz. */
export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new NextResponse(null, { status: 400 });
  const [row] = await db
    .select({ productId: variants.productId })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(variants.id, parsed.data.variantId), eq(products.status, "active")))
    .limit(1);
  if (!row) return new NextResponse(null, { status: 204 });
  // Aynı adres aynı ürünü günde bir kez sayar; tek adresten günde en fazla 50 ekleme: sayı şişirilemez.
  const ip = clientIp(request.headers) ?? "bilinmiyor";
  if (!takeToken(`sep:${ip}`, 50, 24 * 60 * 60 * 1000) || !takeToken(`sep:${ip}:${row.productId}`, 1, 24 * 60 * 60 * 1000)) {
    return new NextResponse(null, { status: 204 });
  }
  await recordCartAdd(row.productId);
  return new NextResponse(null, { status: 204 });
}
