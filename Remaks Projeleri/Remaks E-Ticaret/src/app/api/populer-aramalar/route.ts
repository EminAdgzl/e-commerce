import { NextResponse } from "next/server";
import { popularSearches } from "@/lib/interest";

/** Arama kutusundaki "Popüler aramalar": birkaç dakika önbellekte tutulur. */
export async function GET() {
  return NextResponse.json({ terms: await popularSearches(8) }, { headers: { "Cache-Control": "public, max-age=300" } });
}
