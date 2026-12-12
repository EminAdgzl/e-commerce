import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { listReviewsPage, REVIEW_SORTS } from "@/lib/reviews";

const schema = z.object({
  urun: z.coerce.number().int().positive().max(2_147_483_647),
  sayfa: z.coerce.number().int().min(1).max(10_000).default(1),
  sirala: z.enum(REVIEW_SORTS).default("yeni"),
  puan: z.coerce.number().int().min(1).max(5).optional(),
  foto: z.enum(["1"]).optional(),
  q: z.string().max(60).default(""),
});

/** Ürün sayfasındaki değerlendirme listesi: sayfalı, süzülebilir. Herkese açık, yalnızca onaylı yorumlar. */
export async function GET(request: NextRequest) {
  const parsed = schema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const { urun, sayfa, sirala, puan, foto, q } = parsed.data;
  const page = await listReviewsPage(urun, { page: sayfa, sort: sirala, rating: puan ?? null, photos: foto === "1", q });
  return NextResponse.json(page, { headers: { "Cache-Control": "public, max-age=60" } });
}
