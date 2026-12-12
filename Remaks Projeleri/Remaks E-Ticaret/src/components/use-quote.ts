"use client";

import { useEffect, useState } from "react";
import type { Quote } from "@/lib/checkout/quote";
import { useCart } from "./cart-context";

/** Sepetin sunucudaki güncel fiyatı. Kupon veya adet değişince yenilenir. */
export function useQuote(email?: string, paymentMethod: "card" | "bank_transfer" = "card") {
  // Puan kullanımı sepette seçilir ve sepet bağlamında saklanır; sepet ve ödeme aynı seçimi kullanır.
  const { items, ready, coupon, dropMissing, usePoints } = useCart();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);

  const list = Object.entries(items).map(([id, quantity]) => ({ variantId: Number(id), quantity }));
  const signature = JSON.stringify([list, coupon, email ?? null, usePoints, paymentMethod, version]);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const validEmail = email && /^\S+@\S+\.\S+$/.test(email) ? email : null;
    fetch("/api/sepet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: list, couponCode: coupon || null, email: validEmail, usePoints, paymentMethod }),
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json() as Promise<{ quote: Quote }>;
      })
      .then((data) => {
        setQuote(data.quote);
        // Fiyatı sorulan ama artık satılmayan ürünler sepetten de çıkar, sayaç doğru kalsın.
        const sellable = new Set(data.quote.lines.map((line) => line.variantId));
        dropMissing(list.map((line) => line.variantId).filter((id) => !sellable.has(id)));
        setFailed(false);
      })
      .catch((error: Error) => {
        if (error.name !== "AbortError") setFailed(true);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, ready]);

  return { quote, failed, refresh: () => setVersion((v) => v + 1) };
}
