"use client";

import { Check, Copy, MessageCircle, Share2 } from "lucide-react";
import { useState } from "react";

/** Davet bağlantısı: kopyala, WhatsApp'ta paylaş, telefonda sistemin paylaş menüsü. */
export function InviteShare({ link, code }: { link: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Remaks'ta demonte mobilyalar çok uygun. Bu bağlantıyla üye ol, ilk alışverişinde RemiPara hediye kazan: ${link}`;
  const canShare = typeof navigator !== "undefined" && "share" in navigator;

  return (
    <div className="mt-5 max-w-xl space-y-2.5">
      <div className="flex items-center gap-2 rounded-2xl bg-white p-1.5 pl-4 text-ink">
        <span className="min-w-0 flex-1 truncate text-sm" title={link}>{link}</span>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(link);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
          className="btn min-h-11 shrink-0 bg-[#14532d] px-4 text-sm text-white hover:bg-[#166534]"
        >
          {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />} {copied ? "Kopyalandı" : "Kopyala"}
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="btn min-h-11 bg-[#facc15] px-5 text-sm text-[#14532d] hover:bg-[#fde047]">
          <MessageCircle aria-hidden className="size-4" /> WhatsApp&apos;ta paylaş
        </a>
        {canShare && (
          <button type="button" onClick={() => void navigator.share({ title: "Remaks daveti", text, url: link }).catch(() => undefined)} className="btn min-h-11 border border-white/30 px-5 text-sm text-white hover:bg-white/10">
            <Share2 aria-hidden className="size-4" /> Paylaş
          </button>
        )}
      </div>
      <p className="text-[13px] text-white/60">Davet kodun: <span className="price font-semibold text-white">{code}</span></p>
    </div>
  );
}
