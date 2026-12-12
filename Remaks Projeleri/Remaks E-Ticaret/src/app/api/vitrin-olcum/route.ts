import { NextResponse, type NextRequest } from "next/server";
import { isHomeSection, recordSectionEvents } from "@/lib/home-sections";
import { clientIp } from "@/lib/site-url";
import { takeToken } from "@/lib/rate-limit";

/** Ana sayfa bölüm ölçümü (sendBeacon). Kişi bilgisi alınmaz; bilinmeyen bölüm adı yok sayılır. */
export async function POST(request: NextRequest) {
  if (!takeToken(`vitrin-olcum:${clientIp(request.headers) ?? "?"}`, 120, 60 * 60 * 1000)) return new NextResponse(null, { status: 204 });
  const body = (await request.json().catch(() => null)) as { events?: unknown } | null;
  const events = (Array.isArray(body?.events) ? body.events : [])
    .slice(0, 40)
    .flatMap((event: { s?: unknown; k?: unknown }) => (isHomeSection(event?.s) && (event.k === "v" || event.k === "c") ? [{ section: event.s, kind: event.k === "v" ? ("view" as const) : ("click" as const) }] : []));
  if (events.length) await recordSectionEvents(events);
  return new NextResponse(null, { status: 204 });
}
