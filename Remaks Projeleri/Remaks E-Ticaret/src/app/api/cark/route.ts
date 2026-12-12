import { NextResponse, type NextRequest } from "next/server";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { clientIp } from "@/lib/promotions/attempts";
import { recentSpin, spinWheel } from "@/lib/wheel-spin";

/** Üyenin çark durumu: son 24 saatte çevirdiyse ödülü ve bir sonraki çevirme zamanı. */
export async function GET() {
  const customer = await getCurrentCustomer();
  if (!customer) return NextResponse.json({ loggedIn: false });
  return NextResponse.json({ loggedIn: true, spin: await recentSpin(customer.id) });
}

/** Çarkı çevirir. Yalnızca üyeler, 24 saatte bir. Ödülü sunucu seçer; tarayıcı yalnızca sonucu gösterir. */
export async function POST(request: NextRequest) {
  const customer = await getCurrentCustomer();
  if (!customer) return NextResponse.json({ error: "Çarkı çevirmek için giriş yap." }, { status: 401 });
  const result = await spinWheel({ customerId: customer.id, email: customer.email, ip: clientIp(request.headers) });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}
