import { NextResponse, type NextRequest } from "next/server";
import { handleProviderCallback } from "@/lib/orders/service";

/**
 * Sağlayıcının sunucudan sunucuya bildirimi. Müşteri ödeyip tarayıcıyı kapatsa da sipariş kaybolmaz.
 * Gövdedeki sonuca güvenilmez: yalnızca token alınır, sonuç sağlayıcıdan yeniden sorulur.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
  if (typeof body?.token !== "string" || !body.token) {
    return NextResponse.json({ error: "Geçersiz bildirim" }, { status: 400 });
  }
  const form = new FormData();
  form.set("token", body.token);
  try {
    await handleProviderCallback(provider, form);
  } catch (error) {
    // 5xx dönülür ki sağlayıcı bildirimi tekrar göndersin.
    console.error(`[ödeme] webhook işlenemedi, sağlayıcı=${provider}`, error);
    return NextResponse.json({ error: "İşlenemedi" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
