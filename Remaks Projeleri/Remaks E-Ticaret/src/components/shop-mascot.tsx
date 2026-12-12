"use client";

import {
  ArrowLeft,
  ArrowRight,
  ArrowRightToLine,
  ChevronsUp,
  Cookie,
  Crosshair,
  EyeOff,
  Footprints,
  Gift,
  PackageSearch,
  Ruler,
  ShoppingBag,
  Hand,
  Lightbulb,
  MessageCircle,
  Moon,
  Music,
  Salad,
  Send,
  Smile,
  Sun,
  TicketPercent,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MASCOT_FULL, MASCOT_GROUPS, MASCOT_MAX_FED, MASCOT_REPLIES, parseMascotCommand, pickReply, type MascotAction, type MascotButton } from "@/lib/mascot-commands";
import { formatTry } from "@/lib/money";
import { useCart } from "./cart-context";
import { MiniCabinet } from "./mascot-art";
import { PointsIcon } from "./points-icon";
import { openWheel } from "./prize-wheel";
import { useStoreConfig } from "./store-config";

export type MascotOffer = { code: string | null; text: string };

// Ürün sayfası teklifi dolaba buradan söyler; dolap layout'ta durduğu için sayfayı bilmez.
let offerNow: MascotOffer | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const publish = (offer: MascotOffer | null) => {
  offerNow = offer;
  listeners.forEach((listener) => listener());
};

/** Ürün sayfası render eder: bu üründe gerçekten geçerli kupon veya kampanya varsa dolap söyler. */
export function MascotOfferSetter({ offer }: { offer: MascotOffer | null }) {
  const key = offer ? `${offer.code}|${offer.text}` : "";
  useEffect(() => {
    publish(offer);
    return () => publish(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

// Sayfaya özel bilgiler: her sayfa kendi önemli konularını gerçek veriden hesaplayıp buradan söyletir
// (indirimle kazanç, kargo süresi, kargo bedavaya kalan tutar, kategori özeti gibi).
export type MascotHint = { text: string; href?: string; label?: string };
let hintsNow: MascotHint[] = [];
const hintListeners = new Set<() => void>();
const subscribeHints = (listener: () => void) => {
  hintListeners.add(listener);
  return () => hintListeners.delete(listener);
};
const publishHints = (hints: MascotHint[]) => {
  hintsNow = hints;
  hintListeners.forEach((listener) => listener());
};
const NO_HINTS: MascotHint[] = [];

/** Sayfa render eder: o sayfanın önemli konuları dolabın ipuçlarının başına geçer. */
export function MascotHints({ hints }: { hints: MascotHint[] }) {
  const key = hints.map((hint) => hint.text).join("|");
  useEffect(() => {
    publishHints(hints);
    return () => publishHints(NO_HINTS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

// Dolap kendiliğinden konuşunca üç şeyden biri olur, her birinin görünüşü ayrıdır:
// "ipucu" site hakkında, "teklif" üründeki gerçek kupon veya kampanya, "cevap" panel kapalıyken verilen komuta.
type Tip = { kind?: "ipucu" | "teklif" | "cevap" | "hediye"; text: string; href?: string; label?: string; code?: string; applied?: boolean; wheel?: boolean };

function tipsFor(pathname: string, freeShip: number): Tip[] {
  const cargo = freeShip > 0 ? [{ text: `${formatTry(freeShip)} ve üzeri siparişlerde kargo bedava. Sepette kalan tutarı görürsün.` }] : [];
  if (pathname === "/") {
    return [
      { text: "Boşluğunu biliyorsan ölçünü yaz, sığan modelleri bulalım.", href: "/arama", label: "Ürünlere bak" },
      ...cargo,
      { text: "Bende olduğu gibi: demonte gelir, kendin kurarsın." },
    ];
  }
  if (pathname.startsWith("/urun")) {
    return [
      { text: "Evine sığar mı? Boşluğunun ölçüsünü bu sayfadaki yeşil kutuya yaz, hemen söyleyeyim." },
      { text: "Görselleri sağa sola kaydır. Sonuncusunda ölçü çizimi var." },
    ];
  }
  if (pathname === "/sepet") {
    return [{ text: "Sana uygun kupon varsa burada çıkar, tek dokunuşla uygularsın." }, ...cargo];
  }
  if (pathname.startsWith("/kategori") || pathname.startsWith("/arama")) {
    return [{ text: "Filtreye ölçünü yazarsan yalnızca boşluğuna sığanlar kalır." }, { text: "Hemen lazımsa 'Hemen kargoda' filtresini aç." }];
  }
  return cargo;
}

const HIDE_KEY = "remaks-dolap-gizli";
// Çark hatırlatması günde bir kez yapılır.
const WHEEL_DAY_KEY = "remaks-dolap-cark-gunu";
// Sağ alt köşe WhatsApp ve çark düğmelerinindir: dolap ve balonları bu şeride girmez.
const RIGHT_COLUMN = 84;
// Kendiliğinden en fazla bu kadar ipucu söyler; sonra yalnızca dokununca konuşur.
const MAX_AUTO_TIPS = 2;
const TIP_EVERY_MS = 45_000;
const STATE_KEY = "remaks-dolap-durum";
const BUBBLE_W = 280;
const PANEL_W = 368;
export const MASCOT_NAME = "Remi";
const PANEL_HELLO = "Merhaba, ben Remi! Remaks'ın dolabıyım. Sana nasıl yardımcı olayım?";
const ICONS: Partial<Record<MascotAction, LucideIcon>> = {
  sol: ArrowLeft,
  orta: Crosshair,
  sag: ArrowRight,
  kenar: ArrowRightToLine,
  yuru: Footprints,
  dur: Hand,
  saklan: EyeOff,
  uyu: Moon,
  uyan: Sun,
  besle: Cookie,
  dans: Music,
  zipla: ChevronsUp,
  selam: Smile,
  doydun: Salad,
};

// Hareket biçimi: serbest gezer, yerinde durur, uyur veya saklanır.
type Mode = "serbest" | "dur" | "uyku" | "saklan";

/**
 * Sayfanın altında gezen dolap. Süstür: içeriği engellememek için küçük durur, tek dokunuşla susar,
 * oturum boyunca gizlenebilir. Söylediği kupon ve kampanyalar üründe gerçekten geçerli olanlardır.
 */
// Cüzdanda bakiye varsa Remi ara ara hatırlatır. Toplam bakiyeyi söyler (alışveriş kazancı, hediye kartı,
// hediye RemiPara hepsi); süreli hediye varsa onu ayrıca belirtir. Hediye varken en az 15 dakikada bir,
// (son gününde 5 dakikada bir), yalnızca süresiz bakiye varken 6 saatte bir. Ödeme adımında ve puan zaten seçiliyken susar.
const GIFT_TIP_KEY = "remaks-remi-hediye";
export type MascotWallet = { balanceKurus: number; giftKurus: number; giftExpiresAt: string | null };
const walletTipEvery = (wallet: MascotWallet) =>
  wallet.giftKurus > 0 && wallet.giftExpiresAt ? (new Date(wallet.giftExpiresAt).getTime() - Date.now() <= 24 * 3600_000 ? 5 : 15) * 60_000 : 6 * 3600_000;
const tl = (kurus: number) => (kurus / 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 });

function leftText(expiresAt: string) {
  const ms = Math.max(new Date(expiresAt).getTime() - Date.now(), 0);
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  return days > 0 ? `${days} gün ${hours} saat` : hours > 0 ? `${hours} saat ${minutes} dakika` : `${minutes} dakika`;
}

export function ShopMascot({ wheel = false, wallet = null }: { wheel?: boolean; wallet?: MascotWallet | null }) {
  const pathname = usePathname();
  const { setCoupon, coupon, usePoints, setUsePoints } = useCart();
  const giftTipUntil = useRef(0);
  const { freeShipMinKurus, whatsapp } = useStoreConfig();
  const offer = useSyncExternalStore(subscribe, () => offerNow, () => null);
  const pageHints = useSyncExternalStore(subscribeHints, () => hintsNow, () => NO_HINTS);
  const hintCursor = useRef(0);

  const [ready, setReady] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [tip, setTip] = useState<Tip | null>(null);
  const [wink, setWink] = useState(false);
  const [waving, setWaving] = useState(false);
  const [gaze, setGaze] = useState({ x: 0, y: 0 });
  const [position, setPosition] = useState({ x: 8, facing: 1, walkMs: 0 });
  const [viewport, setViewport] = useState(1280);
  const [mode, setMode] = useState<Mode>("serbest");
  const [panel, setPanel] = useState(false);
  const [panelX, setPanelX] = useState(8);
  const [reply, setReply] = useState<string | null>(null);
  const [command, setCommand] = useState("");
  const [trick, setTrick] = useState<"dans" | "zipla" | "ye" | null>(null);
  const [fed, setFed] = useState(0);
  // Açık bir pencere (sepet, çark, menü, büyük görsel) veya telefonda açık klavye varken dolap kenara çekilir.
  const [covered, setCovered] = useState(false);
  const [typing, setTyping] = useState(false);
  const [wheelReady, setWheelReady] = useState(false);
  // Kaydırırken dolap aşağı çekilir, balonlar soluklaşır: okunan içeriğin önünde durmaz.
  const [scrolling, setScrolling] = useState(false);

  const root = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const panelRef = useRef(false);
  const modeRef = useRef<Mode>("serbest");
  const muted = useRef(false);
  const tipIndex = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms));
  }, []);

  useEffect(() => {
    const read = () => setViewport(window.innerWidth);
    read();
    setReady(true);
    setHidden(sessionStorage.getItem(HIDE_KEY) === "1");
    // Sayfa değişse de verdiğin komutu unutmaz.
    try {
      const saved = JSON.parse(sessionStorage.getItem(STATE_KEY) ?? "null") as { mode?: Mode; x?: number; fed?: number } | null;
      if (saved?.mode) setMode(saved.mode);
      if (typeof saved?.x === "number") setPosition((current) => ({ ...current, x: saved.x as number }));
      if (typeof saved?.fed === "number") setFed(saved.fed);
    } catch {
      sessionStorage.removeItem(STATE_KEY);
    }
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);

  useEffect(() => {
    if (ready) sessionStorage.setItem(STATE_KEY, JSON.stringify({ mode, x: position.x, fed }));
  }, [ready, mode, position.x, fed]);

  // Sayfada bir pencere açılınca (dialog[open]) dolap ve balonları gizlenir, kapanınca geri gelir.
  useEffect(() => {
    const check = () => setCovered(Boolean(document.querySelector("dialog[open]")));
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let stop: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      setScrolling(true);
      clearTimeout(stop);
      stop = setTimeout(() => setScrolling(false), 900);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      clearTimeout(stop);
    };
  }, []);

  // Telefonda yazı yazılırken klavye ekranı kaplar; dolap alanı daraltmasın diye çekilir.
  useEffect(() => {
    const isField = (target: EventTarget | null) => target instanceof HTMLElement && target.matches("input:not([type=checkbox]):not([type=radio]), textarea, select") && !sheet.current?.contains(target);
    const onIn = (event: FocusEvent) => {
      if (window.innerWidth < 768 && isField(event.target)) setTyping(true);
    };
    const onOut = () => setTyping(false);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);

  // Çark hakkı varsa bilinir: hatırlatma ve kısayol buna göre gösterilir.
  useEffect(() => {
    if (!wheel || !ready) return;
    fetch("/api/cark")
      .then((response) => response.json() as Promise<{ loggedIn: boolean; spin: unknown }>)
      .then((data) => setWheelReady(!data.loggedIn || !data.spin))
      .catch(() => setWheelReady(false));
  }, [wheel, ready, pathname]);

  const size = viewport < 768 ? 52 : 88;
  // WhatsApp ve çark düğmelerinin durduğu sağ şeride girmez.
  const rightEdge = Math.max(8, viewport - size - (whatsapp || wheel ? RIGHT_COLUMN : 10));
  const maxX = Math.max(8, Math.min(viewport * 0.45, rightEdge));
  const shownX = Math.min(position.x, rightEdge);

  const walkTo = useCallback((x: number) => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPosition((current) => ({
      x,
      facing: x >= current.x ? 1 : -1,
      walkMs: reduced ? 0 : Math.round((Math.abs(x - current.x) / 160) * 1000),
    }));
  }, []);

  const say = useCallback(
    (next: Tip, duration: number, withWink = false) => {
      setTip(next);
      setWaving(true);
      later(() => setWaving(false), 1600);
      if (withWink) {
        setWink(true);
        later(() => setWink(false), 1100);
        later(() => setWink(true), 2400);
        later(() => setWink(false), 3100);
      }
      later(() => setTip((current) => (current === next ? null : current)), duration);
    },
    [later],
  );

  // Sayfaya göre ipucu: önce ürünün kuponu veya kampanyası, sonra arada bir küçük ipuçları.
  useEffect(() => {
    if (!ready || hidden) return;
    muted.current = false;
    tipIndex.current = 0;
    setTip(null);
    // Sayfanın kendi bilgileri önce, genel ipuçları sonra; aynı metin iki kez söylenmez.
    const tips = [...pageHints, ...tipsFor(pathname, freeShipMinKurus)].filter((tip, index, all) => all.findIndex((other) => other.text === tip.text) === index);
    const owned = offer && offer.code && offer.code === coupon;
    // Uyuyan, saklanan veya komut bekleyen dolap kendiliğinden konuşmaz.
    const busy = () => panelRef.current || modeRef.current === "uyku" || modeRef.current === "saklan" || document.querySelector("dialog[open]") !== null;
    const first = setTimeout(() => {
      if (busy() || Date.now() < giftTipUntil.current) return;
      if (offer && !owned) {
        say({ kind: "teklif", text: offer.text, code: offer.code ?? undefined }, 15000, true);
      } else if (tips[0] && window.innerWidth >= 768) {
        // Telefonda ekran dar: kendiliğinden yalnızca gerçek teklif söylenir, ipuçları dokununca gelir.
        say(tips[0], 8000);
        tipIndex.current = 1;
      }
    }, offer ? 1500 : 5000);
    const repeat = setInterval(() => {
      if (muted.current || busy() || window.innerWidth < 768 || tips.length === 0 || tipIndex.current >= Math.min(tips.length, MAX_AUTO_TIPS)) return;
      say(tips[tipIndex.current], 8000);
      tipIndex.current += 1;
    }, TIP_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(repeat);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, hidden, pathname, offer, pageHints]);

  // Hediye RemiPara hatırlatması: telefonda da çıkar, diğer ipuçlarından önce gelir.
  useEffect(() => {
    if (!ready || hidden || !wallet || wallet.balanceKurus <= 0) return;
    if (pathname.startsWith("/odeme") || (pathname === "/sepet" && usePoints)) return;
    let last = 0;
    try {
      last = Number(localStorage.getItem(GIFT_TIP_KEY)) || 0;
    } catch {
      // Saklanamazsa yalnızca bu sayfa için hatırlatılır.
    }
    if (Date.now() - last < walletTipEvery(wallet)) return;
    const busy = () => panelRef.current || modeRef.current === "uyku" || modeRef.current === "saklan" || document.querySelector("dialog[open]") !== null;
    giftTipUntil.current = Date.now() + 18_000;
    const timer = setTimeout(() => {
      if (busy()) return;
      const gift = wallet.giftKurus > 0 && wallet.giftExpiresAt ? Math.min(wallet.giftKurus, wallet.balanceKurus) : 0;
      const text = gift > 0
        ? `Cüzdanında ${tl(wallet.balanceKurus)} RemiPara var, yani ${tl(wallet.balanceKurus)} TL indirim! ${gift < wallet.balanceKurus ? `Bunun ${tl(gift)} RemiPara'sı hediye, ` : "Hepsi hediye, "}${leftText(wallet.giftExpiresAt!)} içinde kullanmazsan silinir.`
        : `Cüzdanında ${tl(wallet.balanceKurus)} RemiPara var, yani ${tl(wallet.balanceKurus)} TL indirim. Sepette "Cüzdanımı kullan" de, ödemeden düşsün.`;
      say({ kind: "hediye", text }, 14_000, true);
      try {
        localStorage.setItem(GIFT_TIP_KEY, String(Date.now()));
      } catch {
        // yok say
      }
    }, 3500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, hidden, pathname, wallet?.balanceKurus, wallet?.giftKurus, wallet?.giftExpiresAt]);

  // Günde bir kez: çark hakkı varsa hatırlatır. Ödeme ve sepet adımında rahatsız etmez.
  useEffect(() => {
    if (!ready || hidden || !wheelReady || pathname === "/sepet") return;
    const today = new Date().toISOString().slice(0, 10);
    try {
      if (localStorage.getItem(WHEEL_DAY_KEY) === today) return;
    } catch {
      return;
    }
    const timer = setTimeout(() => {
      if (panelRef.current || modeRef.current === "uyku" || modeRef.current === "saklan" || document.querySelector("dialog[open]")) return;
      try {
        localStorage.setItem(WHEEL_DAY_KEY, today);
      } catch {
        // Kayıt tutulamazsa hatırlatma yine bir kez gösterilir.
      }
      say({ kind: "ipucu", text: "Bugünkü çark hakkın duruyor. Bir çevir, belki indirim çıkar.", wheel: true }, 12000, true);
    }, 14000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, hidden, wheelReady, pathname]);

  // Komut ekranı başka sayfaya taşınmaz.
  useEffect(() => {
    setPanel(false);
    setReply(null);
  }, [pathname]);

  // Komut ekranı dışına dokununca veya Esc ile kapanır; dolabın kendisine dokunmak bunu saymaz.
  useEffect(() => {
    if (!panel) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!sheet.current?.contains(target) && !root.current?.contains(target)) setPanel(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPanel(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [panel]);

  // Boştayken alt kenarda yürür; konuşurken durur.
  useEffect(() => {
    if (!ready || hidden || tip || panel || mode !== "serbest" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const wait = setTimeout(() => {
      setPosition((current) => {
        const x = 8 + Math.random() * (maxX - 8);
        return { x, facing: x >= current.x ? 1 : -1, walkMs: Math.round((Math.abs(x - current.x) / 70) * 1000) };
      });
    }, 7000 + Math.random() * 9000);
    return () => clearTimeout(wait);
  }, [ready, hidden, tip, panel, mode, position, maxX]);

  useEffect(() => {
    if (position.walkMs === 0) return;
    const stop = setTimeout(() => setPosition((current) => ({ ...current, walkMs: 0 })), position.walkMs);
    return () => clearTimeout(stop);
  }, [position.walkMs, position.x]);

  // Gözler imleci izler.
  useEffect(() => {
    if (!ready || hidden) return;
    const onMove = (event: MouseEvent) => {
      const box = root.current?.getBoundingClientRect();
      if (!box) return;
      const dx = event.clientX - (box.left + box.width / 2);
      const dy = event.clientY - (box.top + box.height / 4);
      const distance = Math.hypot(dx, dy) || 1;
      const reach = Math.min(distance / 40, 6);
      setGaze({ x: (dx / distance) * reach, y: (dy / distance) * reach });
    };
    window.addEventListener("mousemove", onMove, { passive: true });
    return () => window.removeEventListener("mousemove", onMove);
  }, [ready, hidden]);

  useEffect(() => {
    const list = timers.current;
    return () => list.forEach(clearTimeout);
  }, []);

  useEffect(() => {
    panelRef.current = panel;
    modeRef.current = mode;
  }, [panel, mode]);

  // Panel açıldığı yerde kalır: dolap yürürken peşinden kaymaz, parmağın altından kaçmaz.
  const openPanel = (message: string | null) => {
    setPanelX(shownX);
    setPanel(true);
    setReply(message);
    setTip(null);
  };

  const obey = (text: string) => {
    const action: MascotAction = parseMascotCommand(text);
    let answer = pickReply(MASCOT_REPLIES[action]);
    const doTrick = (name: "dans" | "zipla" | "ye", ms: number) => {
      setTrick(name);
      later(() => setTrick((current) => (current === name ? null : current)), ms);
    };
    // Uyurken yalnızca uyandıran komut işe yarar: yoksa önce uyanır.
    if (mode === "uyku" && action !== "uyu") setMode("serbest");

    switch (action) {
      case "sag":
        setMode("dur");
        walkTo(rightEdge);
        break;
      case "sol":
        setMode("dur");
        walkTo(8);
        break;
      case "orta":
        setMode("dur");
        walkTo(Math.max(8, Math.min((viewport - size) / 2, rightEdge)));
        break;
      case "kenar":
        setMode("dur");
        walkTo(position.x > viewport / 2 ? rightEdge : 8);
        break;
      case "dur":
        setMode("dur");
        break;
      case "yuru":
        setMode("serbest");
        walkTo(8 + Math.random() * (maxX - 8));
        break;
      case "saklan":
        setMode("saklan");
        break;
      case "uyu":
        setMode("uyku");
        break;
      case "uyan":
        setMode("serbest");
        doTrick("zipla", 700);
        break;
      case "besle":
        if (fed >= MASCOT_MAX_FED) {
          answer = pickReply(MASCOT_FULL);
        } else {
          setFed(fed + 1);
          doTrick("ye", 1500);
          setWink(true);
          later(() => setWink(false), 1500);
        }
        break;
      case "doydun":
        setFed(0);
        break;
      case "dans":
        doTrick("dans", 3000);
        break;
      case "zipla":
        doTrick("zipla", 1400);
        break;
      case "kupon":
        if (offer && offer.code && offer.code === coupon) {
          answer = `${offer.code} zaten sepetinde. Bir tane daha yok, denedim.`;
        } else if (offer) {
          // Teklif komut cevabı gibi değil, kendi kartıyla gösterilir.
          setPanel(false);
          setReply(null);
          setCommand("");
          say({ kind: "teklif", text: offer.text, code: offer.code ?? undefined }, 15000, true);
          return;
        }
        break;
      case "selam":
        setWaving(true);
        later(() => setWaving(false), 1600);
        break;
      default:
        break;
    }
    setCommand("");
    // Saklanınca panel kapanır, yoksa saklanmanın anlamı kalmaz.
    if (action === "saklan") {
      setPanel(false);
      setReply(null);
      const said: Tip = { kind: "cevap", text: answer };
      setTip(said);
      later(() => setTip((current) => (current === said ? null : current)), 3500);
      return;
    }
    if (panel) {
      setReply(answer);
      setTip(null);
    } else {
      openPanel(answer);
    }
  };

  if (!ready || hidden || covered || typing || pathname.startsWith("/odeme")) return null;

  // İpucunu kapatan bu sayfada bir daha ipucu görmez; komut ekranını kapatmak ipuçlarını susturmaz.
  const closeTip = () => {
    muted.current = true;
    setTip(null);
  };

  const hide = () => {
    sessionStorage.setItem(HIDE_KEY, "1");
    setHidden(true);
  };

  const reserve = whatsapp || wheel ? RIGHT_COLUMN : 8;
  const bubbleWidth = Math.min(BUBBLE_W, viewport - 8 - reserve);
  // Balon dolapla birlikte kayar ama ekranın dışına ve sağdaki düğmelerin üstüne taşmaz.
  // Masaüstünde balon dolabın yanında, alt şeritte durur: sayfanın ortasındaki düğmeleri kapatmaz.
  // Yanında yer yoksa dolabın soluna geçer. Telefonda dar ekran yüzünden dolabın üstünde kalır.
  const sideBySide = viewport >= 768;
  const rightOf = shownX + size + 6;
  const bubbleLeft = sideBySide
    ? rightOf + bubbleWidth <= viewport - reserve
      ? rightOf
      : Math.max(8, shownX - bubbleWidth - 6)
    : Math.max(8, Math.min(shownX, viewport - bubbleWidth - reserve));
  const hiding = mode === "saklan";
  const phone = viewport < 768;
  const panelWidth = phone ? viewport - 16 : PANEL_W;
  const panelLeft = phone ? 8 : Math.max(8, Math.min(panelX, viewport - panelWidth - 8));
  const lift = size * (hiding ? 0.5 : 1.36);
  const bubbleLift = sideBySide ? 6 : lift;
  const showOffer = offer && offer.code !== coupon;
  // Aynı düğme duruma göre karşıtına döner: uyurken uyandırır, yedikten sonra diyet önerir.
  const shownButton = (button: MascotButton): MascotButton => {
    if (button.action === "uyu" && mode === "uyku") return { action: "uyan", label: "Uyansın", say: "uyan" };
    if (button.action === "selam" && fed > 0) return { action: "doydun", label: "Diyet", say: "diyet" };
    if (button.action === "besle" && fed > 0) return { ...button, label: `Besle ${fed}/${MASCOT_MAX_FED}` };
    return button;
  };
  const isOn = (action: MascotAction) => (action === "yuru" && mode === "serbest") || (action === "dur" && mode === "dur") || (action === "uyan" && mode === "uyku");
  // Telefonda alt menünün, ürün ve sepette satın alma çubuğunun üstünde durur.
  const bottom = hiding ? "bottom-[calc(57px+env(safe-area-inset-bottom))] md:bottom-0" : pathname.startsWith("/urun") ? "bottom-[calc(64px+env(safe-area-inset-bottom))] md:bottom-[72px]" : pathname === "/sepet" ? "bottom-[calc(122px+env(safe-area-inset-bottom))] md:bottom-1" : "bottom-[calc(57px+env(safe-area-inset-bottom))] md:bottom-1";

  return (
    <>
      {/* Hediye RemiPara hatırlatması: yeşil kart, tek dokunuşla sepette kullanılır. */}
      {tip?.kind === "hediye" && !panel && (
        <div
          className={`mascot-bubble fixed z-20 transition-opacity ${scrolling ? "pointer-events-none opacity-25" : "pointer-events-auto"} rounded-2xl bg-[#14532d] p-3 text-sm leading-snug text-white shadow-xl shadow-black/25 ${bottom}`}
          style={{ left: bubbleLeft, width: bubbleWidth, marginBottom: bubbleLift, transition: `left ${position.walkMs}ms linear` }}
        >
          <button type="button" aria-label="Hatırlatmayı kapat" onClick={closeTip} className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-full text-white/70 hover:text-white">
            <X aria-hidden className="size-4" />
          </button>
          <p className="flex items-center gap-2 pr-8 font-semibold text-[#facc15]">
            <PointsIcon className="size-6 shrink-0" /> {MASCOT_NAME}: hediyen var!
          </p>
          <p role="status" className="mt-1 text-white/90">{tip.text}</p>
          <Link
            href="/sepet"
            onClick={() => {
              setUsePoints(true);
              closeTip();
            }}
            className="btn mt-2 min-h-11 w-full bg-[#facc15] text-sm text-[#14532d] hover:bg-[#fde047]"
          >
            Sepette kullan
          </Link>
        </div>
      )}

      {/* Teklif: üründeki gerçek kupon veya kampanya. Komutla karışmasın diye kendi kartında. */}
      {tip?.kind === "teklif" && !panel && (
        <div
          className={`mascot-bubble fixed z-20 transition-opacity ${scrolling ? "pointer-events-none opacity-25" : "pointer-events-auto"} rounded-2xl border border-dashed border-accent bg-accent-tint p-3 text-sm leading-snug text-ink shadow-xl shadow-black/15 ${bottom}`}
          style={{ left: bubbleLeft, width: bubbleWidth, marginBottom: bubbleLift, transition: `left ${position.walkMs}ms linear` }}
        >
          <button type="button" aria-label="Teklifi kapat" onClick={closeTip} className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-full text-muted hover:text-ink">
            <X aria-hidden className="size-4" />
          </button>
          <p className="flex items-center gap-1.5 pr-8 font-semibold text-accent">
            <TicketPercent aria-hidden className="size-4 shrink-0" />
            {MASCOT_NAME}: {tip.applied ? "kupon sepette" : tip.code ? "bu üründe kupon var" : "bu üründe kampanya var"}
          </p>
          <p role="status" className="mt-1">{tip.text}</p>
          {tip.code && (
            <button
              type="button"
              onClick={() => {
                setCoupon(tip.code as string);
                say({ kind: "teklif", applied: true, text: `${tip.code} sepetine işlendi. Koşulu tutarsa toplamdan düşer.` }, 7000, true);
              }}
              className="btn mt-2 min-h-11 w-full bg-accent text-sm text-white hover:bg-[#86500a]"
            >
              {tip.code} kuponunu uygula
            </button>
          )}
        </div>
      )}

      {/* İpucu ve panel kapalıyken gelen kısa cevap: küçük, sade bir konuşma balonu. */}
      {tip && tip.kind !== "teklif" && tip.kind !== "hediye" && !panel && (
        <div
          className={`mascot-bubble fixed z-20 transition-opacity ${scrolling ? "pointer-events-none opacity-25" : "pointer-events-auto"} rounded-2xl border border-line bg-white p-3 text-sm leading-snug text-ink shadow-lg shadow-black/10 ${bottom}`}
          style={{ left: bubbleLeft, width: bubbleWidth, marginBottom: bubbleLift, transition: `left ${position.walkMs}ms linear` }}
        >
          <button type="button" aria-label="İpucunu kapat" onClick={closeTip} className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-full text-muted hover:text-ink">
            <X aria-hidden className="size-4" />
          </button>
          <p className="flex items-center gap-1.5 pr-8 text-xs font-semibold text-accent">
            {tip.kind !== "cevap" && <Lightbulb aria-hidden className="size-3.5 shrink-0" />}
            {MASCOT_NAME}
          </p>
          <p role="status" className="mt-0.5 pr-6">{tip.text}</p>
          {tip.href && <Link href={tip.href} className="flex min-h-11 items-center font-semibold underline">{tip.label}</Link>}
          {tip.wheel && (
            <button
              type="button"
              onClick={() => {
                setTip(null);
                openWheel();
              }}
              className="btn mt-2 min-h-11 w-full bg-accent text-sm text-white hover:bg-[#86500a]"
            >
              <Gift aria-hidden className="size-4" /> Çarkı çevir
            </button>
          )}
        </div>
      )}

      {/* Komut ekranı: yalnızca dolaba dokununca açılır, içinde ipucu veya kupon metni olmaz. */}
      {panel && (
        <div
          ref={sheet}
          role="dialog"
          aria-label="Remi'ye komut ver"
          className={`mascot-bubble pointer-events-auto fixed z-30 overflow-y-auto rounded-2xl border border-line bg-white p-3 text-ink shadow-xl shadow-black/20 ${bottom}`}
          style={{ left: panelLeft, width: panelWidth, marginBottom: lift, maxHeight: `calc(100dvh - ${Math.round(lift) + 150}px)` }}
        >
          <div className="flex items-start gap-1">
            <p role="status" className="min-h-11 flex-1 rounded-xl bg-paper px-3 py-2 text-sm leading-snug">{reply ?? PANEL_HELLO}</p>
            <button type="button" aria-label="Komut ekranını kapat" onClick={() => setPanel(false)} className="-mt-1 -mr-1 flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:text-ink">
              <X aria-hidden className="size-5" />
            </button>
          </div>

          {MASCOT_GROUPS.map((group) => (
            <div key={group.title} role="group" aria-label={group.title} className="mt-2.5">
              <p className="text-xs font-medium text-muted">{group.title}</p>
              <div className="mt-1 grid grid-cols-4 gap-1.5">
                {group.buttons.map((base) => {
                  const button = shownButton(base);
                  const Icon = ICONS[button.action] ?? Smile;
                  const on = isOn(button.action);
                  return (
                    <button
                      key={base.action}
                      type="button"
                      aria-pressed={group.title === "Nasıl dursun?" ? on : undefined}
                      onClick={() => obey(button.say)}
                      className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1.5 text-center text-xs leading-tight font-medium transition-colors ${on ? "bg-brand text-white" : "bg-paper hover:bg-line"}`}
                    >
                      <Icon aria-hidden className="size-[18px] shrink-0" />
                      {button.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Kısayollar: dolap seni istediğin yere götürür. */}
          <div role="group" aria-label="Kısayollar" className="mt-2.5">
            <p className="text-xs font-medium text-muted">Beni götür</p>
            <div className="mt-1 grid grid-cols-4 gap-1.5">
              {[
                ...(wheel ? [{ key: "cark", label: wheelReady ? "Çark hakkın var" : "Ödül çarkı", Icon: Gift, onClick: () => { setPanel(false); openWheel(); } }] : []),
                { key: "sepet", label: "Sepetim", Icon: ShoppingBag, href: "/sepet" },
                { key: "olcu", label: "Ölçüme göre", Icon: Ruler, href: "/arama" },
                { key: "siparis", label: "Siparişlerim", Icon: PackageSearch, href: "/hesabim" },
              ].map((item) => {
                const className = `flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1.5 text-center text-xs leading-tight font-medium transition-colors ${item.key === "cark" && wheelReady ? "bg-accent-tint text-made hover:bg-[#f6e6c3]" : "bg-paper hover:bg-line"}`;
                return "href" in item && item.href ? (
                  <Link key={item.key} href={item.href} onClick={() => setPanel(false)} className={className}>
                    <item.Icon aria-hidden className="size-[18px] shrink-0" />
                    {item.label}
                  </Link>
                ) : (
                  <button key={item.key} type="button" onClick={"onClick" in item ? item.onClick : undefined} className={className}>
                    <item.Icon aria-hidden className="size-[18px] shrink-0" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <form
            className="mt-2.5 flex gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              if (command.trim()) obey(command);
            }}
          >
            <label className="min-w-0 flex-1">
              <span className="sr-only">Remi'ye komutu yazarak ver</span>
              <input value={command} maxLength={60} onChange={(event) => setCommand(event.target.value)} placeholder="Ya da yaz: biraz sola kay" autoComplete="off" enterKeyHint="send" className="field !min-h-11 text-base md:text-sm" />
            </label>
            <button type="submit" aria-label="Komutu gönder" disabled={!command.trim()} className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand text-white disabled:opacity-40">
              <Send aria-hidden className="size-4" />
            </button>
          </form>

          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3">
            {pageHints.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  // Sıradaki sayfa bilgisini söyler; hepsi bitince baştan.
                  const next = pageHints[hintCursor.current % pageHints.length];
                  hintCursor.current += 1;
                  setPanel(false);
                  say(next, 9000);
                }}
                className="flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-accent underline"
              >
                <Lightbulb aria-hidden className="size-4 shrink-0" />
                Bu sayfada bilmem gereken ne var?
              </button>
            )}
            {showOffer && (
              <button type="button" onClick={() => obey("kupon")} className="flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-accent underline">
                <TicketPercent aria-hidden className="size-4 shrink-0" />
                {offer.code ? "Bu ürünün kuponunu göster" : "Bu ürünün kampanyasını göster"}
              </button>
            )}
            <button type="button" onClick={hide} className="ml-auto min-h-11 text-xs text-muted underline">Remi'yi bu oturumda gizle</button>
          </div>
        </div>
      )}
      <div
        ref={root}
        className={`pointer-events-none fixed left-0 z-20 ${bottom}`}
        style={{
          width: size,
          transform: `translateX(${shownX}px) translateY(${scrolling && !panel ? "62%" : "0"})`,
          transition: scrolling || position.walkMs === 0 ? "transform 280ms ease" : `transform ${position.walkMs}ms linear`,
        }}
      >
      <button
        type="button"
        aria-label={hiding ? "Saklanan Remi'yi çıkar" : "Remi'ye komut ver"}
        aria-expanded={panel}
        onClick={() => {
          muted.current = false;
          if (hiding) {
            setMode("dur");
            openPanel("Buldun beni! Kimseye söyleme, olur mu?");
            return;
          }
          if (mode === "uyku") {
            obey("uyan");
            return;
          }
          if (panel) {
            setPanel(false);
            return;
          }
          openPanel(null);
          setWaving(true);
          later(() => setWaving(false), 1600);
        }}
        className={`pointer-events-auto block w-full cursor-pointer transition-transform duration-500 ${position.walkMs > 0 ? "is-walking" : ""} ${waving ? "is-waving" : ""} ${trick === "dans" ? "is-dancing" : ""} ${trick === "zipla" ? "is-jumping" : ""}`}
        style={{ transform: `scaleX(${position.facing}) translateY(${hiding ? "68%" : "0"}) scale(${1 + fed * 0.04})`, transformOrigin: "50% 100%" }}
      >
        <MiniCabinet gaze={{ x: gaze.x * position.facing, y: gaze.y }} wink={wink} talking={Boolean(tip || (panel && reply))} sleeping={mode === "uyku"} eating={trick === "ye"} />
      </button>
      {/* Dolaba dokunulabileceğini gösterir; ipucu ve teklif balonlarında artık komut düğmesi yok. */}
      {!panel && !hiding && (
        <span aria-hidden className="absolute -top-1 right-0 flex size-5 items-center justify-center rounded-full bg-brand text-white shadow md:size-6">
          <MessageCircle className="size-3 md:size-3.5" />
        </span>
      )}
      </div>
    </>
  );
}
