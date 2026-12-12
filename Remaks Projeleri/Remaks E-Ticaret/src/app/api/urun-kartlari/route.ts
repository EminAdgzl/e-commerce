import { NextResponse, type NextRequest } from "next/server";
import { listCardsByIds } from "@/lib/catalog";

/** Son bakılanlar gibi tarayıcıda tutulan listeler için ürün kartları. */
export async function GET(request: NextRequest) {
  const ids = (request.nextUrl.searchParams.get("ids") ?? "")
    .split(",")
    .map((value) => Number.parseInt(value, 10))
    .filter((value) => Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647)
    .slice(0, 12);
  return NextResponse.json({ products: await listCardsByIds(ids) });
}
