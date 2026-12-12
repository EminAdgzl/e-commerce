import { NextResponse, type NextRequest } from "next/server";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { clientIp } from "@/lib/promotions/attempts";
import { removeSubscription, saveSubscription, validEndpoint } from "@/lib/push";
import { takeToken } from "@/lib/rate-limit";

async function endpointOf(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { endpoint?: unknown } | null;
  return typeof body?.endpoint === "string" && validEndpoint(body.endpoint) ? body.endpoint : null;
}

/** Cihazın bildirim aboneliğini kaydeder; giriş yapmışsa müşteriye bağlar. */
export async function POST(request: NextRequest) {
  if (!takeToken(`push-abone:${clientIp(request.headers) ?? "?"}`, 20, 60 * 60 * 1000)) return NextResponse.json({ error: "Çok fazla istek" }, { status: 429 });
  const endpoint = await endpointOf(request);
  if (!endpoint) return NextResponse.json({ error: "Geçersiz abonelik" }, { status: 400 });
  const customer = await getCurrentCustomer();
  await saveSubscription(endpoint, customer?.id ?? null);
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const endpoint = await endpointOf(request);
  if (endpoint) await removeSubscription(endpoint);
  return NextResponse.json({ ok: true });
}
