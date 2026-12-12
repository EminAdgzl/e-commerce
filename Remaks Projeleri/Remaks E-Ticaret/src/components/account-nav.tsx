"use client";

import { Building2, Gift, Heart, ListChecks, LogOut, MapPin, MessageCircleQuestion, Package, UserRound, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

export type AccountNavItem = { href: string; label: string; icon: "orders" | "favorites" | "questions" | "wallet" | "wholesale" | "addresses" | "profile" | "invite" | "registry"; count?: number };

const ICONS: Record<AccountNavItem["icon"], LucideIcon> = {
  orders: Package,
  favorites: Heart,
  questions: MessageCircleQuestion,
  wallet: Wallet,
  wholesale: Building2,
  addresses: MapPin,
  profile: UserRound,
  invite: Gift,
  registry: ListChecks,
};

const isActive = (pathname: string, href: string) => (href === "/hesabim" ? pathname === "/hesabim" : pathname.startsWith(href));

/**
 * Hesabım menüsü. Masaüstünde simgeli dikey liste, telefonda yana kayan sekmeler;
 * bulunulan sayfa her ikisinde de belirgin, sayılar (devam eden sipariş, favori) rozet olarak.
 */
export function AccountNav({ items, logout }: { items: AccountNavItem[]; logout: () => Promise<void> }) {
  const pathname = usePathname();
  return (
    <>
      {/* Telefon/tablet: yatay sekmeler */}
      <nav aria-label="Hesap" className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] lg:hidden">
        <ul className="flex gap-2 pb-1">
          {items.map((item) => {
            const Icon = ICONS[item.icon];
            const active = isActive(pathname, item.href);
            return (
              <li key={item.href} className="shrink-0">
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors ${active ? "bg-ink text-white" : "border border-line bg-white text-ink/80"}`}
                >
                  <Icon aria-hidden className="size-4" />
                  {item.label}
                  {item.count ? <span className={`price rounded-full px-1.5 text-[11px] leading-5 font-semibold ${active ? "bg-[#e0a93b] text-ink" : "bg-accent-tint text-accent"}`}>{item.count}</span> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Masaüstü: dikey menü */}
      <nav aria-label="Hesap" className="hidden lg:block">
        <ul className="space-y-1 rounded-[24px] border border-line bg-white p-2">
          {items.map((item) => {
            const Icon = ICONS[item.icon];
            const active = isActive(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`group flex min-h-12 items-center gap-3 rounded-2xl px-3 text-[15px] font-medium transition-colors ${active ? "bg-ink text-white" : "text-ink/80 hover:bg-paper hover:text-ink"}`}
                >
                  <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${active ? "bg-white/10 text-[#e0a93b]" : "bg-paper text-ink/70 group-hover:bg-white"}`}>
                    <Icon aria-hidden className="size-[18px]" />
                  </span>
                  <span className="flex-1">{item.label}</span>
                  {item.count ? <span className={`price rounded-full px-2 text-xs leading-6 font-semibold ${active ? "bg-[#e0a93b] text-ink" : "bg-accent-tint text-accent"}`}>{item.count}</span> : null}
                </Link>
              </li>
            );
          })}
          <li className="mt-1 border-t border-line pt-1">
            <form action={logout}>
              <button type="submit" className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 text-[15px] font-medium text-danger hover:bg-red-50">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-red-50"><LogOut aria-hidden className="size-[18px]" /></span>
                Çıkış yap
              </button>
            </form>
          </li>
        </ul>
      </nav>
    </>
  );
}
