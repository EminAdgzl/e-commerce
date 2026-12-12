import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { PaymentCallback, PaymentLookup, PaymentProvider, PaymentRequest, PaymentStart } from "./types";

// iyzico Ödeme Formu (Checkout Form). Kaynak: docs.iyzico.com/en/payment-methods/checkoutform
const INITIALIZE_PATH = "/payment/iyzipos/checkoutform/initialize/auth/ecom";
const RETRIEVE_PATH = "/payment/iyzipos/checkoutform/auth/ecom/detail";
const REFUND_PATH = "/payment/refund";
const SANDBOX_URL = "https://sandbox-api.iyzipay.com";
const TIMEOUT_MS = 15_000;

// iyzico alanı zorunlu tutuyor, kart ödemesi için T.C. kimlik numarası toplamıyoruz.
const PLACEHOLDER_IDENTITY = "11111111111";

export type IyzicoConfig = { apiKey: string; secretKey: string; baseUrl: string };

export function iyzicoConfigFromEnv(): IyzicoConfig | null {
  const apiKey = process.env.IYZICO_API_KEY;
  const secretKey = process.env.IYZICO_SECRET_KEY;
  if (!apiKey || !secretKey) return null;
  const baseUrl = process.env.IYZICO_BASE_URL;
  // Yayında test ortamına düşmemek için adres açıkça verilmeli.
  if (!baseUrl && process.env.NODE_ENV === "production") return null;
  return { apiKey, secretKey, baseUrl: baseUrl ?? SANDBOX_URL };
}

const hmacHex = (value: string, secret: string) => createHmac("sha256", secret).update(value).digest("hex");

export function authorizationHeader(config: Pick<IyzicoConfig, "apiKey" | "secretKey">, path: string, body: string, randomKey: string) {
  const signature = hmacHex(randomKey + path + body, config.secretKey);
  const raw = `apiKey:${config.apiKey}&randomKey:${randomKey}&signature:${signature}`;
  return `IYZWSv2 ${Buffer.from(raw).toString("base64")}`;
}

export function kurusToDecimal(kurus: number) {
  return (kurus / 100).toFixed(2);
}

export function decimalToKurus(value: unknown): number | null {
  const match = /^(\d+)(?:\.(\d{1,8}))?$/.exec(String(value ?? ""));
  if (!match) return null;
  const fraction = (match[2] ?? "").padEnd(3, "0");
  if (Number(fraction.slice(2)) !== 0) return null;
  return Number(match[1]) * 100 + Number(fraction.slice(0, 2));
}

/** İmzada sondaki sıfırlar atılır: "50.00" -> "50", "10.50" -> "10.5". */
export function normalizeSignaturePrice(value: unknown) {
  const text = String(value ?? "");
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

function signatureMatches(expectedParts: unknown[], received: unknown, secretKey: string) {
  if (typeof received !== "string") return false;
  const expected = Buffer.from(hmacHex(expectedParts.map(String).join(":"), secretKey));
  const actual = Buffer.from(received.toLowerCase());
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function initializeSignatureValid(data: IyzicoResponse, secretKey: string) {
  return signatureMatches([data.conversationId, data.token], data.signature, secretKey);
}

export function retrieveSignatureValid(data: IyzicoResponse, secretKey: string) {
  return signatureMatches(
    [
      data.paymentStatus,
      data.paymentId,
      data.currency,
      data.basketId,
      data.conversationId,
      normalizeSignaturePrice(data.paidPrice),
      normalizeSignaturePrice(data.price),
      data.token,
    ],
    data.signature,
    secretKey,
  );
}

export function refundSignatureValid(data: IyzicoResponse, secretKey: string) {
  return signatureMatches(
    [data.paymentId, normalizeSignaturePrice(data.price), data.currency, data.conversationId],
    data.signature,
    secretKey,
  );
}

/** iyzico +90 ile başlayan biçim bekler. */
export function toGsm(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("90") && digits.length === 12) return `+${digits}`;
  if (digits.startsWith("0") && digits.length === 11) return `+9${digits}`;
  if (digits.length === 10) return `+90${digits}`;
  return `+${digits}`;
}

function splitName(fullName: string) {
  const parts = fullName.trim().split(/\s+/);
  const surname = parts.length > 1 ? parts.pop()! : parts[0];
  return { name: parts.join(" "), surname };
}

export function initializeBody(request: PaymentRequest) {
  const { name, surname } = splitName(request.buyer.fullName);
  const address = {
    contactName: request.address.fullName,
    city: request.address.city,
    country: "Turkey",
    address: `${request.address.line} ${request.address.district}/${request.address.city}`,
  };
  const amount = kurusToDecimal(request.amountKurus);
  return {
    locale: "tr",
    conversationId: request.reference,
    price: amount,
    paidPrice: amount,
    currency: "TRY",
    basketId: request.orderNumber,
    paymentGroup: "PRODUCT",
    callbackUrl: request.callbackUrl,
    buyer: {
      id: request.buyer.id,
      name,
      surname,
      identityNumber: PLACEHOLDER_IDENTITY,
      email: request.buyer.email,
      gsmNumber: toGsm(request.buyer.phone),
      registrationAddress: address.address,
      city: request.address.city,
      country: "Turkey",
      ...(request.buyer.ip ? { ip: request.buyer.ip } : {}),
    },
    shippingAddress: address,
    billingAddress: address,
    basketItems: request.items.map((item) => ({
      id: item.id,
      name: item.name,
      category1: item.category,
      itemType: item.virtual ? "VIRTUAL" : "PHYSICAL",
      price: kurusToDecimal(item.priceKurus),
    })),
  };
}

export type IyzicoResponse = {
  status?: string;
  errorCode?: string;
  errorMessage?: string;
  conversationId?: string;
  token?: string;
  paymentPageUrl?: string;
  paymentStatus?: string;
  paymentId?: string | number;
  currency?: string;
  basketId?: string;
  paidPrice?: string | number;
  price?: string | number;
  fraudStatus?: number;
  signature?: string;
  itemTransactions?: { itemId: string; paymentTransactionId: string | number; paidPrice: string | number }[];
};

async function post(config: IyzicoConfig, path: string, payload: unknown): Promise<IyzicoResponse> {
  const body = JSON.stringify(payload);
  const randomKey = `${Date.now()}${randomBytes(8).toString("hex")}`;
  const response = await fetch(config.baseUrl + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: authorizationHeader(config, path, body, randomKey),
      "x-iyzi-rnd": randomKey,
    },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // 5xx "bilinmiyor" demektir, ödeme başarısız sayılmaz.
  if (response.status >= 500) throw new Error(`iyzico HTTP ${response.status}`);
  return (await response.json()) as IyzicoResponse;
}

export function createIyzicoProvider(config: IyzicoConfig): PaymentProvider {
  return {
    name: "iyzico",

    async start(request: PaymentRequest): Promise<PaymentStart> {
      const data = await post(config, INITIALIZE_PATH, initializeBody(request));
      if (data.status !== "success" || !data.token || !data.paymentPageUrl) {
        throw new Error(`iyzico ödeme formu açılamadı: ${data.errorCode ?? "bilinmiyor"} ${data.errorMessage ?? ""}`);
      }
      if (data.conversationId !== request.reference || !initializeSignatureValid(data, config.secretKey)) {
        throw new Error("iyzico yanıtının imzası doğrulanamadı");
      }
      return { redirectUrl: data.paymentPageUrl, token: data.token };
    },

    /** Bildirimdeki hiçbir bilgiye güvenilmez: sonuç token ile iyzico'dan sorulur. */
    async verifyCallback(form: FormData, lookup: PaymentLookup): Promise<PaymentCallback | null> {
      const token = String(form.get("token") ?? "");
      if (!token) return null;
      const known = await lookup(token);
      if (!known) return null;

      let data: IyzicoResponse;
      try {
        data = await post(config, RETRIEVE_PATH, { locale: "tr", conversationId: known.reference, token });
      } catch (error) {
        console.error(`[iyzico] sonuç sorgulanamadı, sipariş=${known.orderNumber}`, error);
        return {
          reference: known.reference,
          success: false,
          amountKurus: null,
          failureReason: null,
          pending: { reason: "iyzico'ya ulaşılamadı, sonuç doğrulanacak", holdForReview: false },
        };
      }

      const failed = (reason: string): PaymentCallback => ({
        reference: known.reference,
        success: false,
        amountKurus: null,
        failureReason: reason,
      });

      if (data.status !== "success") return failed(data.errorMessage ?? "Ödeme reddedildi");
      if (!retrieveSignatureValid(data, config.secretKey)) {
        console.error(`[iyzico] yanıt imzası geçersiz, sipariş=${known.orderNumber}`);
        return null;
      }
      if (data.conversationId !== known.reference || data.basketId !== known.orderNumber || data.currency !== "TRY") {
        console.error(`[iyzico] yanıt siparişle eşleşmiyor, sipariş=${known.orderNumber}`);
        return null;
      }
      if (data.paymentStatus === "FAILURE") return failed(data.errorMessage ?? "Ödeme reddedildi");
      if (data.paymentStatus !== "SUCCESS") {
        return {
          reference: known.reference,
          success: false,
          amountKurus: null,
          failureReason: null,
          pending: { reason: `Ödeme tamamlanmadı: ${data.paymentStatus ?? "bilinmiyor"}`, holdForReview: false },
        };
      }
      if (data.fraudStatus === -1) return failed("iyzico güvenlik incelemesinde reddedildi");
      if (data.fraudStatus !== 1) {
        // iyzico: yalnızca 1 ise kargolanır; 0 ise bildirim beklenir.
        return {
          reference: known.reference,
          success: false,
          amountKurus: null,
          failureReason: null,
          pending: { reason: "Ödeme iyzico güvenlik incelemesinde", holdForReview: true },
        };
      }
      return {
        reference: known.reference,
        success: true,
        // price karşılaştırılır: paidPrice vade farkıyla daha yüksek olabilir.
        amountKurus: decimalToKurus(data.price),
        failureReason: null,
        providerPaymentId: data.paymentId === undefined ? undefined : String(data.paymentId),
        transactions: (data.itemTransactions ?? []).map((item) => ({
          itemId: String(item.itemId),
          paymentTransactionId: String(item.paymentTransactionId),
          paidKurus: decimalToKurus(item.paidPrice) ?? 0,
        })),
      };
    },

    async refund({ paymentTransactionId, amountKurus, conversationId }) {
      let data: IyzicoResponse;
      try {
        data = await post(config, REFUND_PATH, {
          locale: "tr",
          conversationId,
          paymentTransactionId,
          price: kurusToDecimal(amountKurus),
          currency: "TRY",
        });
      } catch (error) {
        // Bağlantı koptuysa para çıkmış olabilir: başarısız sayılmaz.
        console.error(`[iyzico] iade yanıtı alınamadı, işlem=${paymentTransactionId}`, error);
        return "unknown";
      }
      if (data.status !== "success") return { error: data.errorMessage ?? "iyzico iadeyi reddetti." };
      if (!refundSignatureValid(data, config.secretKey) || data.conversationId !== conversationId) {
        console.error(`[iyzico] iade yanıtı imzası geçersiz, işlem=${paymentTransactionId}`);
        return "unknown";
      }
      return "ok";
    },
  };
}
