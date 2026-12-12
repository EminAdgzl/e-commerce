// virtual: kargoyla gönderilmeyen kalem (hediye kartı).
export type PaymentItem = { id: string; name: string; category: string; priceKurus: number; virtual?: boolean };

export type PaymentRequest = {
  reference: string;
  amountKurus: number;
  orderNumber: string;
  callbackUrl: string;
  buyer: {
    id: string;
    fullName: string;
    email: string;
    phone: string;
    ip: string | null;
  };
  address: { fullName: string; line: string; district: string; city: string };
  // Toplamı amountKurus'a eşittir; kargo da bir kalemdir, indirimler dağıtılmıştır.
  items: PaymentItem[];
};

export type PaymentStart = { redirectUrl: string; token?: string };

export type PaymentTransaction = { itemId: string; paymentTransactionId: string; paidKurus: number };

export type PaymentCallback = {
  reference: string;
  success: boolean;
  amountKurus: number | null;
  failureReason: string | null;
  providerPaymentId?: string;
  transactions?: PaymentTransaction[];
  /**
   * Sonuç henüz kesin değil: sağlayıcıya ulaşılamadı veya ödeme incelemede.
   * Sipariş değişmez; kesin sonuç sonraki bildirimle gelir.
   */
  pending?: { reason: string; holdForReview: boolean };
};

export type PaymentLookup = (token: string) => Promise<{ reference: string; orderNumber: string } | null>;

export interface PaymentProvider {
  name: string;
  /** Müşterinin ödeme için yönlendirileceği adresi döner. Kart bilgisi sitemize hiç gelmez. */
  start(request: PaymentRequest): Promise<PaymentStart>;
  /** Sağlayıcıdan gelen bildirimi doğrular; doğrulanamazsa null döner. */
  verifyCallback(form: FormData, lookup: PaymentLookup): Promise<PaymentCallback | null>;
  /** Kalem bazlı para iadesi. "unknown": yanıt alınamadı, para çıkmış olabilir, tekrar denenmemeli. */
  refund?(request: { paymentTransactionId: string; amountKurus: number; conversationId: string }): Promise<"ok" | "unknown" | { error: string }>;
}
