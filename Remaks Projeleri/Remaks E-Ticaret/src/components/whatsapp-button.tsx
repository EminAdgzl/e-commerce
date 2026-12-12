"use client";

import { MessageCircle } from "lucide-react";
import { usePathname } from "next/navigation";
import { useStoreConfig } from "./store-config";

/** Ürün sayfasında ürünün adıyla ayrı bağlantı var, ödeme adımında dikkat dağıtmasın. */
export function WhatsappButton() {
  const { whatsapp } = useStoreConfig();
  const pathname = usePathname();
  if (!whatsapp || pathname.startsWith("/urun") || pathname.startsWith("/odeme")) return null;
  return (
    <a
      href={`https://wa.me/${whatsapp}`}
      target="_blank"
      rel="noreferrer"
      aria-label="WhatsApp'tan bize yaz"
      className="fixed right-3 bottom-[calc(68px+env(safe-area-inset-bottom))] z-20 md:right-4 md:bottom-5 flex size-13 items-center justify-center rounded-full bg-[#128c7e] text-white shadow-xl shadow-black/20"
    >
      <MessageCircle aria-hidden className="size-6" />
    </a>
  );
}
