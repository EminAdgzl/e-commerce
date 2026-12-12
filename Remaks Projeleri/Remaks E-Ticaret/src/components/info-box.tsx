import { CreditCard, Factory, PackageOpen, Phone, ShieldCheck, Truck, Undo2 } from "lucide-react";
import type { INFO_ICONS } from "@/lib/storefront-shared";

export const INFO_ICON_MAP: Record<(typeof INFO_ICONS)[number], typeof Truck> = {
  truck: Truck,
  factory: Factory,
  package: PackageOpen,
  shield: ShieldCheck,
  undo: Undo2,
  card: CreditCard,
  phone: Phone,
};

export function InfoStrip({ items, className = "lg:grid-cols-4" }: { items: { icon: (typeof INFO_ICONS)[number]; title: string; text: string }[]; className?: string }) {
  if (items.length === 0) return null;
  return (
    <ul className={`grid grid-cols-2 gap-x-4 gap-y-3 ${className}`}>
      {items.map(({ icon, title, text }) => {
        const Icon = INFO_ICON_MAP[icon];
        return (
          <li key={title} className="flex gap-2.5 max-md:w-[64%] max-md:shrink-0">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-tint text-accent">
              <Icon aria-hidden className="size-5" />
            </span>
            <span>
              <span className="block text-sm font-medium leading-snug">{title}</span>
              <span className="block text-xs text-muted">{text}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Güvence kutuları: her bilgi kendi kutusunda, büyük simgeyle; kutular satırı eşit doldurur. */
export function TrustTiles({ items }: { items: { icon: (typeof INFO_ICONS)[number]; title: string; text: string }[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="grid grid-cols-2 gap-2 md:gap-3 lg:grid-cols-4">
      {items.map(({ icon, title, text }) => {
        const Icon = INFO_ICON_MAP[icon];
        return (
          <li key={title} className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3 md:gap-4 md:rounded-[20px] md:p-[clamp(16px,1.3vw,26px)]">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent-tint text-accent md:size-[clamp(48px,3.4vw,64px)]">
              <Icon aria-hidden className="size-5 md:size-[45%]" />
            </span>
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold leading-snug md:text-[clamp(15px,1.05vw,19px)]">{title}</span>
              <span className="mt-0.5 hidden text-[13px] leading-snug text-muted sm:block md:text-[clamp(13px,0.85vw,16px)]">{text}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
