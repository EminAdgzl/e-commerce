import { and, eq, inArray, sql } from "drizzle-orm";
import { AppPanel } from "@/components/pwa";
import { pushPublicKey } from "@/lib/push";
import { BadgePercent, Heart, Package, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AccountNav, type AccountNavItem } from "@/components/account-nav";
import { db } from "@/db";
import { customers, favorites, orders } from "@/db/schema";
import { requireCustomer } from "@/lib/customer-auth";
import { activeGiftLots } from "@/lib/gift-lots";
import { personalCampaigns } from "@/lib/notices";
import { formatPoints } from "@/lib/points";
import { logoutAction } from "../actions";

export const metadata: Metadata = { title: "Hesabım", robots: { index: false } };

const ACTIVE = ["paid", "preparing", "shipped"] as const;

/**
 * Hesabım çerçevesi: üstte karşılama ve hızlı bakış (RemiPara, devam eden sipariş, favori, kampanya),
 * altında menü ve sayfa. Menü masaüstünde solda, telefonda yatay sekmeler.
 */
export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const customer = await requireCustomer("/hesabim");
  const [[account], [activeOrders], [favoriteCount], gifts, campaigns] = await Promise.all([
    db.select({ createdAt: customers.createdAt, points: customers.pointsKurus }).from(customers).where(eq(customers.id, customer.id)),
    db.select({ n: sql<number>`count(*)::int` }).from(orders).where(and(eq(orders.customerId, customer.id), inArray(orders.status, [...ACTIVE]))),
    db.select({ n: sql<number>`count(*)::int` }).from(favorites).where(eq(favorites.customerId, customer.id)),
    activeGiftLots(customer.id),
    personalCampaigns(customer.id),
  ]);
  const balance = account?.points ?? customer.pointsKurus;
  const gift = Math.min(gifts.totalKurus, balance);
  const initials = (`${customer.firstName[0] ?? ""}${customer.lastName[0] ?? ""}` || customer.email[0]).toLocaleUpperCase("tr");
  const since = account?.createdAt.toLocaleDateString("tr-TR", { month: "long", year: "numeric", timeZone: "Europe/Istanbul" });

  const items: AccountNavItem[] = [
    { href: "/hesabim", label: "Siparişlerim", icon: "orders", count: activeOrders.n },
    { href: "/hesabim/puanlarim", label: "RemiPara cüzdanım", icon: "wallet" },
    { href: "/hesabim/favorilerim", label: "Favorilerim", icon: "favorites", count: favoriteCount.n },
    { href: "/hesabim/ev-listem", label: "Ev listem", icon: "registry" },
    { href: "/hesabim/davet", label: "Arkadaşını davet et", icon: "invite" },
    { href: "/hesabim/sorularim", label: "Sorularım", icon: "questions" },
    { href: "/hesabim/toptan", label: "Toptan tekliflerim", icon: "wholesale" },
    { href: "/hesabim/adreslerim", label: "Adreslerim", icon: "addresses" },
    { href: "/hesabim/bilgilerim", label: "Bilgilerim", icon: "profile" },
  ];

  const stats = [
    { href: "/hesabim/puanlarim", Icon: Wallet, label: "RemiPara", value: formatPoints(balance).replace(" RemiPara", ""), hint: gift > 0 ? `${formatPoints(gift)} hediye` : "1 RemiPara = 1 TL", tone: "bg-[#14532d] text-[#facc15]" },
    { href: "/hesabim", Icon: Package, label: "Devam eden sipariş", value: String(activeOrders.n), hint: activeOrders.n ? "Takip et" : "Hepsi tamam", tone: "bg-[#eef2ff] text-[#4338ca]" },
    { href: "/hesabim/favorilerim", Icon: Heart, label: "Favori", value: String(favoriteCount.n), hint: "Fiyatı düşünce haber veririz", tone: "bg-red-50 text-danger" },
    { href: "/hesabim#sana-ozel", Icon: BadgePercent, label: "Sana özel kampanya", value: String(campaigns.length), hint: campaigns.length ? "Kodları gör" : "Şu an yok", tone: "bg-accent-tint text-accent" },
  ];

  return (
    <div className="wrap pt-4 pb-10 md:pt-6">
      {/* Karşılama ve hızlı bakış */}
      <header className="overflow-hidden rounded-[28px] bg-[#1c1917] p-5 text-white md:p-7">
        <div className="flex flex-wrap items-center gap-4">
          <span aria-hidden className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-[#e0a93b] font-display text-xl font-bold text-[#1c1917] md:size-16 md:text-2xl">{initials}</span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-2xl font-semibold md:text-3xl">Merhaba {customer.firstName}</p>
            <p className="truncate text-sm text-white/60">{customer.email}{since ? ` · ${since} tarihinden beri üye` : ""}</p>
          </div>
        </div>
        <ul className="mt-5 grid grid-cols-2 gap-2 md:gap-3 xl:grid-cols-4">
          {stats.map(({ href, Icon, label, value, hint, tone }) => (
            <li key={label}>
              <Link href={href} className="flex h-full items-center gap-3 rounded-2xl bg-white/[0.06] p-3 ring-1 ring-white/10 transition-colors hover:bg-white/[0.1] md:p-4">
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl md:size-11 ${tone}`}><Icon aria-hidden className="size-5" /></span>
                <span className="min-w-0">
                  <span className="price block font-display text-xl leading-tight font-semibold md:text-2xl">{value}</span>
                  <span className="block text-[12px] leading-tight text-white/70 md:text-[13px]">{label}</span>
                  <span className="hidden truncate text-[12px] text-white/45 sm:block">{hint}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </header>

      <div className="mt-5 grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-8">
        <aside className="lg:sticky lg:top-32">
          <AccountNav items={items} logout={logoutAction} />
          <div className="mt-4 hidden lg:block"><AppPanel publicKey={pushPublicKey()} /></div>
        </aside>
        <div className="min-w-0">{children}</div>
      </div>
      <div className="mt-6 lg:hidden"><AppPanel publicKey={pushPublicKey()} /></div>

      {/* Telefonda çıkış menünün sonunda değil, sayfanın altında */}
      <form action={logoutAction} className="mt-8 lg:hidden">
        <button type="submit" className="flex min-h-11 items-center text-sm font-medium text-danger underline">Çıkış yap</button>
      </form>
    </div>
  );
}
