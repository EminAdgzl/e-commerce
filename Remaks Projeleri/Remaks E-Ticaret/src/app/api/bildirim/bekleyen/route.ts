import { NextResponse, type NextRequest } from "next/server";
import { clientIp } from "@/lib/promotions/attempts";
import { takePendingFor, validEndpoint } from "@/lib/push";
import { takeToken } from "@/lib/rate-limit";

/**
 * Arka plan betiği (sw.js) sinyal alınca buradan bildirimin içeriğini çeker. Abonelik adresi tahmin
 * edilemez bir anahtar gibi çalışır; yalnızca o cihazın bildirimleri döner.
 */
export async function POST(request: NextRequest) {
  if (!takeToken(`push-bekleyen:${clientIp(request.headers) ?? "?"}`, 60, 60 * 60 * 1000)) return NextResponse.json({ messages: [] }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint !== "string" || !validEndpoint(body.endpoint)) return NextResponse.json({ messages: [] });
  const messages = await takePendingFor(body.endpoint);
  return NextResponse.json({ messages: messages.map(({ title, body: text, url }) => ({ title, body: text, url })) });
}
