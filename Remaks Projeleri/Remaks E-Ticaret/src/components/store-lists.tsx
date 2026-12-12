"use client";

import { Heart, Scale } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { toggleFavoriteAction } from "@/app/(store)/engagement-actions";
import type { ProductCardData } from "@/lib/catalog";
import { ProductRail } from "./product-card";

const COMPARE_KEY = "remaks-karsilastir";
const RECENT_KEY = "remaks-son-bakilan";
const MAX_COMPARE = 4;
const MAX_RECENT = 12;

function readIds(key: string) {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is number => Number.isSafeInteger(id)) : [];
  } catch {
    return [];
  }
}

type Lists = {
  favorites: Set<number>;
  toggleFavorite: (id: number) => void;
  compare: number[];
  toggleCompare: (id: number) => void;
  compareFull: boolean;
};

const ListsContext = createContext<Lists | null>(null);

export function StoreListsProvider({ initialFavorites, children }: { initialFavorites: number[]; children: React.ReactNode }) {
  const pathname = usePathname();
  const [favorites, setFavorites] = useState(() => new Set(initialFavorites));
  const [compare, setCompare] = useState<number[]>([]);

  useEffect(() => {
    // Tarayıcıda tutulan liste ilk çizimden sonra okunur: sunucu çıktısıyla çakışmaz.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCompare(readIds(COMPARE_KEY).slice(0, MAX_COMPARE));
  }, []);

  const value = useMemo<Lists>(
    () => ({
      favorites,
      compare,
      compareFull: compare.length >= MAX_COMPARE,
      toggleCompare: (id) => {
        const next = compare.includes(id) ? compare.filter((item) => item !== id) : compare.length < MAX_COMPARE ? [...compare, id] : compare;
        setCompare(next);
        localStorage.setItem(COMPARE_KEY, JSON.stringify(next));
      },
      toggleFavorite: (id) => {
        const flip = (current: Set<number>) => {
          const next = new Set(current);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        };
        // Hemen görünür, sunucu reddederse geri alınır.
        setFavorites(flip);
        void toggleFavoriteAction(id)
          .then((result) => {
            if ("login" in result) window.location.assign(`/giris?sonra=${encodeURIComponent(pathname)}`);
            else if ("error" in result) setFavorites(flip);
          })
          .catch(() => setFavorites(flip));
      },
    }),
    [favorites, compare, pathname],
  );

  return (
    <ListsContext.Provider value={value}>
      {children}
    </ListsContext.Provider>
  );
}

function useLists() {
  const lists = useContext(ListsContext);
  if (!lists) throw new Error("StoreListsProvider eksik");
  return lists;
}

export function useFavoriteCount() {
  return useLists().favorites.size;
}

/** Başlıkta durur: yüzen balon gibi filtrelerin veya satın alma düğmesinin üstüne binmez. */
export function CompareLink() {
  const { compare } = useLists();
  if (compare.length === 0) return null;
  return (
    <Link href={`/karsilastir?ids=${compare.join(",")}`} aria-label={`Karşılaştırma listesi, ${compare.length} ürün`} className="btn btn-ghost whitespace-nowrap max-sm:!px-3">
      <Scale aria-hidden className="size-[18px]" />
      <span className="price">{compare.length}</span>
    </Link>
  );
}

export function FavoriteButton({ productId, name, className }: { productId: number; name: string; className?: string }) {
  const { favorites, toggleFavorite } = useLists();
  const active = favorites.has(productId);
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={active ? `${name} favorilerden çıkar` : `${name} favorilere ekle`}
      onClick={() => toggleFavorite(productId)}
      className={`flex size-11 items-center justify-center rounded-full border border-line bg-white transition-colors hover:border-ink ${className ?? ""}`}
    >
      <Heart aria-hidden className={`size-5 ${active ? "fill-accent text-accent" : "text-ink"}`} />
    </button>
  );
}

export function CompareButton({ productId, label }: { productId: number; label?: boolean }) {
  const { compare, toggleCompare, compareFull } = useLists();
  const active = compare.includes(productId);
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={!active && compareFull}
      title={!active && compareFull ? "En fazla 4 ürün karşılaştırabilirsin" : undefined}
      onClick={() => toggleCompare(productId)}
      className={`flex min-h-11 items-center gap-1.5 text-[13px] disabled:opacity-40 ${active ? "font-medium text-accent" : "text-muted hover:text-ink"}`}
    >
      <Scale aria-hidden className="size-4" />
      {label || active ? (active ? "Karşılaştırmada" : "Karşılaştır") : <span className="sr-only">Karşılaştır</span>}
    </button>
  );
}

/** Bakılan ürünü listeye ve günlük sayaca yazar; aynı oturumda bir kez sayılır. */
export function ViewTracker({ productId }: { productId: number }) {
  useEffect(() => {
    const recent = [productId, ...readIds(RECENT_KEY).filter((id) => id !== productId)].slice(0, MAX_RECENT);
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
    const seenKey = `remaks-sayildi-${productId}`;
    if (sessionStorage.getItem(seenKey)) return;
    sessionStorage.setItem(seenKey, "1");
    void fetch("/api/goruntuleme", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId }),
      keepalive: true,
    }).catch(() => undefined);
  }, [productId]);
  return null;
}

export function RecentlyViewed({ excludeId }: { excludeId?: number }) {
  const [products, setProducts] = useState<ProductCardData[]>([]);
  useEffect(() => {
    const ids = readIds(RECENT_KEY).filter((id) => id !== excludeId).slice(0, 8);
    if (ids.length === 0) return;
    const controller = new AbortController();
    fetch(`/api/urun-kartlari?ids=${ids.join(",")}`, { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<{ products: ProductCardData[] }>) : { products: [] }))
      .then((data) => setProducts(data.products))
      .catch(() => undefined);
    return () => controller.abort();
  }, [excludeId]);

  if (products.length === 0) return null;
  return (
    <section className="mt-12" aria-labelledby="son-bakilan">
      <h2 id="son-bakilan" className="section-title">Son baktıkların</h2>
      <div className="mt-5"><ProductRail products={products} label="Son baktıkların" /></div>
    </section>
  );
}
