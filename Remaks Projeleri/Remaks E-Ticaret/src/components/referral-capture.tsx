"use client";

import { useEffect } from "react";

/** Adreste ?davet=REMI-XXXXXX varsa kodu 30 günlük çereze yazar; üye olurken davet eden kaydedilir. */
export function ReferralCapture() {
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("davet")?.trim().toUpperCase();
    if (!code || !/^REMI-[A-Z0-9]{6}$/.test(code)) return;
    document.cookie = `remaks-davet=${code}; path=/; max-age=${30 * 24 * 3600}; samesite=lax`;
  }, []);
  return null;
}
