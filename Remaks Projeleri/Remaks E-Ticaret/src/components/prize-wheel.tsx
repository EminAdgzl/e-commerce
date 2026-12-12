"use client";

import { Check, Clock, Copy, Gift, LogIn, X } from "lucide-react";
import Link from "next/link";
import { PointsIcon } from "./points-icon";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useCart } from "./cart-context";

export type WheelSlice = { id: string; label: string; short: string; chance: number; chanceText: string; terms: string };
export type WheelView = { validityDays: number; prizes: WheelSlice[] };

type Result = { already: boolean; prizeId: string; label: string; terms: string; code: string | null; expiresAt: string | null; used: boolean; nextSpinAt: string; wallet?: boolean };

const LOGO_MARK = "/apple-icon.png";
const STATUS_EVENT = "remaks-cark-durum";

const OPEN_EVENT = "remaks-cark";
const SPIN_MS = 4800;
// Dilim renkleri: markanın renkleri, yan yana gelenler birbirinden ayrışır.
const COLORS = [
  { fill: "#2f4238", text: "#ffffff" },
  { fill: "#e0a93b", text: "#1c1917" },
  { fill: "#e3cfc0", text: "#1c1917" },
  { fill: "#1c1917", text: "#e0a93b" },
  { fill: "#8aa594", text: "#1c1917" },
  { fill: "#a16207", text: "#ffffff" },
  { fill: "#f5f4f1", text: "#1c1917" },
  { fill: "#5d4632", text: "#ffffff" },
];

/** Sitenin herhangi bir yerinden çarkı açar. */
export function openWheel() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

/**
 * Sağ sütunda, WhatsApp düğmesinin üstünde duran yuvarlak çark düğmesi: ortasında Remaks logosu.
 * Sol alt köşe maskotundur; ikisi üst üste binmesin diye sağda durur. Çevirme hakkı varsa üstünde nokta yanar.
 */
export function WheelFab({ hideOnPhone = false }: { hideOnPhone?: boolean }) {
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    const load = () =>
      fetch("/api/cark")
        .then((response) => response.json() as Promise<{ loggedIn: boolean; spin: Result | null }>)
        .then((data) => setReady(!data.loggedIn || !data.spin))
        .catch(() => setReady(null));
    void load();
    window.addEventListener(STATUS_EVENT, load);
    return () => window.removeEventListener(STATUS_EVENT, load);
  }, []);
  return (
    <button
      type="button"
      onClick={openWheel}
      aria-label={ready === false ? "Ödül çarkı: bugünkü hakkını kullandın" : "Ödül çarkını çevir"}
      title={ready === false ? "Bugünkü çevirme hakkını kullandın" : "Çarkı çevir, ödülünü kap"}
      className={`group fixed right-3 bottom-[calc(132px+env(safe-area-inset-bottom))] z-30 size-13 ${hideOnPhone ? "max-md:hidden" : ""} rounded-full shadow-xl shadow-black/30 md:right-4 md:bottom-[88px] md:size-[60px]`}
    >
      <span aria-hidden className="mini-wheel absolute inset-0" />
      {/* Göbek: altın kenarlı koyu madalyon, logo kenara kadar oturur. */}
      <span aria-hidden className="absolute inset-[22%] overflow-hidden rounded-full bg-[#1c1917] p-[2px] shadow-[0_2px_6px_rgb(0_0_0/0.45)]" style={{ background: "linear-gradient(135deg,#f7dc8f,#c8962f 45%,#f0cf7a 70%,#8a5f12)" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={LOGO_MARK} alt="" className="size-full rounded-full object-cover" />
      </span>
      {ready && <span aria-hidden className="absolute -top-0.5 -right-0.5 size-4 animate-pulse rounded-full bg-danger ring-2 ring-white" />}
    </button>
  );
}

export function WheelButton({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <button type="button" onClick={openWheel} className={className}>
      {children}
    </button>
  );
}

const point = (cx: number, cy: number, r: number, degrees: number) => {
  const radians = (degrees * Math.PI) / 180;
  // Yuvarlanır: sunucu ve tarayıcı son basamakta farklı hesaplayıp sayfayı uyuşmazlığa düşürmesin.
  const round = (value: number) => Math.round(value * 100) / 100;
  return [round(cx + r * Math.sin(radians)), round(cy - r * Math.cos(radians))] as const;
};

function slicePath(cx: number, cy: number, r: number, from: number, to: number) {
  if (to - from >= 359.999) return `M${cx} ${cy - r} A${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`;
  const [x1, y1] = point(cx, cy, r, from);
  const [x2, y2] = point(cx, cy, r, to);
  return `M${cx} ${cy} L${x1} ${y1} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2} Z`;
}

/** Dilimler çıkma oranıyla orantılı: büyük görünen ödül gerçekten daha sık çıkar. */
function slices(prizes: WheelSlice[]) {
  let start = 0;
  return prizes.map((prize, index) => {
    const span = (prize.chance / 100) * 360;
    const slice = { prize, index, from: start, to: start + span, mid: start + span / 2 };
    start += span;
    return slice;
  });
}

function WheelDrawing({ prizes, rotation, spinning }: { prizes: WheelSlice[]; rotation: number; spinning: boolean }) {
  const size = 320;
  const c = size / 2;
  const r = c - 10;
  return (
    <div className="relative mx-auto aspect-square w-[min(300px,72vw)] md:w-[320px]">
      {/* İbre: üstte sabit durur, çark döner. */}
      <svg aria-hidden viewBox="0 0 40 46" className="absolute top-[-6px] left-1/2 z-10 w-9 -translate-x-1/2 drop-shadow">
        <path d="M20 44 L4 8 A18 18 0 0 1 36 8 Z" fill="#1c1917" />
        <circle cx="20" cy="15" r="6" fill="#e0a93b" />
      </svg>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        aria-hidden
        className="size-full drop-shadow-xl"
        style={{ transform: `rotate(${rotation}deg)`, transition: spinning ? `transform ${SPIN_MS}ms cubic-bezier(0.12, 0.8, 0.18, 1)` : "none" }}
      >
        <circle cx={c} cy={c} r={c - 2} fill="#1c1917" />
        {slices(prizes).map(({ prize, index, from, to, mid }) => {
          const color = COLORS[index % COLORS.length];
          const span = to - from;
          const [lx, ly] = point(c, c, r * 0.6, mid);
          return (
            <g key={prize.id}>
              <path d={slicePath(c, c, r, from, to)} fill={color.fill} stroke="#1c1917" strokeWidth={1.5} />
              {/* Yazı yarıçap boyunca: dar dilimde de sığar. Çok dar dilimin adı yandaki listede. */}
              {span >= 9 && (
                <text
                  x={lx}
                  y={ly}
                  fill={color.text}
                  fontSize={span >= 20 ? 15 : 12}
                  fontWeight={700}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontFamily="var(--font-display)"
                  // Sol yarıdaki yazılar ters durmasın diye öbür yöne çevrilir.
                  transform={`rotate(${mid > 180 ? mid + 90 : mid - 90} ${lx} ${ly})`}
                >
                  {prize.short}
                </text>
              )}
            </g>
          );
        })}
        {/* Kenar ışıkları ve göbek. */}
        {Array.from({ length: 16 }, (_, i) => {
          const [x, y] = point(c, c, c - 6, i * 22.5);
          return <circle key={i} cx={x} cy={y} r={3} fill={i % 2 ? "#e0a93b" : "#fafaf9"} />;
        })}

      </svg>
      {/* Göbek çarkla dönmez: logo her zaman dik ve tam ortada durur. */}
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden className="pointer-events-none absolute inset-0 size-full">
        {/* Göbek: altın kenarlı kabartma madalyon, içinde Remaks logosu (logonun koyu zemini göbeğe karışır). */}
        <defs>
          <linearGradient id="cark-altin" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f7dc8f" />
            <stop offset="0.45" stopColor="#c8962f" />
            <stop offset="0.7" stopColor="#f0cf7a" />
            <stop offset="1" stopColor="#8a5f12" />
          </linearGradient>
          <radialGradient id="cark-gobek" cx="0.4" cy="0.35" r="0.75">
            <stop offset="0" stopColor="#3a332d" />
            <stop offset="1" stopColor="#141210" />
          </radialGradient>
          <clipPath id="cark-logo"><circle cx={c} cy={c} r={33} /></clipPath>
          <filter id="cark-golge" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#000" floodOpacity="0.45" />
          </filter>
        </defs>
        <circle cx={c} cy={c} r={44} fill="url(#cark-altin)" filter="url(#cark-golge)" />
        <circle cx={c} cy={c} r={38} fill="#1c1917" />
        <circle cx={c} cy={c} r={36} fill="url(#cark-gobek)" />
        <image href={LOGO_MARK} x={c - 33} y={c - 33} width={66} height={66} clipPath="url(#cark-logo)" preserveAspectRatio="xMidYMid slice" />
        <circle cx={c} cy={c} r={36} fill="none" stroke="url(#cark-altin)" strokeWidth={1.5} opacity={0.8} />
        {/* Parlama: üst sol köşede yumuşak ışık. */}
        <ellipse cx={c - 10} cy={c - 18} rx={20} ry={9} fill="#ffffff" opacity={0.08} transform={`rotate(-25 ${c - 10} ${c - 18})`} />
      </svg>
    </div>
  );
}

/** Layout'ta bir kez durur; açma isteği sitenin her yerinden gelebilir. */
export function PrizeWheel({ view, customerEmail }: { view: WheelView; customerEmail: string | null }) {
  const { setCoupon, coupon } = useCart();
  const dialog = useRef<HTMLDialogElement>(null);
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const pathname = usePathname();
  const loggedIn = customerEmail !== null;

  useEffect(() => {
    const open = () => {
      dialog.current?.showModal();
      // Üye son 24 saatte çevirdiyse o ödül ve bir sonraki çevirme zamanı gösterilir.
      if (!loggedIn) return;
      void fetch("/api/cark")
        .then((response) => response.json() as Promise<{ spin: Result | null }>)
        .then((data) => {
          if (!data.spin) return;
          const target = slices(view.prizes).find((slice) => slice.prize.id === data.spin?.prizeId);
          if (target) setRotation(360 - target.mid);
          setResult(data.spin);
          setShown(true);
        })
        .catch(() => undefined);
    };
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, [loggedIn, view.prizes]);

  const spin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (spinning) return;
    setError(null);
    setSpinning(true);
    const response = await fetch("/api/cark", { method: "POST" }).catch(() => null);
    const data = response ? ((await response.json().catch(() => null)) as (Result & { error?: string }) | null) : null;
    if (!response?.ok || !data) {
      setSpinning(false);
      setError(data?.error ?? "Çark çevrilemedi. Bağlantını kontrol edip tekrar dene.");
      return;
    }
    setResult(data);
    window.dispatchEvent(new Event(STATUS_EVENT));
    const target = slices(view.prizes).find((slice) => slice.prize.id === data.prizeId);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Daha önce çevrilmişse veya hareket azaltılmışsa çark dönmez, sonuç hemen görünür.
    if (!target || data.already || reduced) {
      if (target) setRotation(360 - target.mid);
      setSpinning(false);
      setShown(true);
      return;
    }
    // İbre dilimin tam ortasına değil, içinde rastgele bir yere düşer: daha doğal görünür.
    const jitter = (Math.random() - 0.5) * (target.to - target.from) * 0.6;
    const finalAngle = (360 - target.mid - jitter + 360) % 360;
    setRotation((current) => current - (current % 360) + 360 * 6 + finalAngle);
    window.setTimeout(() => {
      setSpinning(false);
      setShown(true);
    }, SPIN_MS + 150);
  };

  const won = shown && result;
  const applied = won && result.code !== null && coupon === result.code;
  const expires = won && result.expiresAt ? new Date(result.expiresAt).toLocaleDateString("tr-TR", { day: "numeric", month: "long" }) : null;
  const nextSpin = won && result.nextSpinAt ? new Date(result.nextSpinAt).toLocaleString("tr-TR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" }) : null;

  return (
    <dialog
      ref={dialog}
      aria-labelledby="cark-baslik"
      onClick={(event) => {
        if (event.target === dialog.current && !spinning) dialog.current?.close();
      }}
      className="m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-[880px] overflow-y-auto rounded-[24px] bg-white p-0 text-ink backdrop:bg-black/60"
    >
      <div className="relative grid gap-5 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-8 md:p-7">
        <button type="button" onClick={() => dialog.current?.close()} disabled={spinning} aria-label="Kapat" className="absolute top-2 right-2 z-20 flex size-11 items-center justify-center rounded-full bg-white/90 shadow-sm hover:bg-paper disabled:opacity-40">
          <X aria-hidden className="size-5" />
        </button>

        <div className="flex flex-col items-center justify-center rounded-[20px] bg-[#2f4238] px-3 py-6">
          <WheelDrawing prizes={view.prizes} rotation={rotation} spinning={spinning} />
        </div>

        <div className="min-w-0">
          <h2 id="cark-baslik" className="flex items-center gap-2 pr-10 font-display text-2xl font-semibold md:text-3xl">
            <Gift aria-hidden className="size-7 text-accent" /> Çarkı çevir, ödülünü kap
          </h2>
          <p className="mt-1 text-[15px] text-muted">Üyeler çarkı 24 saatte bir çevirir, her çeviren bir ödül kazanır. Şansın aşağıda açıkça yazıyor; çarktaki dilimler de bu oranla aynı büyüklükte.</p>

          {won ? (
            <div aria-live="polite" className="mt-4 rounded-2xl border-2 border-dashed border-accent bg-accent-tint p-4">
              <p className="text-sm font-medium text-muted">{result.already ? "Son 24 saatte çevirdin. Kazandığın ödül:" : "Tebrikler, kazandın:"}</p>
              <p className="mt-0.5 font-display text-2xl font-bold">{result.label}</p>
              <p className="mt-1 text-sm">{result.terms}</p>
              {result.code && !result.used && (
                <>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <code className="rounded-lg bg-white px-3 py-1.5 font-display text-lg font-semibold tracking-wider">{result.code}</code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(result.code as string);
                        setCopied(true);
                      }}
                      className="btn btn-ghost !min-h-10 text-sm"
                    >
                      {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />} {copied ? "Kopyalandı" : "Kopyala"}
                    </button>
                  </div>
                  <button type="button" disabled={applied ?? false} onClick={() => setCoupon(result.code as string)} className="btn btn-primary mt-3 min-h-12 w-full disabled:opacity-70">
                    {applied ? "Sepetine eklendi" : "Kuponu sepetime ekle"}
                  </button>
                  {expires && <p className="mt-2 text-xs text-muted">{expires} tarihine kadar, tek siparişte geçerli.</p>}
                </>
              )}
              {result.wallet && (
                <div className="mt-3 flex items-center gap-3 rounded-xl bg-[#14532d] p-3 text-white">
                  <PointsIcon className="size-10 shrink-0" />
                  <p className="min-w-0 flex-1 text-sm">
                    <span className="block font-semibold">Cüzdanına yüklendi</span>
                    <span className="text-white/75">Sepette &quot;Cüzdanım&quot; kartından indirim olarak kullan.</span>
                  </p>
                  <Link href="/sepet" onClick={() => dialog.current?.close()} className="btn min-h-10 shrink-0 bg-[#facc15] px-4 text-sm text-[#14532d] hover:bg-[#fde047]">Sepete git</Link>
                </div>
              )}
              {result.used && <p className="mt-2 text-sm font-medium">Bu kuponu bir siparişte kullandın.</p>}
              {nextSpin && (
                <p className="mt-3 flex items-center gap-1.5 border-t border-accent/30 pt-2.5 text-sm font-medium">
                  <Clock aria-hidden className="size-4 shrink-0 text-accent" /> Bir sonraki çevirme: {nextSpin}
                </p>
              )}
            </div>
          ) : loggedIn ? (
            <form onSubmit={spin} className="mt-4">
              <p className="text-sm text-muted">Kupon hesabına tanımlanır, RemiPara cüzdanına yüklenir. 24 saat sonra yeniden çevirebilirsin.</p>
              {error && <p role="alert" className="mt-2 rounded-xl bg-red-50 p-2.5 text-sm text-danger">{error}</p>}
              <button type="submit" disabled={spinning} className="btn mt-3 min-h-[52px] w-full bg-accent text-base text-white hover:bg-[#86500a] disabled:opacity-70">
                {spinning ? "Çark dönüyor..." : "Çarkı çevir"}
              </button>
            </form>
          ) : (
            <div className="mt-4 rounded-2xl bg-paper p-4">
              <p className="font-semibold">Çark üyelere özel</p>
              <p className="mt-1 text-sm text-muted">Giriş yap, her 24 saatte bir çevir. Kazandığın kupon hesabına tanımlanır.</p>
              <Link href={`/giris?sonra=${encodeURIComponent(pathname)}`} className="btn mt-3 min-h-[52px] w-full bg-accent text-base text-white hover:bg-[#86500a]">
                <LogIn aria-hidden className="size-5" /> Giriş yap ve çevir
              </Link>
              <Link href="/kayit" className="mt-2 flex min-h-11 items-center justify-center text-sm font-semibold underline">Üye değil misin? Hemen üye ol</Link>
            </div>
          )}

          <h3 className="mt-5 text-sm font-semibold">Ödüller ve çıkma şansı</h3>
          <ul className="mt-1.5 divide-y divide-line rounded-2xl border border-line">
            {view.prizes.map((prize, index) => (
              <li key={prize.id} className={`flex items-center gap-3 px-3 py-2 ${won && result.prizeId === prize.id ? "bg-accent-tint" : ""}`}>
                <span aria-hidden className="size-3.5 shrink-0 rounded-full ring-1 ring-black/15" style={{ background: COLORS[index % COLORS.length].fill }} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{prize.label}</span>
                  <span className="block text-xs text-muted">{prize.terms}</span>
                </span>
                <span className="price text-sm font-bold">{prize.chanceText}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">
            Kupon {view.validityDays} gün geçerli ve tek kullanımlık. Başka bir kuponla birleşmez; sepetteki kampanyalardan hangisi daha avantajlıysa o uygulanır. RemiPara ödülü süresiz cüzdanında kalır; 1 RemiPara = 1 TL.
          </p>
        </div>
      </div>
    </dialog>
  );
}
