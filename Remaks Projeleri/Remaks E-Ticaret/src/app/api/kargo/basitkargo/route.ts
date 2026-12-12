import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { syncByProviderId } from "@/lib/shipping/service";

/**
 * Basit Kargo webhook'u (Durum değişikliği ve Kargo hareketi). Basit Kargo imza göndermediği için:
 * 1) adres gizli bir anahtar içerir (?anahtar=BASITKARGO_WEBHOOK_KEY), 2) gövdedeki bilgiye güvenilmez,
 * yalnızca gönderi kimliği alınır ve gönderi Basit Kargo API'sinden okunur.
 */
export async function POST(request: NextRequest) {
  const expected = process.env.BASITKARGO_WEBHOOK_KEY ?? "";
  const given = request.nextUrl.searchParams.get("anahtar") ?? "";
  const ok = expected.length >= 24 && given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!ok) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof body?.id === "string" && /^[A-Za-z0-9-]{3,64}$/.test(body.id) ? body.id : null;
  if (!id) return NextResponse.json({ error: "Gönderi kimliği yok" }, { status: 400 });
  const error = await syncByProviderId(id);
  // Bizde olmayan gönderi (panelden elle açılmış) için 200 dönülür: Basit Kargo boşuna tekrar denemesin.
  return NextResponse.json({ ok: !error || error === "Gönderi bulunamadı.", ...(error ? { note: error } : {}) });
}
