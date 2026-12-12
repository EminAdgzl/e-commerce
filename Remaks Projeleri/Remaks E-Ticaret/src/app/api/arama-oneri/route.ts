import { NextResponse, type NextRequest } from "next/server";
import { searchSuggestions } from "@/lib/merchandising";

/** Arama kutusu yazarken gelen öneriler. */
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 100);
  return NextResponse.json(await searchSuggestions(q));
}
