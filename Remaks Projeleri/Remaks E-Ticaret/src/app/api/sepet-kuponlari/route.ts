import { QTY_LIMIT } from "@/lib/quantity";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { offeredCoupons } from "@/lib/offered-coupons";

const schema = z.object({
  items: z
    .array(z.object({ variantId: z.number().int().positive().max(2_147_483_647), quantity: z.number().int().min(1).max(QTY_LIMIT) }))
    .max(100),
});

/** Sepete önerilen kuponlar. Kod denemesi kabul etmez, yalnızca izin verilmiş kodları döndürür. */
export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz sepet" }, { status: 400 });
  const customer = await getCurrentCustomer();
  const coupons = await offeredCoupons(parsed.data.items, { customerId: customer?.id ?? null, email: customer?.email ?? null });
  return NextResponse.json({ coupons });
}
