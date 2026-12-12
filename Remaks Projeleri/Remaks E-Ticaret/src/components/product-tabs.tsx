"use client";

import { useEffect, useRef, useState } from "react";

export type ProductTab = { id: string; label: string; count?: number; half?: boolean; content: React.ReactNode };

/**
 * Ürün bilgileri: bütün bölümler alt alta açık durur (hiçbir bilgi sekme arkasında saklı kalmaz).
 * Üstte ekranla birlikte kayan bölüm menüsü var; okunan bölüm menüde işaretlenir, dokununca o bölüme gider.
 * "#yorumlar" gibi bağlantılar doğrudan ilgili bölüme iner.
 */
export function ProductTabs({ tabs }: { tabs: ProductTab[] }) {
  const [active, setActive] = useState(tabs[0]?.id);
  const nav = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Ekranın üst üçte birine giren bölüm "okunan" sayılır.
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) setActive(visible.target.id.replace("bolum-", ""));
      },
      { rootMargin: "-30% 0px -60% 0px" },
    );
    tabs.forEach((tab) => {
      const node = document.getElementById(`bolum-${tab.id}`);
      if (node) observer.observe(node);
    });
    return () => observer.disconnect();
  }, [tabs]);

  useEffect(() => {
    const jump = () => {
      const id = window.location.hash.slice(1);
      if (tabs.some((tab) => tab.id === id)) document.getElementById(`bolum-${id}`)?.scrollIntoView({ block: "start" });
    };
    jump();
    window.addEventListener("hashchange", jump);
    return () => window.removeEventListener("hashchange", jump);
  }, [tabs]);

  // Seçili düğme menüde görünür kalsın (telefonda menü yana kayar).
  useEffect(() => {
    nav.current?.querySelector(`[data-bolum="${active}"]`)?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [active]);

  return (
    <div className="mt-5 lg:mt-7">
      <div ref={nav} className="sticky top-[57px] z-20 -mx-4 border-b border-line bg-[#fafaf9]/95 px-4 backdrop-blur md:top-[114px] md:mx-0 md:rounded-2xl md:border md:bg-white/95 md:px-2 md:shadow-sm">
        <nav aria-label="Ürün bilgileri" className="flex gap-1 overflow-x-auto py-1.5 [scrollbar-width:none]">
          {tabs.map((tab) => (
            <a
              key={tab.id}
              href={`#${tab.id}`}
              data-bolum={tab.id}
              aria-current={active === tab.id ? "true" : undefined}
              onClick={(event) => {
                event.preventDefault();
                document.getElementById(`bolum-${tab.id}`)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
                history.replaceState(null, "", `#${tab.id}`);
              }}
              className={`flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-sm font-semibold whitespace-nowrap transition-colors md:text-[15px] ${active === tab.id ? "bg-brand text-white" : "text-muted hover:bg-paper hover:text-ink"}`}
            >
              {tab.label}
              {tab.count !== undefined && tab.count > 0 && (
                <span className={`price rounded-full px-1.5 py-0.5 text-xs ${active === tab.id ? "bg-white/20" : "bg-paper"}`}>{tab.count.toLocaleString("tr-TR")}</span>
              )}
            </a>
          ))}
        </nav>
      </div>

      {/* Kısa bölümler ("half") geniş ekranda yan yana durur: sayfa boşuna uzamaz. */}
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)] items-start gap-3 md:mt-4 md:gap-4 xl:grid-cols-2">
        {tabs.map((tab) => (
          <section key={tab.id} id={`bolum-${tab.id}`} aria-labelledby={`baslik-${tab.id}`} className={`scroll-mt-[120px] rounded-[20px] border border-line bg-white p-4 md:scroll-mt-[190px] md:p-5 2xl:p-6 ${tab.half ? "" : "xl:col-span-2"}`}>
            <h2 id={`baslik-${tab.id}`} className="card-title mb-3 flex items-baseline gap-2">
              {tab.label}
              {tab.count !== undefined && tab.count > 0 && <span className="price text-base font-medium text-muted">({tab.count.toLocaleString("tr-TR")})</span>}
            </h2>
            {tab.content}
          </section>
        ))}
      </div>
    </div>
  );
}
