"use client";

import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useCart } from "./cart-context";

/**
 * Siparişi tekrarla: siparişteki ürünler aynı adetlerle sepete eklenir ve sepet açılır.
 * Satıştan kalkan ürün sepet hesabında kendiliğinden düşer; güncel fiyat sepette görünür.
 */
export function ReorderButton({ items, compact }: { items: { variantId: number; quantity: number }[]; compact?: boolean }) {
  const { add } = useCart();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (items.length === 0) return null;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        for (const item of items) add(item.variantId, item.quantity, false);
        router.push("/sepet");
      }}
      className={compact ? "flex min-h-11 items-center gap-1.5 font-semibold text-accent hover:underline disabled:opacity-60" : "btn btn-ghost disabled:opacity-60"}
    >
      <RotateCcw aria-hidden className="size-4" /> Siparişi tekrarla
    </button>
  );
}
