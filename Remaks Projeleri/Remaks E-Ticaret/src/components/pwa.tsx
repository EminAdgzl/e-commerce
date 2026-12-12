"use client";

import { Bell, BellOff, Check, Download, Share, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let deferredPrompt: InstallPrompt | null = null;
const listeners = new Set<() => void>();

/** Arka plan betiğini bir kez kaydeder ve tarayıcının "uygulamayı yükle" teklifini saklar. */
export function PwaRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
    }
    const onPrompt = (event: Event) => {
      event.preventDefault();
      deferredPrompt = event as InstallPrompt;
      listeners.forEach((listener) => listener());
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);
  return null;
}

function toKey(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

type Env = { standalone: boolean; ios: boolean; pushSupported: boolean; permission: NotificationPermission | "unsupported" };

function readEnv(): Env {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const pushSupported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  return { standalone, ios, pushSupported, permission: pushSupported ? Notification.permission : "unsupported" };
}

/**
 * "Uygulamayı yükle" ve "Bildirimleri aç": Hesabım'da ve sayfa altında. iPhone'da yükleme tarayıcı
 * menüsünden yapılır (Paylaş > Ana Ekrana Ekle); bildirim yalnızca ana ekrana eklenmiş uygulamada çalışır.
 */
export function AppPanel({ publicKey, compact = false }: { publicKey: string; compact?: boolean }) {
  const [env, setEnv] = useState<Env | null>(null);
  const [canInstall, setCanInstall] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setCanInstall(Boolean(deferredPrompt));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEnv(readEnv());
    sync();
    listeners.add(sync);
    navigator.serviceWorker?.ready.then((registration) => registration.pushManager?.getSubscription()).then((sub) => setSubscribed(Boolean(sub))).catch(() => undefined);
    return () => void listeners.delete(sync);
  }, []);

  if (!env) return null;

  const install = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    deferredPrompt = null;
    setCanInstall(false);
    if (choice.outcome === "accepted") setMessage("Remaks ana ekranına eklendi.");
  };

  const subscribe = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      setEnv((current) => (current ? { ...current, permission } : current));
      if (permission !== "granted") {
        setMessage("Bildirim izni verilmedi. Tarayıcı ayarlarından açabilirsin.");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = (await registration.pushManager.getSubscription()) ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) }));
      const response = await fetch("/api/bildirim/abone", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
      if (!response.ok) throw new Error("kayıt");
      setSubscribed(true);
      setMessage("Bildirimler açık: sipariş, kargo ve sana özel fırsatları haber vereceğiz.");
    } catch {
      setMessage("Bildirim açılamadı. Biraz sonra tekrar dene.");
    } finally {
      setBusy(false);
    }
  };

  const unsubscribe = async () => {
    setBusy(true);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await fetch("/api/bildirim/abone", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
        await subscription.unsubscribe();
      }
      setSubscribed(false);
      setMessage("Bildirimler kapatıldı.");
    } finally {
      setBusy(false);
    }
  };

  const iosNeedsInstall = env.ios && !env.standalone;
  const pushReady = Boolean(publicKey) && env.pushSupported && !iosNeedsInstall;

  return (
    <div className={compact ? "space-y-2" : "rounded-[20px] border border-line bg-white p-4"}>
      {!compact && (
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Smartphone aria-hidden className="size-5 text-accent" /> Remaks uygulaması</h2>
      )}
      {!compact && <p className="mt-0.5 text-[14px] text-muted">Mağaza indirmesi yok: siteyi ana ekranına ekle, tek dokunuşla aç. Kargo ve fırsat bildirimleri telefonuna gelsin.</p>}
      <div className={`flex flex-wrap gap-2 ${compact ? "" : "mt-3"}`}>
        {env.standalone ? (
          <span className="flex min-h-11 items-center gap-2 rounded-full bg-green-50 px-4 text-sm font-medium text-stock"><Check aria-hidden className="size-4" /> Uygulama yüklü</span>
        ) : canInstall ? (
          <button type="button" onClick={() => void install()} className="btn btn-primary min-h-11"><Download aria-hidden className="size-4" /> Uygulamayı yükle</button>
        ) : env.ios ? (
          <p className="flex items-center gap-2 rounded-xl bg-paper px-3 py-2 text-[13px]"><Share aria-hidden className="size-4 shrink-0" /> Safari&apos;de Paylaş düğmesine dokun, &quot;Ana Ekrana Ekle&quot;yi seç.</p>
        ) : null}
        {pushReady &&
          (subscribed ? (
            <button type="button" disabled={busy} onClick={() => void unsubscribe()} className="btn btn-ghost min-h-11"><BellOff aria-hidden className="size-4" /> Bildirimleri kapat</button>
          ) : env.permission === "denied" ? (
            <p className="text-[13px] text-muted">Bildirimler tarayıcı ayarlarında kapalı.</p>
          ) : (
            <button type="button" disabled={busy} onClick={() => void subscribe()} className={`btn min-h-11 ${canInstall ? "btn-ghost" : "btn-primary"}`}><Bell aria-hidden className="size-4" /> Bildirimleri aç</button>
          ))}
      </div>
      {message && <p role="status" className="mt-2 text-[13px] font-medium text-stock">{message}</p>}
    </div>
  );
}
