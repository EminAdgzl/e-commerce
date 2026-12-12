// Satış olayları: GA4 (e-ticaret olay adları) ve Meta Pixel (standart olaylar). Takip kodu
// yüklenmemişse (kimlik yok ya da çerez izni yok) hiçbir şey göndermez.
export type TrackItem = { id: string; name: string; priceKurus: number; quantity?: number; variant?: string };

const META: Record<string, string> = { view_item: "ViewContent", add_to_cart: "AddToCart", begin_checkout: "InitiateCheckout", purchase: "Purchase" };

export function track(event: "view_item" | "add_to_cart" | "begin_checkout" | "purchase", data: { items: TrackItem[]; valueKurus: number; transactionId?: string }) {
  if (typeof window === "undefined") return;
  const value = Math.round(data.valueKurus) / 100;
  window.gtag?.("event", event, {
    currency: "TRY",
    value,
    ...(data.transactionId ? { transaction_id: data.transactionId } : {}),
    items: data.items.map((item) => ({ item_id: item.id, item_name: item.name, item_variant: item.variant, price: item.priceKurus / 100, quantity: item.quantity ?? 1 })),
  });
  window.fbq?.(
    "track",
    META[event],
    { currency: "TRY", value, content_type: "product", content_ids: data.items.map((item) => item.id), num_items: data.items.reduce((sum, item) => sum + (item.quantity ?? 1), 0) },
    data.transactionId ? { eventID: `purchase-${data.transactionId}` } : undefined,
  );
}
