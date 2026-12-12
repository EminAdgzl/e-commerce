"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { db } from "@/db";
import { customers } from "@/db/schema";
import { getCurrentCustomer, registerCustomer } from "@/lib/customer-auth";
import { clientIp } from "@/lib/promotions/attempts";
import { takeToken } from "@/lib/rate-limit";
import { acceptWholesaleQuote, createWholesaleRequest, requestSchema, type WholesaleRequestInput } from "@/lib/wholesale-service";

type SubmitInput = WholesaleRequestInput & { website?: string; password?: string; kvkk?: boolean; marketing?: boolean };
type SubmitResult = { error: string | null; needsLogin?: boolean; token?: string; number?: string; accountCreated?: boolean };

/**
 * Toptan fiyat talebi. Üye değilse aynı adımda hesap açılır (şifreyi müşteri belirler) ve talep
 * hesaba bağlanır; müşteri Hesabım > Toptan tekliflerim'den takip eder.
 * Adres başına saatte 5 talep; gizli alan doluysa (bot) sessizce yok sayılır.
 */
export async function submitWholesaleAction(input: SubmitInput): Promise<SubmitResult> {
  if (input.website) return { error: null, number: "" };
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Bilgileri kontrol et." };
  const ip = clientIp(await headers()) ?? "bilinmiyor";

  const current = await getCurrentCustomer();
  let customerId = current?.id ?? null;
  let accountCreated = false;
  if (!current) {
    const password = typeof input.password === "string" ? input.password : "";
    if (password.length < 8 || password.length > 200) return { error: "Hesabın için en az 8 karakterli bir şifre belirle." };
    if (input.kvkk !== true) return { error: "Devam etmek için aydınlatma metnini onayla." };
    if (!takeToken(`kayit:${ip}`, 5, 60 * 60 * 1000)) return { error: "Bu bağlantıdan çok fazla hesap açıldı. Bir saat sonra tekrar dene." };
    const [firstName, ...rest] = parsed.data.contactName.split(/\s+/);
    const error = await registerCustomer({
      email: parsed.data.email,
      password,
      firstName: firstName.slice(0, 100),
      lastName: (rest.join(" ") || "-").slice(0, 100),
      phone: parsed.data.phone,
      marketingConsent: input.marketing === true,
    });
    // E-posta zaten kayıtlıysa başkasının hesabına talep bağlanmaz: önce giriş yapması istenir.
    if (error) return { error: "Bu e-postayla zaten bir hesabın var. Giriş yapıp talebini oradan gönder; yazdıkların kaybolmaz.", needsLogin: true };
    // getCurrentCustomer istek boyunca önbellekli: yeni hesabın kimliği e-postadan okunur.
    const [created] = await db.select({ id: customers.id }).from(customers).where(eq(customers.email, parsed.data.email)).limit(1);
    customerId = created?.id ?? null;
    accountCreated = true;
  }

  if (!takeToken(`toptan:${ip}`, 5, 60 * 60 * 1000)) {
    return { error: "Çok fazla talep gönderildi. Biraz sonra tekrar dene ya da bizi ara." };
  }
  const created = await createWholesaleRequest(parsed.data, customerId);
  revalidatePath("/hesabim/toptan");
  return { error: null, token: created.token, number: created.number, accountCreated };
}

export async function acceptWholesaleAction(token: string): Promise<{ error: string | null }> {
  if (typeof token !== "string") return { error: "Teklif bulunamadı." };
  const error = await acceptWholesaleQuote(token);
  if (!error) {
    revalidatePath(`/toptan/teklif/${token}`);
    revalidatePath("/hesabim/toptan");
  }
  return { error };
}
