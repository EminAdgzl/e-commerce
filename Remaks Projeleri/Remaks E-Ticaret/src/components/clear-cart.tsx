"use client";

import { useEffect } from "react";
import { useCart } from "./cart-context";

/** Ödeme başarılı olunca sepeti boşaltır. */
export function ClearCart() {
  const { clear, ready } = useCart();
  useEffect(() => {
    if (ready) clear();
  }, [ready, clear]);
  return null;
}
