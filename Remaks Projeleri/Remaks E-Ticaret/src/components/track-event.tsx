"use client";

import { useEffect } from "react";
import { track, type TrackItem } from "@/lib/track";

/**
 * Sayfa açılınca bir kez olay gönderir (ürün görüntüleme, ödemeye geçiş, satın alma).
 * Satın alma aynı sipariş için tarayıcıda bir kez sayılır (sayfa yenilense de).
 */
export function TrackEvent({ event, items, valueKurus, transactionId }: { event: "view_item" | "begin_checkout" | "purchase"; items: TrackItem[]; valueKurus: number; transactionId?: string }) {
  const key = `${event}:${transactionId ?? items.map((item) => item.id).join(",")}`;
  useEffect(() => {
    // Takip kodu izinden sonra yüklenir: kısa bir gecikmeyle gönderilir.
    const timer = setTimeout(() => {
      if (event === "purchase") {
        try {
          const seen = `remaks-izlendi:${transactionId}`;
          if (localStorage.getItem(seen)) return;
          localStorage.setItem(seen, "1");
        } catch {
          // yok say
        }
      }
      track(event, { items, valueKurus, transactionId });
    }, 1200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}
