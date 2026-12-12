"use client";

import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useState } from "react";

/**
 * Liste filtreleri: telefonda tek düğmenin arkasında durur (ekranı kaplamaz), geniş ekranda hep açıktır.
 * Filtre doluysa düğmede kaç tanesinin kullanıldığı yazar ve form açık başlar.
 */
export function MobileFilters({ active, children }: { active: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(active > 0);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center gap-2 rounded-b-[20px] border border-line bg-white px-4 text-sm font-semibold md:hidden"
      >
        <SlidersHorizontal aria-hidden className="size-4 text-muted" />
        <span className="flex-1 text-left">Filtrele{active > 0 ? ` (${active} filtre açık)` : ""}</span>
        <ChevronDown aria-hidden className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <div className={`${open ? "mt-2 md:mt-0" : "hidden"} md:block`}>{children}</div>
    </>
  );
}
