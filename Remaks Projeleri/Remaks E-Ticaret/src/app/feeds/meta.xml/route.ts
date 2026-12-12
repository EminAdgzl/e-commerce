import { buildProductFeed } from "@/lib/product-feed";

// Meta (Facebook/Instagram) kataloğu: görseller JPEG. Saatte bir yenilenir.
export const revalidate = 3600;

export async function GET() {
  return new Response(await buildProductFeed("meta"), { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
