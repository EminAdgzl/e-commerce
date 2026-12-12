import { buildProductFeed } from "@/lib/product-feed";

// Katalog saatte bir yenilenir; Google ve Meta da günde birkaç kez çeker.
export const revalidate = 3600;

export async function GET() {
  return new Response(await buildProductFeed(), { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
