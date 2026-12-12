import { NextResponse, type NextRequest } from "next/server";
import { handleProviderCallback } from "@/lib/orders/service";
import { siteUrl } from "@/lib/payments";

/** Müşteri ödeme sayfasından buraya döner. Tekrar gelse de sonuç değişmez. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const form = await request.formData().catch(() => null);
  const outcome = form ? await handleProviderCallback(provider, form) : null;
  if (!outcome) console.warn(`[ödeme] doğrulanamayan bildirim, sağlayıcı=${provider}`);
  return NextResponse.redirect(new URL(outcome?.orderUrl ?? "/odeme/dogrulanamadi", siteUrl()), 303);
}
