import { createHash } from "node:crypto";
import { isLoginLocked, recordLoginFailure } from "@/lib/customer-auth";
import { COUPON_NOT_FOUND } from "./load";

// Sepet her değiştiğinde kod yeniden denenir: giriş sınırından geniş tutulur.
const MAX_WRONG_CODES = 20;

export const COUPON_BLOCKED = "Çok fazla kupon denemesi yapıldı. 15 dakika sonra tekrar dene.";

export { clientIp } from "@/lib/site-url";

const keyOf = (ip: string) => `kupon:${createHash("sha256").update(ip).digest("hex")}`;

/** Kod tahminini yavaşlatır. Adres bilinmiyorsa ortak bir kovaya sayılır (sınır kalkmaz). */
export async function couponAttemptsBlocked(ip: string | null) {
  return isLoginLocked(keyOf(ip ?? "bilinmiyor"), MAX_WRONG_CODES);
}

/** Yalnızca var olmayan kod sayılır: dolmuş kuponu deneyen müşteri cezalanmaz. */
export async function noteCouponResult(ip: string | null, problem: string | null) {
  if (problem === COUPON_NOT_FOUND) await recordLoginFailure(keyOf(ip ?? "bilinmiyor"));
}
