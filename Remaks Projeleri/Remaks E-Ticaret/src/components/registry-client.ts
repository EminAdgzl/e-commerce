"use client";

// Listeden sepete eklenen ürünler tarayıcıda hatırlanır; ödeme adımında sipariş listeye bağlanır.
const KEY = "remaks-liste";
const TTL_MS = 14 * 24 * 3600_000;

export type RegistryContext = { token: string; title: string; variantIds: number[]; at: number };

export function readRegistryContext(): RegistryContext | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null") as RegistryContext | null;
    if (!value || Date.now() - value.at > TTL_MS) return null;
    return value;
  } catch {
    return null;
  }
}

export function rememberRegistryItem(token: string, title: string, variantId: number) {
  try {
    const current = readRegistryContext();
    const ids = current?.token === token ? current.variantIds : [];
    localStorage.setItem(KEY, JSON.stringify({ token, title, variantIds: [...new Set([...ids, variantId])], at: Date.now() }));
  } catch {
    // Saklanamazsa sipariş listeye bağlanmaz; alışveriş yine olur.
  }
}

export function forgetRegistry() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // yok say
  }
}
