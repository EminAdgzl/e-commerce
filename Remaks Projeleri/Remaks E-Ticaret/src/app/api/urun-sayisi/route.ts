import { NextResponse, type NextRequest } from "next/server";
import { listProducts } from "@/lib/catalog";
import { parseFilters, type RawParams } from "@/lib/listing-filters";

/**
 * Vitrindeki ve filtre panelindeki canlı "N ürün" sayıları: arama sayfasıyla aynı filtreleri kullanır,
 * sayı tutarlı kalır. Kategori sayfasındaki panel kategori numaralarını `kategoriler=1,2` ile gönderir.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const params: RawParams = {};
  for (const key of new Set(searchParams.keys())) params[key] = searchParams.getAll(key);
  const categoryIds = (searchParams.get("kategoriler") ?? "")
    .split(",")
    .map((value) => Number.parseInt(value, 10))
    .filter((value) => Number.isInteger(value) && value > 0)
    .slice(0, 50);
  const { total } = await listProducts({ ...parseFilters(params), ...(categoryIds.length ? { categoryIds } : {}), page: 1, perPage: 1 });
  return NextResponse.json({ total });
}
