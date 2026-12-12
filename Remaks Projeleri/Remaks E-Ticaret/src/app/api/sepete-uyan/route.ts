import { NextResponse, type NextRequest } from "next/server";
import { cartSuggestions } from "@/lib/merchandising";

const MAX_INT = 2_147_483_647;

/** Sepete önerilen ürünler. Yalnızca yayındaki ürün bilgisi döner. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const ids = (params.get("v") ?? "")
    .split(",")
    .map((value) => Number.parseInt(value, 10))
    .filter((value) => Number.isSafeInteger(value) && value > 0 && value <= MAX_INT)
    .slice(0, 30);
  const need = Number.parseInt(params.get("need") ?? "0", 10);
  const limit = Math.max(1, Math.min(Number.parseInt(params.get("n") ?? "3", 10) || 3, 8));
  return NextResponse.json({ products: await cartSuggestions(ids, Number.isSafeInteger(need) && need > 0 && need <= MAX_INT ? need : 0, limit) });
}
