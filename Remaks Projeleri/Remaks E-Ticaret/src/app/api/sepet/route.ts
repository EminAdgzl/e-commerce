import { QTY_LIMIT } from "@/lib/quantity";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { buildQuote } from "@/lib/checkout/quote";
import { clientIp, COUPON_BLOCKED, couponAttemptsBlocked, noteCouponResult } from "@/lib/promotions/attempts";
import { rememberCart } from "@/lib/saved-cart";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { expireGifts } from "@/lib/gift-lots";

const schema = z.object({
  items: z
    .array(z.object({ variantId: z.number().int().positive().max(2_147_483_647), quantity: z.number().int().min(1).max(QTY_LIMIT) }))
    .max(100),
  couponCode: z.string().max(60).nullable().optional(),
  email: z.string().email().max(200).nullable().optional(),
  usePoints: z.boolean().optional(),
  paymentMethod: z.enum(["card", "bank_transfer"]).optional(),
});

/** Sepetin güncel fiyatını hesaplar. İstemcinin gönderdiği tutarlara hiç güvenilmez. */
export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz sepet" }, { status: 400 });
  const customer = await getCurrentCustomer();
  if (customer) await expireGifts(customer.id);
  const ip = clientIp(request.headers);
  const code = parsed.data.couponCode?.trim() || null;
  const blocked = code ? await couponAttemptsBlocked(ip) : false;
  const quote = await buildQuote(parsed.data.items, blocked ? null : code, {
    customerId: customer?.id ?? null,
    email: parsed.data.email ?? customer?.email ?? null,
    usePoints: parsed.data.usePoints,
    paymentMethod: parsed.data.paymentMethod,
  });
  if (blocked) quote.couponProblem = COUPON_BLOCKED;
  else if (code) await noteCouponResult(ip, quote.couponProblem);
  // Giriş yapan müşterinin sepeti, hatırlatma için saklanır.
  if (customer) await rememberCart(customer.id, parsed.data.items);
  return NextResponse.json({ quote });
}
