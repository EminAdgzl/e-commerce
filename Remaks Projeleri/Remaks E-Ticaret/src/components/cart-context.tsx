"use client";

import { ShoppingBag } from "lucide-react";
import Link from "next/link";
import { normalizeCode } from "@/lib/text";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { QTY_LIMIT } from "@/lib/quantity";

type CartItems = Record<number, number>;

type CartValue = {
  items: CartItems;
  ready: boolean;
  count: number;
  add: (variantId: number, quantity: number, openDrawer?: boolean) => void;
  setQuantity: (variantId: number, quantity: number) => void;
  remove: (variantId: number) => void;
  clear: () => void;
  dropMissing: (variantIds: number[]) => void;
  coupon: string;
  setCoupon: (code: string) => void;
  // Cüzdandaki puanı bu alışverişte kullan: sepette seçilir, ödemede de geçerlidir.
  usePoints: boolean;
  setUsePoints: (value: boolean) => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  // Son eklenen ürün: sağ üstte "Sepete eklendi" kartı bunu gösterir (key her eklemede değişir).
  lastAdded: { variantId: number; quantity: number; key: number } | null;
  dismissAdded: () => void;
};

const KEY = "remaks-sepet";
const COUPON_KEY = "remaks-kupon";
const POINTS_KEY = "remaks-puan-kullan";
const MAX_PER_LINE = QTY_LIMIT;
const CartContext = createContext<CartValue | null>(null);

function readStorage(): CartItems {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(
        ([id, qty]) => Number.isInteger(Number(id)) && Number.isInteger(qty) && (qty as number) > 0,
      ),
    ) as CartItems;
  } catch {
    return {};
  }
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItems>({});
  const [ready, setReady] = useState(false);
  const [coupon, setCouponState] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [lastAdded, setLastAdded] = useState<CartValue["lastAdded"]>(null);
  const drawerRef = useRef(false);
  useEffect(() => {
    drawerRef.current = drawerOpen;
    if (drawerOpen) setLastAdded(null);
  }, [drawerOpen]);
  const dismissAdded = useCallback(() => setLastAdded(null), []);
  const [usePoints, setUsePointsState] = useState(false);

  const setUsePoints = useCallback((value: boolean) => {
    setUsePointsState(value);
    try {
      if (value) localStorage.setItem(POINTS_KEY, "1");
      else localStorage.removeItem(POINTS_KEY);
    } catch {
      // Saklanamazsa seçim yalnızca bu sayfada geçerli kalır.
    }
  }, []);

  const setCoupon = useCallback((code: string) => {
    const normalized = normalizeCode(code);
    setCouponState(normalized);
    if (normalized) localStorage.setItem(COUPON_KEY, normalized);
    else localStorage.removeItem(COUPON_KEY);
  }, []);

  /** Sunucunun artık satmadığı ürünleri sepetten çıkarır. Sonradan eklenenlere dokunmaz. */
  const dropMissing = useCallback((variantIds: number[]) => {
    if (variantIds.length === 0) return;
    setItems((current) => {
      const next = { ...current };
      for (const id of variantIds) delete next[id];
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    setItems({});
    setCouponState("");
    localStorage.removeItem(COUPON_KEY);
    setUsePointsState(false);
    localStorage.removeItem(POINTS_KEY);
  }, []);

  useEffect(() => {
    const stored = readStorage();
    setItems(stored);
    setCouponState(localStorage.getItem(COUPON_KEY) ?? "");
    setUsePointsState(localStorage.getItem(POINTS_KEY) === "1");
    setReady(true);
    // Tarayıcıda kalan sepet eskimiş olabilir: silinen veya yayından kalkan ürünler sayaçta görünmesin.
    const ids = Object.keys(stored).map(Number);
    if (ids.length > 0) {
      fetch("/api/sepet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: ids.map((variantId) => ({ variantId, quantity: 1 })), couponCode: null, email: null, usePoints: false }),
      })
        .then((response) => (response.ok ? (response.json() as Promise<{ quote: { lines: { variantId: number }[] } }>) : null))
        .then((data) => {
          if (!data) return;
          const sellable = new Set(data.quote.lines.map((line) => line.variantId));
          dropMissing(ids.filter((id) => !sellable.has(id)));
        })
        .catch(() => undefined);
    }
    const sync = (event: StorageEvent) => {
      if (event.key === KEY) setItems(readStorage());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [dropMissing]);

  useEffect(() => {
    if (ready) localStorage.setItem(KEY, JSON.stringify(items));
  }, [items, ready]);

  const setQuantity = useCallback((variantId: number, quantity: number) => {
    setItems((current) => {
      const next = { ...current };
      if (quantity <= 0) delete next[variantId];
      else next[variantId] = Math.min(quantity, MAX_PER_LINE);
      return next;
    });
  }, []);

  const add = useCallback((variantId: number, quantity: number, openDrawer = true) => {
    setItems((current) => ({
      ...current,
      [variantId]: Math.min((current[variantId] ?? 0) + quantity, MAX_PER_LINE),
    }));
    // Ürün sayfasındaki "son 2 günde N kez sepete eklendi" sayısı için (aynı ürün oturumda bir kez).
    try {
      const seenKey = `sepete-eklendi:${variantId}`;
      if (!sessionStorage.getItem(seenKey)) {
        sessionStorage.setItem(seenKey, "1");
        void fetch("/api/sepete-eklendi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ variantId }), keepalive: true }).catch(() => undefined);
      }
    } catch {
      // Sayılamazsa alışveriş etkilenmez.
    }
    // Ekleyince sağ üstte hafif bir kart çıkar: sayfa kapanmaz, "Sepete git" ve uyan ürünler orada.
    // Sepet çekmecesi zaten açıksa (oradan eklendiyse) kart çıkmaz.
    if (openDrawer && !drawerRef.current) setLastAdded({ variantId, quantity, key: Date.now() });
  }, []);

  const remove = useCallback((variantId: number) => setQuantity(variantId, 0), [setQuantity]);

  const value = useMemo(
    () => ({
      items,
      ready,
      count: Object.values(items).reduce((sum, qty) => sum + qty, 0),
      add,
      setQuantity,
      remove,
      clear,
      dropMissing,
      coupon,
      setCoupon,
      usePoints,
      setUsePoints,
      drawerOpen,
      setDrawerOpen,
      lastAdded,
      dismissAdded,
    }),
    [items, ready, add, setQuantity, remove, clear, dropMissing, coupon, setCoupon, usePoints, setUsePoints, drawerOpen, lastAdded, dismissAdded],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart, CartProvider içinde kullanılmalı");
  return value;
}

export function CartLink() {
  const { count, ready } = useCart();
  return (
    <Link href="/sepet" aria-label="Sepetim" className="btn btn-primary whitespace-nowrap max-sm:!px-3">
      <ShoppingBag aria-hidden className="size-[18px]" />
      <span className="hidden sm:inline">Sepetim</span>
      {ready && count > 0 && (
        <span className="price rounded-full bg-accent px-2 text-xs font-semibold text-white">{count}</span>
      )}
    </Link>
  );
}
