"use client";

import { CircleHelp, LayoutDashboard, LogOut, Menu, Store, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { guideFor } from "@/lib/admin-guide";
import { mountPanelSwitcher } from "@/lib/panel-gecis";
import type { StaffRole } from "@/lib/permissions";
import { AdminGuidePanel } from "./admin-guide-panel";
import { ICONS, NavList, PanelSearch, type Badges } from "./panel-nav";

/**
 * Panelin çerçevesi: gruplanmış kenar menü, sayfanın ne işe yaradığını söyleyen üst çubuk,
 * hızlı arama ve her sayfada "Nasıl kullanılır?" rehberi.
 */
export function AdminShell({
  role,
  roleLabel,
  name,
  badges,
  logout,
  children,
}: {
  role: StaffRole;
  roleLabel: string;
  name: string;
  badges: Badges;
  logout: () => Promise<void>;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const section = guideFor(pathname);
  const [menuOpen, setMenuOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);

  // Yeni sipariş ve bildirim sayıları sayfa yenilenmeden güncellensin.
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) router.refresh();
    }, 60_000);
    return () => clearInterval(timer);
  }, [router]);

  useEffect(() => {
    const element = drawer.current;
    if (!element) return;
    if (menuOpen && !element.open) element.showModal();
    if (!menuOpen && element.open) element.close();
  }, [menuOpen]);

  // Sağ alttaki Remaks panelleri düğmesi (Siparişler, Fiyat Takip, Maliyet).
  useEffect(() => mountPanelSwitcher("eticaret"), []);

  // Sayfa değişince telefon menüsü kapanır.
  useEffect(() => setMenuOpen(false), [pathname]);

  const Icon = ICONS[section.href] ?? LayoutDashboard;
  const total = badges.orders + badges.returns + badges.content + badges.wholesale;

  const sidebar = (onNavigate?: () => void) => (
    <>
      <div className="flex items-center justify-between px-3">
        <Link href="/admin" aria-label="Panel ana sayfası" onClick={onNavigate}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Remaks" width={451} height={96} className="block h-7 w-auto max-w-none" />
        </Link>
      </div>
      <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-1 [scrollbar-width:thin]">
        <NavList role={role} badges={badges} onNavigate={onNavigate} />
      </div>
      <div className="mt-4 space-y-1 border-t border-line pt-3">
        <Link href="/" target="_blank" className="flex min-h-10 items-center gap-3 rounded-xl px-3 text-[14px] font-medium text-ink/80 hover:bg-paper">
          <Store aria-hidden className="size-[18px] text-muted" /> Siteyi aç
        </Link>
        <div className="flex items-center gap-3 rounded-xl bg-paper px-3 py-2.5">
          <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-ink font-display text-sm font-semibold text-[#e0a93b]">
            {name.slice(0, 1).toLocaleUpperCase("tr")}
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-semibold">{name}</span>
            <span className="block truncate text-xs text-muted">{roleLabel}</span>
          </span>
          <form action={logout}>
            <button type="submit" aria-label="Çıkış yap" title="Çıkış yap" className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-white hover:text-danger">
              <LogOut aria-hidden className="size-4" />
            </button>
          </form>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-[#f6f5f2] lg:grid lg:grid-cols-[264px_minmax(0,1fr)] print:block print:bg-white">
      {/* Masaüstü kenar menü */}
      <aside className="hidden border-r border-line bg-white p-4 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col print:hidden">{sidebar()}</aside>

      {/* Telefon/tablet menüsü */}
      <dialog
        ref={drawer}
        aria-label="Panel menüsü"
        onClose={() => setMenuOpen(false)}
        onClick={(event) => {
          if (event.target === drawer.current) setMenuOpen(false);
        }}
        className="m-0 h-dvh max-h-none w-[min(320px,88vw)] max-w-none bg-transparent p-0 backdrop:bg-black/40"
      >
        <div className="flex h-full flex-col bg-white p-4">
          <button type="button" aria-label="Menüyü kapat" onClick={() => setMenuOpen(false)} className="absolute top-3 right-3 flex size-10 items-center justify-center rounded-full hover:bg-paper">
            <X aria-hidden className="size-5" />
          </button>
          {sidebar(() => setMenuOpen(false))}
        </div>
      </dialog>

      <div className="min-w-0">
        {/* Üst çubuk: bu sayfa ne işe yarar, hızlı arama, rehber. */}
        <header className="sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur print:hidden">
          <div className="flex min-h-16 items-center gap-3 px-4 py-2 md:px-6">
            <button type="button" aria-label="Menüyü aç" onClick={() => setMenuOpen(true)} className="relative flex size-10 shrink-0 items-center justify-center rounded-xl border border-line lg:hidden">
              <Menu aria-hidden className="size-5" />
              {total > 0 && <span aria-hidden className="absolute -top-1 -right-1 size-3 rounded-full bg-accent ring-2 ring-white" />}
            </button>
            <span aria-hidden className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-accent-tint text-accent sm:flex">
              <Icon className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-medium text-muted">
                {section.group} <span aria-hidden>/</span> <span className="text-ink">{section.label}</span>
              </p>
              <p className="truncate text-[14px] leading-snug font-medium text-ink/80">{section.summary}</p>
            </div>
            <PanelSearch role={role} />
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-ink px-3.5 text-sm font-semibold text-white hover:bg-ink/85"
            >
              <CircleHelp aria-hidden className="size-4 text-[#e0a93b]" />
              <span className="hidden sm:inline">Nasıl kullanılır?</span>
            </button>
          </div>
        </header>

        <main className="mx-auto min-w-0 max-w-[2400px] p-4 md:p-6 2xl:px-8 print:max-w-none print:p-0">{children}</main>
      </div>

      <AdminGuidePanel section={section} open={guideOpen} onOpenChange={setGuideOpen} />
    </div>
  );
}
