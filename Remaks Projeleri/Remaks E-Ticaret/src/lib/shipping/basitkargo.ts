/**
 * Basit Kargo REST API istemcisi (https://basitkargo.com/api).
 * Anahtar yalnızca .env.local içindeki BASITKARGO_TOKEN'dan okunur; koda ve veritabanına yazılmaz.
 */

const DEFAULT_BASE = "https://basitkargo.com/api";
const TIMEOUT_MS = 90_000;

export class BasitKargoError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function basitKargoConfigured() {
  return Boolean(process.env.BASITKARGO_TOKEN);
}

function base() {
  const url = process.env.BASITKARGO_BASE_URL || DEFAULT_BASE;
  if (!/^https:\/\//.test(url)) throw new Error("BASITKARGO_BASE_URL https ile başlamalı.");
  return url.replace(/\/$/, "");
}

async function request<T>(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
  const token = process.env.BASITKARGO_TOKEN;
  if (!token) throw new BasitKargoError("Basit Kargo bağlı değil: .env.local içine BASITKARGO_TOKEN yazılmalı.", 0);
  const response = await fetch(`${base()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  const text = await response.text();
  if (!response.ok) {
    // Hata gövdesi belgelenmemiş: anlamlı bir mesaj varsa alınır, yoksa durum kodu yazılır.
    let message = `Basit Kargo isteği başarısız (${response.status}).`;
    try {
      const parsed = JSON.parse(text) as { message?: string; error?: string; detail?: string };
      const detail = parsed.message ?? parsed.error ?? parsed.detail;
      if (detail) message = `Basit Kargo: ${String(detail).slice(0, 300)}`;
    } catch {
      if (text && text.length < 300) message = `Basit Kargo: ${text}`;
    }
    if (response.status === 429) message = "Basit Kargo çok fazla istek aldı, biraz sonra tekrar dene.";
    if (response.status === 401 || response.status === 403) message = "Basit Kargo anahtarı geçersiz veya yetkisiz. BASITKARGO_TOKEN'ı kontrol et.";
    throw new BasitKargoError(message, response.status);
  }
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}

export type BkPackage = { height: number; width: number; depth: number; weight: number };

export type BkOrderInput = {
  handlerCode: string;
  content: { name: string; code: string; items: { name: string; code: string; quantity: string }[]; packages: BkPackage[] };
  client: { name: string; phone: string; email?: string; city: string; town: string; address: string };
  addressId?: string;
};

export type BkTrace = { status?: string; time?: string; location?: string };

export type BkOrder = {
  id: string;
  barcode: string | null;
  status: string;
  shipmentInfo?: { handler?: { name?: string; code?: string } | null; handlerShipmentCode?: string | null; lastState?: string | null } | null;
  priceInfo?: { totalCost?: number; shipmentFee?: number; price?: number } | null;
  content?: { totalDesiKg?: number } | null;
  traces?: BkTrace[] | null;
};

export type BkQuote = {
  handlerCode: string;
  handler?: string;
  handlerLogo?: string;
  fee?: number;
  codFee?: number;
  price?: number;
  duration?: number;
  disabled?: boolean;
};

/** Sipariş + barkod tek adımda. Aynı anahtarla tekrar gönderilirse ikinci gönderi açılmaz. */
export function createOrderWithBarcode(input: BkOrderInput, idempotencyKey: string) {
  return request<BkOrder>("POST", "/v2/order/barcode", { ...input, type: "OUTGOING" }, idempotencyKey);
}

export function getOrder(id: string) {
  return request<BkOrder>("GET", `/v2/order/${encodeURIComponent(id)}`);
}

export type BkAddressQuote = {
  handlerCode: string;
  handler?: string;
  logo?: string;
  available?: boolean;
  price?: { total?: number; shipmentFee?: number };
  estimatedDeliveryDays?: number;
  reasons?: string[];
};

/**
 * Adrese göre fiyat: gönderen (Basit Kargo'daki adresin) ve alıcı şehir/ilçesine bakar, şehir içi
 * gönderide şehir içi fiyatı verir. Koliler ayrı ayrı ücretlendirilir (her koli bir gönderi parçası).
 */
export function quotesForAddress(input: { packages: BkPackage[]; recipient: { city: string; town: string }; addressId?: string }) {
  return request<{ quotes?: BkAddressQuote[]; basis?: { pricingBasis?: string; totalDesiKg?: number } }>("POST", "/v2/quotes", {
    packages: input.packages,
    recipient: input.recipient,
    paymentMethod: "ADVANCE",
    ...(input.addressId ? { sender: { addressId: input.addressId } } : {}),
  });
}

/** Şubeye teslim edilmemiş barkodu iptal eder; ücret bakiyeye döner, sipariş taslağa geçer. */
export function cancelBarcode(barcode: string) {
  return request<void>("DELETE", `/order/barcode/${encodeURIComponent(barcode)}`);
}

export function deleteDraftOrder(id: string) {
  return request<void>("DELETE", `/order/${encodeURIComponent(id)}`);
}

/** Kargo etiketi (SVG). */
export async function labelSvg(id: string) {
  return request<string>("GET", `/label/svg/${encodeURIComponent(id)}`);
}

export function accountBalance() {
  return request<number>("GET", "/firm/balance");
}
