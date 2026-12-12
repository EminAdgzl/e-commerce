import { useId } from "react";

/**
 * Remaks maskotu Remi: yuvarlak hatlı, iki tonlu modern dolap. Krem lake yüz paneli, meşe gövde,
 * altın kulplu kapaklar, ince sivri ayaklar ve başında küçük bir filiz.
 * Mağazada gezen Remi, hediye/kampanya pencereleri, giriş sahnesi ve paneldeki rehber hep bu çizimi kullanır.
 */

export const REMI = {
  oakTop: "#e2b173",
  oakBottom: "#b4763b",
  oakDeep: "#8a5527",
  doorTop: "#ecc38c",
  doorBottom: "#cf9254",
  cream: "#fffaf2",
  creamShade: "#f1e3cd",
  ink: "#1c1917",
  leg: "#4a2f1c",
  gold: "#e0a93b",
  blush: "#f59aaa",
  leaf: "#6f9a5b",
  leafLight: "#9cc47f",
};

const FOODS = ["#8f8577", "#b9a488", "#d5a26a"];

function useUid() {
  return `remi${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
}

/** Gradyanlar: her çizim kendi kimliğiyle tanımlar, aynı sayfada iki Remi birbirini bozmaz. */
function Defs({ uid }: { uid: string }) {
  return (
    <defs>
      <linearGradient id={`${uid}-body`} x1="0" y1="0" x2="0.35" y2="1">
        <stop offset="0" stopColor={REMI.oakTop} />
        <stop offset="1" stopColor={REMI.oakBottom} />
      </linearGradient>
      <linearGradient id={`${uid}-door`} x1="0" y1="0" x2="0.25" y2="1">
        <stop offset="0" stopColor={REMI.doorTop} />
        <stop offset="1" stopColor={REMI.doorBottom} />
      </linearGradient>
      <linearGradient id={`${uid}-face`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={REMI.cream} />
        <stop offset="1" stopColor={REMI.creamShade} />
      </linearGradient>
    </defs>
  );
}

/** Başındaki filiz: iki yaprak, gövdeyle birlikte nefes alır. */
function Sprout() {
  return (
    <g>
      <path d="M80 20 C80 13 81 9 83 5" fill="none" stroke={REMI.leaf} strokeWidth={2.6} strokeLinecap="round" />
      <path d="M82 8 C88 -1 99 0 101 3 C95 9 88 11 82 8 Z" fill={REMI.leafLight} />
      <path d="M81 11 C75 4 66 5 64 8 C69 14 76 15 81 11 Z" fill={REMI.leaf} />
    </g>
  );
}

/** Gövde, yüz paneli ve kapaklar. `ajar` verilirse sol kapak aralanır, içindeki raf görünür. */
function Shell({ uid, ajar, children }: { uid: string; ajar?: { open: boolean }; children: React.ReactNode }) {
  return (
    <>
      <Sprout />
      {/* Gövde */}
      <rect x={24} y={18} width={112} height={148} rx={30} fill={`url(#${uid}-body)`} />
      <rect x={25.5} y={19.5} width={109} height={145} rx={28.5} fill="none" stroke="#fff" strokeOpacity={0.28} strokeWidth={1.5} />
      <path d="M38 46 C38 34 44 27 55 25" fill="none" stroke="#fff" strokeOpacity={0.5} strokeWidth={3} strokeLinecap="round" />

      {/* Yüz paneli (krem lake) */}
      <rect x={33} y={28} width={94} height={66} rx={22} fill={`url(#${uid}-face)`} />
      <rect x={33} y={28} width={94} height={66} rx={22} fill="none" stroke={REMI.oakDeep} strokeOpacity={0.18} strokeWidth={1.2} />
      {children}

      {/* Alt kapaklar */}
      {ajar ? (
        <>
          <rect x={33} y={100} width={46} height={58} rx={14} fill="#2b2420" />
          <path d="M37 130 h38" stroke={REMI.oakBottom} strokeWidth={3} />
          <rect x={44} y={117} width={10} height={13} rx={2} fill="#a89a83" />
          <path d="M49 117 q-5 -9 -1 -13 M49 117 q5 -8 8 -10" stroke={REMI.leaf} strokeWidth={2} fill="none" strokeLinecap="round" />
          <rect x={58} y={142} width={14} height={14} rx={2} fill="#8f8577" />
          <g className="mascot-door" style={{ transform: ajar.open ? "scaleX(0.42)" : "scaleX(1)" }}>
            <rect x={33} y={100} width={46} height={58} rx={14} fill={`url(#${uid}-door)`} />
            <rect x={70} y={118} width={3.2} height={22} rx={1.6} fill={REMI.gold} />
          </g>
        </>
      ) : (
        <>
          <rect x={33} y={100} width={46} height={58} rx={14} fill={`url(#${uid}-door)`} />
          <path d="M42 112 q8 12 0 28" fill="none" stroke={REMI.oakDeep} strokeOpacity={0.14} strokeWidth={1.4} strokeLinecap="round" />
          <rect x={70} y={118} width={3.2} height={22} rx={1.6} fill={REMI.gold} />
        </>
      )}
      <rect x={81} y={100} width={46} height={58} rx={14} fill={`url(#${uid}-door)`} />
      <path d="M118 112 q-8 12 0 28" fill="none" stroke={REMI.oakDeep} strokeOpacity={0.14} strokeWidth={1.4} strokeLinecap="round" />
      <rect x={86.8} y={118} width={3.2} height={22} rx={1.6} fill={REMI.gold} />
    </>
  );
}

/** İnce, dışa açılan sivri ayak; ucunda altın başlık. */
function Leg({ side }: { side: "a" | "b" }) {
  const left = side === "a";
  return (
    <g className={`dolap-leg dolap-leg-${side}`}>
      <path d={left ? "M50 160 h11 l-6 33 h-4 z" : "M99 160 h11 l-1 33 h-4 z"} fill={REMI.leg} />
      <rect x={left ? 50 : 104} y={191} width={6} height={5} rx={1.5} fill={REMI.gold} />
    </g>
  );
}

/** Kol: gövdenin yanından iner, ucunda krem eldiven. */
function Arm({ side }: { side: "a" | "b" }) {
  const left = side === "a";
  return (
    <g className={`dolap-arm dolap-arm-${side}`}>
      <path d={left ? "M27 92 Q12 104 13 124" : "M133 92 Q148 104 147 124"} fill="none" stroke={REMI.oakDeep} strokeWidth={6.5} strokeLinecap="round" />
      <circle cx={left ? 13 : 147} cy={128} r={7} fill={REMI.cream} stroke={REMI.oakDeep} strokeWidth={2} />
    </g>
  );
}

type Eye = { cx: number; state: "open" | "closed" | "happy"; lid?: number; blink?: boolean };

/** Gözler: koyu oval bebekler (beyaz pırıltılı), kırpınca krem kapak iner. */
function Eyes({ uid, eyes, gaze }: { uid: string; eyes: Eye[]; gaze: { x: number; y: number } }) {
  const gx = Math.max(-5, Math.min(5, gaze.x));
  const gy = Math.max(-4, Math.min(4, gaze.y));
  return (
    <>
      {eyes.map((eye, index) => {
        if (eye.state === "closed") {
          return <path key={index} d={`M${eye.cx - 9} 58 q9 7 18 0`} fill="none" stroke={REMI.ink} strokeWidth={3.4} strokeLinecap="round" />;
        }
        if (eye.state === "happy") {
          return <path key={index} d={`M${eye.cx - 9} 60 q9 -12 18 0`} fill="none" stroke={REMI.ink} strokeWidth={3.8} strokeLinecap="round" />;
        }
        const clip = `${uid}-eye${index}`;
        const lid = eye.lid ?? 0;
        return (
          <g key={index}>
            <clipPath id={clip}>
              <ellipse cx={eye.cx} cy={56} rx={14} ry={17} />
            </clipPath>
            <g clipPath={`url(#${clip})`}>
              <g className="mascot-pupil" style={{ transform: `translate(${gx}px, ${gy}px)` }}>
                <ellipse cx={eye.cx} cy={56} rx={8.5} ry={11} fill={REMI.ink} />
                <circle cx={eye.cx + 3} cy={51} r={3} fill="#fff" />
                <circle cx={eye.cx - 2.5} cy={61} r={1.4} fill="#fff" opacity={0.7} />
              </g>
              <g className={`mascot-lid ${eye.blink !== false && lid === 0 ? "mascot-blink" : ""}`} style={{ transform: `translateY(${lid - 100}%)` }}>
                <rect x={eye.cx - 15} y={38} width={30} height={36} fill={REMI.creamShade} />
              </g>
            </g>
            {lid >= 100 && <path d={`M${eye.cx - 9} 56 q9 7 18 0`} fill="none" stroke={REMI.ink} strokeWidth={3.4} strokeLinecap="round" />}
          </g>
        );
      })}
    </>
  );
}

function Cheeks() {
  return (
    <>
      <ellipse cx={47} cy={74} rx={6} ry={3.5} fill={REMI.blush} opacity={0.6} />
      <ellipse cx={113} cy={74} rx={6} ry={3.5} fill={REMI.blush} opacity={0.6} />
    </>
  );
}

export function MiniCabinet({ gaze, wink, talking, sleeping, eating }: { gaze: { x: number; y: number }; wink: boolean; talking: boolean; sleeping: boolean; eating: boolean }) {
  const uid = useUid();
  return (
    <svg viewBox="0 0 160 212" aria-hidden className="block h-auto w-full overflow-visible">
      <Defs uid={uid} />
      <ellipse cx={80} cy={204} rx={46} ry={5} fill="#000" opacity={0.18} />
      <Leg side="a" />
      <Leg side="b" />

      <g className="dolap-body">
        <Arm side="a" />
        <Arm side="b" />
        <Shell uid={uid}>
          <Eyes
            uid={uid}
            gaze={gaze}
            eyes={[
              { cx: 62, state: sleeping ? "closed" : "open" },
              { cx: 98, state: wink || sleeping ? "closed" : "open" },
            ]}
          />
          <Cheeks />
          {eating ? (
            <ellipse className="dolap-chew" cx={80} cy={80} rx={7} ry={6} fill={REMI.ink} />
          ) : sleeping ? (
            <path d="M74 80 h12" stroke={REMI.ink} strokeWidth={3} strokeLinecap="round" />
          ) : talking ? (
            <g>
              <path d="M71 76 q9 13 18 0 z" fill={REMI.ink} stroke={REMI.ink} strokeWidth={2} strokeLinejoin="round" />
              <path d="M75.5 82 q4.5 3.5 9 0 q-4.5 -2.5 -9 0 z" fill="#fb7185" />
            </g>
          ) : (
            <path d="M71 77 q9 8 18 0" fill="none" stroke={REMI.ink} strokeWidth={3.2} strokeLinecap="round" />
          )}
        </Shell>
      </g>

      {/* Yiyecek: ağza doğru uçan vida ve menteşe. */}
      {eating && (
        <g className="dolap-food">
          <rect x={72} y={-30} width={16} height={7} rx={2} fill={FOODS[0]} />
          <circle cx={80} cy={-36} r={5} fill={FOODS[2]} />
        </g>
      )}
      {sleeping && (
        <text x={132} y={14} fontSize={26} fontWeight={700} fill={REMI.ink} className="dolap-zzz">Z</text>
      )}
    </svg>
  );
}

/**
 * Remi sevinçli pozda: gülüyor, bir eliyle sağ tarafı (hediye tutarını) parmağıyla gösteriyor,
 * öbür eliyle "okey" işareti yapıyor. Hediye ve kampanya pencerelerinde kullanılır.
 */
export function RemiCheer({ className }: { className?: string }) {
  const uid = useUid();
  return (
    <svg viewBox="-4 -10 214 226" aria-hidden className={className}>
      <Defs uid={uid} />
      <ellipse cx={80} cy={206} rx={46} ry={5} fill="#000" opacity={0.25} />
      <Leg side="a" />
      <Leg side="b" />

      {/* Sol kol: havada "okey" işareti */}
      <g className="remi-ok">
        <path d="M27 90 Q6 70 13 42" fill="none" stroke={REMI.oakDeep} strokeWidth={6.5} strokeLinecap="round" />
        <circle cx={14} cy={33} r={6.5} fill="none" stroke={REMI.oakDeep} strokeWidth={5} />
        <circle cx={14} cy={33} r={6.5} fill="none" stroke={REMI.cream} strokeWidth={2.6} />
        <path d="M19 27 l5 -11 M15 25 l1 -12 M10 26 l-4 -10" stroke={REMI.oakDeep} strokeWidth={6} strokeLinecap="round" />
        <path d="M19 27 l5 -11 M15 25 l1 -12 M10 26 l-4 -10" stroke={REMI.cream} strokeWidth={3.4} strokeLinecap="round" />
      </g>

      {/* Sağ kol: işaret parmağıyla sağı gösteriyor */}
      <g className="remi-point">
        <path d="M133 88 Q158 74 174 60" fill="none" stroke={REMI.oakDeep} strokeWidth={6.5} strokeLinecap="round" />
        <circle cx={179} cy={57} r={7.5} fill={REMI.cream} stroke={REMI.oakDeep} strokeWidth={2} />
        <path d="M185 54 L203 46" stroke={REMI.oakDeep} strokeWidth={6.5} strokeLinecap="round" />
        <path d="M185 54 L203 46" stroke={REMI.cream} strokeWidth={3.6} strokeLinecap="round" />
      </g>

      <Shell uid={uid}>
        <Eyes uid={uid} gaze={{ x: 0, y: 0 }} eyes={[{ cx: 62, state: "happy" }, { cx: 98, state: "happy" }]} />
        <Cheeks />
        <path d="M66 70 q14 22 28 0 z" fill={REMI.ink} stroke={REMI.ink} strokeWidth={2.5} strokeLinejoin="round" />
        <path d="M73 80 q7 6 14 0 q-7 -4 -14 0 z" fill="#fb7185" />
      </Shell>

      {/* Neşe pırıltıları */}
      <path d="M150 12 l3 -9 l3 9 l9 3 l-9 3 l-3 9 l-3 -9 l-9 -3 z" fill="#facc15" className="remi-spark" />
      <path d="M-2 98 l2 -6 l2 6 l6 2 l-6 2 l-2 6 l-2 -6 l-6 -2 z" fill="#fde68a" className="remi-spark remi-spark-b" />
    </svg>
  );
}

type AuthMood = "idle" | "email" | "password" | "peek" | "error";

/**
 * Giriş sahnesindeki büyük Remi: imleci izler, şifre yazılırken gözlerini kapatır,
 * "göster"e basınca bir gözüyle bakar; boştayken sol kapağı aralık durur.
 */
export function RemiAuth({ mood, gaze }: { mood: AuthMood; gaze: { x: number; y: number } }) {
  const uid = useUid();
  const leftLid = mood === "password" || mood === "peek" ? 100 : 0;
  const rightLid = mood === "password" ? 100 : mood === "peek" ? 45 : 0;
  const leaning = mood === "email";
  const mouth = {
    idle: "M70 77 q10 8 20 0",
    email: "M75 79 q5 4 10 0 q-5 -4 -10 0",
    password: "M73 80 h14",
    peek: "M70 77 q10 9 20 1",
    error: "M70 82 q10 -7 20 0",
  }[mood];
  return (
    <svg viewBox="0 0 160 212" aria-hidden className="mx-auto block h-auto w-full max-w-[150px] overflow-visible md:max-w-[340px]">
      <Defs uid={uid} />
      <ellipse cx={80} cy={204} rx={leaning ? 42 : 48} ry={5} fill="#000" opacity={0.3} className="mascot-part" />
      <g className={`mascot-body ${leaning ? "mascot-lean" : ""} ${mood === "error" ? "mascot-shake" : ""}`}>
        <Leg side="a" />
        <Leg side="b" />
        <Arm side="a" />
        <Arm side="b" />
        <Shell uid={uid} ajar={{ open: !(mood === "password" || mood === "peek") }}>
          <Eyes
            uid={uid}
            gaze={{ x: gaze.x / 2.4, y: gaze.y / 2.4 }}
            eyes={[
              { cx: 62, state: "open", lid: leftLid },
              { cx: 98, state: "open", lid: rightLid },
            ]}
          />
          <Cheeks />
          <path d={mouth} fill={mood === "email" ? REMI.ink : "none"} stroke={REMI.ink} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        </Shell>
      </g>
    </svg>
  );
}
