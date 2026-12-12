import { createHmac, timingSafeEqual } from "node:crypto";
import { createIyzicoProvider, iyzicoConfigFromEnv } from "./iyzico";
import type { PaymentProvider } from "./types";
import { isLocalSite } from "@/lib/site-url";

export type { PaymentCallback, PaymentItem, PaymentLookup, PaymentProvider, PaymentRequest } from "./types";

function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error("SESSION_SECRET en az 32 karakter olmalı");
  return value;
}

export function signTestPayment(reference: string, amountKurus: number, result: string) {
  return createHmac("sha256", secret()).update(`test-odeme:${reference}:${amountKurus}:${result}`).digest("base64url");
}

function safeEqual(a: string, b: string) {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Geliştirme için sahte sağlayıcı: gerçek para çekmez, kart bilgisi almaz.
 * Yayın ortamında çalışması engellidir.
 */
const testProvider: PaymentProvider = {
  name: "test",
  async start({ reference, amountKurus, orderNumber }) {
    const query = new URLSearchParams({ ref: reference, tutar: String(amountKurus), siparis: orderNumber });
    return { redirectUrl: `/odeme/test?${query}` };
  },
  async verifyCallback(form) {
    const reference = String(form.get("ref") ?? "");
    const amountKurus = Number(form.get("tutar"));
    const result = String(form.get("sonuc") ?? "");
    const signature = String(form.get("imza") ?? "");
    if (!reference || !Number.isSafeInteger(amountKurus) || (result !== "basarili" && result !== "basarisiz")) return null;
    if (!safeEqual(signature, signTestPayment(reference, amountKurus, result))) return null;
    return {
      reference,
      amountKurus,
      success: result === "basarili",
      failureReason: result === "basarili" ? null : "Test kartı reddedildi",
    };
  },
};

export function isTestPaymentAllowed() {
  // Yayında test ödemesi bedava ürün demektir: hiçbir ayarla açılamaz. Site gerçek bir alan
  // adındaysa (APP_URL localhost değilse) `next dev` ile açılmış olsa bile kapalıdır.
  return process.env.NODE_ENV !== "production" && isLocalSite();
}

export function getProvider(name: string): PaymentProvider | null {
  if (name === "test") return isTestPaymentAllowed() ? testProvider : null;
  if (name === "iyzico") {
    const config = iyzicoConfigFromEnv();
    return config ? createIyzicoProvider(config) : null;
  }
  return null;
}

/** Yapılandırma eksikse null döner: ödeme almadan sipariş oluşturulmaz. */
export function activeProvider(): PaymentProvider | null {
  return getProvider(process.env.PAYMENT_PROVIDER ?? "test");
}

/** Sağlayıcının müşteriyi geri göndereceği site adresi. */
export function siteUrl() {
  // Yayında istek başlığından alınmaz: başlık sahte olabilir.
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}
