"use client";

import { Cookie } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

// Çerez izni: "all" = analiz ve reklam çerezlerine izin, "required" = yalnızca zorunlu. Karar 6 ay saklanır.
const CONSENT_KEY = "remaks-cerez-izni";
const CONSENT_MS = 180 * 24 * 3600_000;

type Consent = "all" | "required";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    fbq?: ((...args: unknown[]) => void) & { callMethod?: unknown; queue?: unknown[]; loaded?: boolean; version?: string; push?: unknown };
    _fbq?: unknown;
  }
}

function readConsent(): Consent | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CONSENT_KEY) ?? "null") as { value: Consent; at: number } | null;
    if (!raw || Date.now() - raw.at > CONSENT_MS) return null;
    return raw.value;
  } catch {
    return null;
  }
}

function loadScript(src: string) {
  if (document.querySelector(`script[src="${src}"]`)) return;
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}

function startTrackers(ga4Id: string, pixelId: string) {
  if (ga4Id && !window.gtag) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
    window.gtag("js", new Date());
    window.gtag("config", ga4Id, { send_page_view: false, currency: "TRY" });
    loadScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4Id)}`);
  }
  if (pixelId && !window.fbq) {
    // Meta'nın resmi yükleyicisinin karşılığı: betik gelene kadar çağrılar kuyrukta bekler.
    const fbq: NonNullable<Window["fbq"]> = Object.assign(
      (...args: unknown[]) => {
        if (fbq.callMethod) (fbq.callMethod as (...a: unknown[]) => void)(...args);
        else fbq.queue!.push(args);
      },
      { queue: [] as unknown[] },
    );
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.queue = [];
    window.fbq = fbq;
    window._fbq = fbq;
    window.fbq("init", pixelId);
    loadScript("https://connect.facebook.net/tr_TR/fbevents.js");
  }
}

/**
 * Google Analytics 4 ve Meta Pixel: kimlik panelden girilmişse ve müşteri "Kabul et" dediyse yüklenir.
 * Sayfa geçişlerinde sayfa görüntüleme gönderilir. Kimlik yoksa izin bandı da çıkmaz.
 */
export function Analytics({ ga4Id, pixelId }: { ga4Id: string; pixelId: string }) {
  const pathname = usePathname();
  const [consent, setConsent] = useState<Consent | null | "loading">("loading");
  const enabled = Boolean(ga4Id || pixelId);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setConsent(readConsent());
  }, []);

  useEffect(() => {
    if (!enabled || consent !== "all") return;
    startTrackers(ga4Id, pixelId);
    window.gtag?.("event", "page_view", { page_path: pathname, page_location: window.location.href });
    window.fbq?.("track", "PageView");
  }, [enabled, consent, pathname, ga4Id, pixelId]);

  if (!enabled || consent !== null) return null;
  const decide = (value: Consent) => {
    try {
      localStorage.setItem(CONSENT_KEY, JSON.stringify({ value, at: Date.now() }));
    } catch {
      // Saklanamazsa bu sayfa için geçerli olur.
    }
    setConsent(value);
  };

  return (
    <div role="region" aria-label="Çerez izni" className="fixed inset-x-2 bottom-[calc(64px+env(safe-area-inset-bottom))] z-40 mx-auto max-w-xl rounded-2xl border border-line bg-white p-4 shadow-2xl shadow-black/15 md:bottom-4 md:left-4 md:right-auto">
      <p className="flex items-center gap-2 font-semibold"><Cookie aria-hidden className="size-5 text-accent" /> Çerezler</p>
      <p className="mt-1 text-[13px] leading-relaxed text-ink/80">
        Siteyi çalıştırmak için zorunlu çerezleri kullanıyoruz. İzin verirsen ziyaretini ölçmek ve sana uygun reklam göstermek için analiz ve reklam çerezleri de kullanılır.{" "}
        <Link href="/yasal/cerez" className="underline">Çerez politikası</Link>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => decide("all")} className="btn btn-primary min-h-11 flex-1">Kabul et</button>
        <button type="button" onClick={() => decide("required")} className="btn btn-ghost min-h-11 flex-1">Yalnızca zorunlu</button>
      </div>
    </div>
  );
}
