"use client";

import {
  BarChart3, Bell, BellRing, BookOpen, Building2, ChevronDown, Dices, FolderTree, Gift, Images, LayoutDashboard, Lightbulb, Megaphone, MessageCircleQuestion, Package, PanelsTopLeft, Percent, Search, Settings,
  ShoppingCart, Sofa, Undo2, UserCog, Users, UsersRound, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { GUIDE, GUIDE_GROUPS, guideFor, type GuideSection } from "@/lib/admin-guide";
import { can, type StaffRole } from "@/lib/permissions";

export type Badges = Record<NonNullable<GuideSection["badge"]>, number>;

export const ICONS: Record<string, LucideIcon> = {
  "/admin": LayoutDashboard,
  "/admin/siparisler": ShoppingCart,
  "/admin/iadeler": Undo2,
  "/admin/toptan": Building2,
  "/admin/odalar": Sofa,
  "/admin/rehber": BookOpen,
  "/admin/bildirim-gonder": BellRing,
  "/admin/hediye-kartlari": Gift,
  "/admin/bildirimler": Bell,
  "/admin/urunler": Package,
  "/admin/kategoriler": FolderTree,
  "/admin/gorseller": Images,
  "/admin/oneriler": Lightbulb,
  "/admin/kampanyalar": Percent,
  "/admin/kampanyalar/cark": Dices,
  "/admin/influencerlar": Megaphone,
  "/admin/vitrin": PanelsTopLeft,
  "/admin/soru-yorum": MessageCircleQuestion,
  "/admin/musteriler": Users,
  "/admin/musteri-gruplari": UsersRound,
  "/admin/raporlar": BarChart3,
  "/admin/personel": UserCog,
  "/admin/ayarlar": Settings,
};

const isOrderLike = (value: string) => /^rmk-/i.test(value) || value.includes("@") || /^[+\d][\d\s()-]{6,}$/.test(value);

/** Enter'a basılınca: sipariş numarası, müşteri (e-posta/telefon) veya ürün adıyla doğru listeye gider. */
function searchTarget(raw: string) {
  const value = raw.trim();
  const query = encodeURIComponent(value);
  if (/^rmk-/i.test(value)) return `/admin/siparisler?sekme=tum&no=${query}`;
  if (isOrderLike(value)) return `/admin/siparisler?sekme=tum&musteri=${query}`;
  return `/admin/urunler?ad=${query}`;
}

const MENU_KEY = "remaks-panel-menu";

/** Kenar menü: gruplar açılıp kapanır (tarayıcıda hatırlanır), bulunulan sayfanın grubu hep açıktır. */
export function NavList({ role, badges, onNavigate }: { role: StaffRole; badges: Badges; onNavigate?: () => void }) {
  const pathname = usePathname();
  const current = guideFor(pathname);
  const [closed, setClosed] = useState<string[]>([]);
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(MENU_KEY) ?? "[]");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (Array.isArray(saved)) setClosed(saved.filter((item): item is string => typeof item === "string"));
    } catch {
      // Saklanamazsa bütün gruplar açık kalır.
    }
  }, []);
  const toggle = (group: string) => {
    const next = closed.includes(group) ? closed.filter((item) => item !== group) : [...closed, group];
    setClosed(next);
    try {
      localStorage.setItem(MENU_KEY, JSON.stringify(next));
    } catch {
      // Saklanamazsa yalnızca bu sayfada geçerli.
    }
  };
  return (
    <nav aria-label="Panel" className="space-y-2">
      {GUIDE_GROUPS.map((group) => {
        const items = GUIDE.filter((item) => item.group === group && (!item.permission || can(role, item.permission)));
        if (items.length === 0) return null;
        const hasCurrent = items.some((item) => item.href === current.href);
        const open = hasCurrent || !closed.includes(group);
        const waiting = items.reduce((sum, item) => sum + (item.badge ? badges[item.badge] : 0), 0);
        const listId = `menu-${group}`;
        return (
          <div key={group}>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={listId}
              disabled={hasCurrent}
              onClick={() => toggle(group)}
              className="flex min-h-8 w-full items-center gap-1.5 rounded-lg px-3 text-[11px] font-semibold tracking-wide text-muted uppercase hover:text-ink disabled:cursor-default disabled:hover:text-muted"
            >
              <span className="flex-1 text-left">{group}</span>
              {!open && waiting > 0 && <span className="price rounded-full bg-accent px-1.5 text-[11px] leading-[18px] font-semibold text-white">{waiting}</span>}
              {!hasCurrent && <ChevronDown aria-hidden className={`size-3.5 transition-transform ${open ? "" : "-rotate-90"}`} />}
            </button>
            {open && (
              <ul id={listId} className="space-y-0.5">
                {items.map((item) => {
                  const Icon = ICONS[item.href] ?? LayoutDashboard;
                  const active = item.href === current.href;
                  const count = item.badge ? badges[item.badge] : 0;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        title={item.summary}
                        aria-current={active ? "page" : undefined}
                        className={`group relative flex min-h-9 items-center gap-3 rounded-xl px-3 text-[14px] font-medium transition-colors ${
                          active ? "bg-ink text-white shadow-sm" : "text-ink/80 hover:bg-paper hover:text-ink"
                        }`}
                      >
                        <Icon aria-hidden className={`size-[18px] shrink-0 ${active ? "text-[#e0a93b]" : "text-muted group-hover:text-ink"}`} />
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        {count > 0 && (
                          <span className={`price min-w-6 rounded-full px-1.5 text-center text-xs leading-5 font-semibold ${active ? "bg-[#e0a93b] text-ink" : "bg-accent text-white"}`}>{count}</span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}

const fold = (value: string) => value.toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[̀-ͯ]/g, "");

type Option = { label: string; hint?: string; href: string; Icon: LucideIcon };

/**
 * Üst çubuktaki arama: yazdıkça uyan panel sayfaları ve "siparişlerde / ürünlerde / müşterilerde ara".
 * "/" ya da Ctrl+K ile odaklanır; oklarla seçilir, Enter ile gidilir.
 */
export function PanelSearch({ role }: { role: StaffRole }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = (event.target as HTMLElement).closest("input, textarea, select, [contenteditable=true]");
      if ((event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)) || (event.key === "/" && !typing)) {
        event.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    };
    const outside = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", outside);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", outside);
    };
  }, []);

  const term = query.trim();
  const folded = fold(term);
  const pages: Option[] = GUIDE.filter((item) => (!item.permission || can(role, item.permission)) && (!folded || fold(`${item.label} ${item.summary}`).includes(folded)))
    .slice(0, term ? 5 : 8)
    .map((item) => ({ label: item.label, hint: item.summary, href: item.href, Icon: ICONS[item.href] ?? LayoutDashboard }));
  const q = encodeURIComponent(term);
  const actions: Option[] = term
    ? [
        { label: `Siparişlerde ara: ${term}`, href: /^rmk-/i.test(term) ? `/admin/siparisler?sekme=tum&no=${q}` : `/admin/siparisler?sekme=tum&musteri=${q}`, Icon: ShoppingCart },
        { label: `Ürünlerde ara: ${term}`, href: `/admin/urunler?ad=${q}`, Icon: Package },
        { label: `Müşterilerde ara: ${term}`, href: `/admin/musteriler?q=${q}`, Icon: Users },
      ]
    : [];
  // Sipariş numarası, e-posta ya da telefon yazıldıysa önce sipariş araması gelir.
  const options = isOrderLike(term) ? [...actions, ...pages] : [...pages, ...actions];
  const active = Math.min(index, Math.max(options.length - 1, 0));

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    input.current?.blur();
    router.push(href);
  };

  return (
    <form
      ref={box}
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        const option = options[active];
        if (option) go(option.href);
        else if (term) go(searchTarget(term));
      }}
      className="relative hidden w-[min(400px,34vw)] md:block"
    >
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
      <input
        ref={input}
        type="search"
        role="combobox"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setIndex(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setIndex((value) => Math.min(value + 1, options.length - 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setIndex((value) => Math.max(value - 1, 0));
          } else if (event.key === "Escape") {
            setOpen(false);
            input.current?.blur();
          }
        }}
        placeholder="Sayfa, sipariş, ürün veya müşteri ara"
        aria-label="Panelde ara: sayfa adı, sipariş numarası, müşteri veya ürün"
        aria-expanded={open && options.length > 0}
        aria-controls="panel-arama-sonuc"
        aria-activedescendant={open && options[active] ? `panel-arama-${active}` : undefined}
        autoComplete="off"
        className="field !min-h-10 !rounded-full !pr-10 !pl-9 text-sm"
      />
      {!query && <kbd aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded-md border border-line bg-paper px-1.5 font-sans text-[11px] text-muted">/</kbd>}
      {open && options.length > 0 && (
        <ul id="panel-arama-sonuc" role="listbox" aria-label={term ? "Arama sonuçları" : "Sayfaya git"} className="absolute inset-x-0 top-full z-40 mt-2 max-h-[70vh] overflow-y-auto rounded-2xl border border-line bg-white p-1.5 shadow-xl shadow-black/10">
          {options.map((option, position) => (
            <li
              key={option.href + option.label}
              id={`panel-arama-${position}`}
              role="option"
              aria-selected={position === active}
              onMouseEnter={() => setIndex(position)}
              onMouseDown={(event) => {
                event.preventDefault();
                go(option.href);
              }}
              className={`flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 ${position === active ? "bg-paper" : ""}`}
            >
              <option.Icon aria-hidden className="size-4 shrink-0 text-muted" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{option.label}</span>
                {option.hint && <span className="block truncate text-[12px] text-muted">{option.hint}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
