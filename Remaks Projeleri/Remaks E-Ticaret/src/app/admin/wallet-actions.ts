"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { parseTlToKurus } from "@/lib/money";
import { formatPoints } from "@/lib/points";
import { GIFT_MAX_KURUS, giftWallet, groupCustomerIds } from "@/lib/wallet";

const schema = z.object({
  target: z.enum(["customer", "group"]),
  id: z.number().int().positive().max(2_147_483_647),
  amount: z.string().max(20),
  message: z.string().max(300),
});

/** Müşteriye veya bir gruptaki herkese hediye RemiPara tanımlar. */
export async function giftWalletAction(input: z.infer<typeof schema>): Promise<{ error: string | null; text?: string }> {
  const admin = await requireAdmin("customers");
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: "Geçersiz istek." };
  const kurus = parseTlToKurus(parsed.data.amount);
  if (!kurus || kurus < 1_00) return { error: "Tutar yaz. Örnek: 50" };
  if (kurus > GIFT_MAX_KURUS) return { error: `Tek seferde en fazla ${formatPoints(GIFT_MAX_KURUS)} verilebilir.` };
  const ids = parsed.data.target === "customer" ? [parsed.data.id] : await groupCustomerIds(parsed.data.id);
  if (!ids.length) return { error: "Bu grupta müşteri yok." };
  const given = await giftWallet({ customerIds: ids, amountKurus: kurus, message: parsed.data.message, actor: admin.name });
  revalidatePath("/admin/musteriler");
  revalidatePath("/admin/musteri-gruplari");
  return { error: null, text: `${given} müşteriye ${formatPoints(kurus)} yüklendi, e-posta gönderildi.` };
}
