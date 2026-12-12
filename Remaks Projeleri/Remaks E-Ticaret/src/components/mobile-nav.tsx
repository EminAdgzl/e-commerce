"use client";

import { BadgePercent, ChevronRight, Gift, Heart, House, LayoutGrid, ShoppingBag, Truck, UserRound, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { imageUrl } from "@/lib/media-url";
import { useCart } from "./cart-context";
import { openWheel } from "./prize-wheel";
import { SceneArt } from "./furniture-art";
import { useFavoriteCount } from "./store-lists";

type Category = { id: number; name: string; slug: string; artKind: string };
type Parent = Category & { children: Category[] };

function Badge({ value }: { value: number }) {
  if (value <= 0) return null;
  return <span className="price absolute -top-1 left-1/2 ml-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-semibold text-white">{value}</span>;
}

/**
 * Telefonda alt menü. Ürün sayfasında satın alma çubuğu, ödemede de odak için gizlenir;
 * sayfa altı boşluğu ve WhatsApp düğmesi buna göre ayarlıdır.
 */
export function MobileNav({ tree, covers, accountHref, wheel = false }: { tree: Parent[]; covers: Record<number, string>; accountHref: string; wheel?: boolean }) {
  const pathname = usePathname();
  const { count, ready } = useCart();
  const favorites = useFavoriteCount();
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheet = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = sheet.current;
    if (!dialog) return;
    if (sheetOpen && !dialog.open) dialog.showModal();
    if (!sheetOpen && dialog.open) dialog.close();
  }, [sheetOpen]);

  // Sayfa değişince menü kapanır.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setSheetOpen(false), [pathname]);

  if (pathname.startsWith("/urun") || pathname.startsWith("/odeme")) return null;

  const item = "relative flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium";
  const tone = (active: boolean) => (active ? "text-accent" : "text-muted");
  const isHome = pathname === "/";
  const isFavorites = pathname.startsWith("/hesabim/favorilerim");
  const isAccount = !isFavorites && (pathname.startsWith("/hesabim") || pathname === "/giris" || pathname === "/kayit");
  const isCategories = sheetOpen || pathname.startsWith("/kategori") || pathname.startsWith("/arama");

  return (
    <>
      <nav aria-label="Alt menü" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        <ul className="flex">
          <li className="flex flex-1">
            <Link href="/" aria-current={isHome ? "page" : undefined} className={`${item} ${tone(isHome)}`}>
              <House aria-hidden className="size-[22px]" /> Ana sayfa
            </Link>
          </li>
          <li className="flex flex-1">
            <button type="button" aria-haspopup="dialog" aria-expanded={sheetOpen} onClick={() => setSheetOpen(true)} className={`${item} ${tone(isCategories)}`}>
              <LayoutGrid aria-hidden className="size-[22px]" /> Kategoriler
            </button>
          </li>
          <li className="flex flex-1">
            <Link href="/hesabim/favorilerim" aria-current={isFavorites ? "page" : undefined} aria-label={`Favorilerim, ${favorites} ürün`} className={`${item} ${tone(isFavorites)}`}>
              <span className="relative"><Heart aria-hidden className="size-[22px]" /><Badge value={favorites} /></span>
              Favoriler
            </Link>
          </li>
          <li className="flex flex-1">
            <Link href="/sepet" aria-current={pathname === "/sepet" ? "page" : undefined} aria-label={`Sepetim, ${count} ürün`} className={`${item} ${tone(pathname === "/sepet")}`}>
              <span className="relative"><ShoppingBag aria-hidden className="size-[22px]" />{ready && <Badge value={count} />}</span>
              Sepetim
            </Link>
          </li>
          <li className="flex flex-1">
            <Link href={accountHref} aria-current={isAccount ? "page" : undefined} className={`${item} ${tone(isAccount)}`}>
              <UserRound aria-hidden className="size-[22px]" /> Hesabım
            </Link>
          </li>
        </ul>
      </nav>

      <dialog
        ref={sheet}
        aria-label="Kategoriler"
        className="sheet"
        onClose={() => setSheetOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setSheetOpen(false);
        }}
      >
        <div className="flex h-full flex-col">
          <header className="flex items-center justify-between border-b border-line px-4 py-2">
            <h2 className="text-xl font-medium">Kategoriler</h2>
            <button type="button" aria-label="Kategorileri kapat" onClick={() => setSheetOpen(false)} className="flex size-11 items-center justify-center rounded-full hover:bg-paper">
              <X aria-hidden className="size-5" />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <div className="grid grid-cols-2 gap-2">
              <Link href="/arama?indirim=1" onClick={() => setSheetOpen(false)} className="flex min-h-11 items-center gap-2 rounded-xl bg-accent-tint px-3 text-sm font-medium"><BadgePercent aria-hidden className="size-4 text-accent" /> İndirimdekiler</Link>
              <Link href="/arama?stok=1" onClick={() => setSheetOpen(false)} className="flex min-h-11 items-center gap-2 rounded-xl bg-green-50 px-3 text-sm font-medium"><Truck aria-hidden className="size-4 text-stock" /> Hemen kargoda</Link>
              {wheel && (
                <button type="button" onClick={() => { setSheetOpen(false); openWheel(); }} className="col-span-2 flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#1c1917] px-3 text-sm font-semibold text-[#e0a93b]">
                  <Gift aria-hidden className="size-4" /> Çarkı çevir, ödülünü kap
                </button>
              )}
            </div>
            {tree.map((parent) => (
              <section key={parent.id} className="mt-5">
                <div className="flex items-center justify-between gap-3 border-b border-line pb-1.5">
                  <h3 className="font-display text-base font-semibold">{parent.name}</h3>
                  <Link href={`/kategori/${parent.slug}`} onClick={() => setSheetOpen(false)} className="flex min-h-9 items-center gap-0.5 text-[13px] font-semibold text-accent">
                    Tümü <ChevronRight aria-hidden className="size-4" />
                  </Link>
                </div>
                <ul className="mt-2.5 grid grid-cols-4 gap-2">
                  {parent.children.map((child) => (
                    <li key={child.id}>
                      <Link href={`/kategori/${child.slug}`} onClick={() => setSheetOpen(false)} className="block text-center text-xs leading-tight">
                        <span className="mb-1 block aspect-square overflow-hidden rounded-xl bg-paper">
                          {covers[child.id] ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={imageUrl(covers[child.id], true)} alt={`${child.name} modelleri`} loading="lazy" className="size-full object-cover" />
                          ) : (
                            <SceneArt kind={child.artKind} color="#c08a4e" className="block size-full" />
                          )}
                        </span>
                        {child.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </dialog>
    </>
  );
}
