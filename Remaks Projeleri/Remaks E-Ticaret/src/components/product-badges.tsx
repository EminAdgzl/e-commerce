import type { ProductBadge } from "@/lib/badges";

type Kind = ProductBadge["kind"];

/** Her etiket türünün kendi rengi, kartta görünen kısa adı ve ürün sayfası satırındaki simgesi. */
const STYLE: Record<Kind, { from: string; to: string; text: string; short: string; mini: string }> = {
  "cok-satan": { from: "#ea580c", to: "#9a3412", text: "text-[#c2410c]", short: "En çok satan", mini: "Çok satan" },
  "cok-degerlendirilen": { from: "#3f5f4d", to: "#2f4238", text: "text-[#2f4238]", short: "Çok değerlendirilen", mini: "Çok yorumlu" },
  "cok-sevilen": { from: "#e11d48", to: "#9f1239", text: "text-[#be123c]", short: "En çok sevilen", mini: "Çok sevilen" },
  "cok-ziyaret": { from: "#4f46e5", to: "#3730a3", text: "text-[#3730a3]", short: "Çok bakılan", mini: "Çok bakılan" },
};

// Rozet çerçevesi: on iki dişli madalya (çok satan).
const ROSETTE = Array.from({ length: 24 }, (_, i) => {
  const angle = (Math.PI * 2 * i) / 24 - Math.PI / 2;
  const r = i % 2 === 0 ? 14 : 11.6;
  return `${(16 + r * Math.cos(angle)).toFixed(2)},${(15 + r * Math.sin(angle)).toFixed(2)}`;
}).join(" ");

/**
 * Etiket türüne özel SVG amblem; ortasında kategorideki sırası yazar.
 * Çok satan: kurdeleli madalya · Çok değerlendirilen: yıldızlı konuşma balonu ·
 * Çok sevilen: kalp · Çok bakılan: göz biçimli altıgen.
 */
export function BadgeEmblem({ kind, rank, className }: { kind: Kind; rank: number; className?: string }) {
  const { from, to } = STYLE[kind];
  // Düz renk: aynı rozet sayfada iki kez basılsa da (telefon + masaüstü) kimlik çakışması olmaz.
  const fill = from;
  const number = (y: number, size = rank > 9 ? 10.5 : 13) => (
    <text x={16} y={y} textAnchor="middle" dominantBaseline="central" fontSize={size} fontWeight={800} fill="#fff" fontFamily="inherit">
      {rank}
    </text>
  );
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      {kind === "cok-satan" && (
        <>
          <path d="M10 22 L7 31 L11 29 L13 32 L15 24 Z M22 22 L25 31 L21 29 L19 32 L17 24 Z" fill={to} />
          <polygon points={ROSETTE} fill={fill} />
          <circle cx={16} cy={15} r={8.6} fill="none" stroke="#fff" strokeOpacity={0.55} strokeWidth={1.1} />
          {number(15.3)}
        </>
      )}
      {kind === "cok-degerlendirilen" && (
        <>
          <path d="M6 4 H26 A4 4 0 0 1 30 8 V21 A4 4 0 0 1 26 25 H15 L9 30 V25 H6 A4 4 0 0 1 2 21 V8 A4 4 0 0 1 6 4 Z" fill={fill} />
          <path d="M25.5 0.8 l1.3 2.7 2.9 0.4 -2.1 2 0.5 2.9 -2.6 -1.4 -2.6 1.4 0.5 -2.9 -2.1 -2 2.9 -0.4 z" fill="#facc15" stroke="#fff" strokeWidth={0.8} />
          {number(14.6)}
        </>
      )}
      {kind === "cok-sevilen" && (
        <>
          <path d="M16 29 C5 21.5 1.5 16 1.5 10.5 C1.5 6 5 2.5 9.3 2.5 C12.2 2.5 14.6 4 16 6.4 C17.4 4 19.8 2.5 22.7 2.5 C27 2.5 30.5 6 30.5 10.5 C30.5 16 27 21.5 16 29 Z" fill={fill} />
          <path d="M6 9.5 C6.3 7.5 7.6 6.3 9.4 6" fill="none" stroke="#fff" strokeOpacity={0.6} strokeWidth={1.4} strokeLinecap="round" />
          {number(14.2)}
        </>
      )}
      {kind === "cok-ziyaret" && (
        <>
          <path d="M16 1.5 L28.5 8.75 V23.25 L16 30.5 L3.5 23.25 V8.75 Z" fill={fill} />
          <path d="M7.5 16 Q16 6.5 24.5 16 Q16 25.5 7.5 16 Z" fill="none" stroke="#fff" strokeOpacity={0.5} strokeWidth={1.1} />
          {number(16.2)}
        </>
      )}
    </svg>
  );
}

/** Görselin köşesindeki etiketler: amblem + kısa ad, altında kategori. Tek satırda kalır, taşmaz. */
export function BadgeStack({ badges, large }: { badges: ProductBadge[] | undefined; large?: boolean }) {
  if (!badges?.length) return null;
  return (
    <>
      {badges.map((badge) => {
        const style = STYLE[badge.kind];
        return (
          <span
            key={badge.kind}
            title={`${badge.category} kategorisinde ${badge.label.toLocaleLowerCase("tr")} #${badge.rank}`}
            className={`inline-flex max-w-full items-center rounded-full bg-white/95 shadow-sm ring-1 ring-black/5 backdrop-blur ${large ? "gap-2 py-1 pr-3.5 pl-1" : "gap-1 py-0.5 pr-2 pl-0.5 @[15rem]:gap-1.5 @[15rem]:pr-2.5"}`}
          >
            <BadgeEmblem kind={badge.kind} rank={badge.rank} className={`shrink-0 ${large ? "size-9" : "size-6 @[15rem]:size-7"}`} />
            <span className="min-w-0 leading-none">
              {large ? (
                <span className={`block truncate text-[13px] font-bold ${style.text}`}>{badge.label}</span>
              ) : (
                // Dar kartta (telefon) kısa ad, kategori satırı gizli; kart genişleyince tam ad ve kategori.
                <span className={`block truncate text-[11px] font-bold ${style.text}`}>
                  <span className="@[15rem]:hidden">{style.mini}</span>
                  <span className="hidden @[15rem]:inline">{style.short}</span>
                </span>
              )}
              <span className={`mt-0.5 truncate font-medium text-muted ${large ? "block text-[12px]" : "hidden text-[10px] @[15rem]:block"}`}>{badge.category}</span>
            </span>
          </span>
        );
      })}
    </>
  );
}

/** Ürün sayfası başlığının üstünde: "En çok satan Çamaşır Makinesi Dolabı #1" gibi. */
export function BadgeLine({ badges }: { badges: ProductBadge[] }) {
  if (!badges.length) return null;
  return (
    <div className="mb-1.5 flex flex-wrap gap-1.5">
      {badges.map((badge) => {
        const style = STYLE[badge.kind];
        return (
          <span key={badge.kind} className={`inline-flex items-center gap-1.5 rounded-full bg-paper py-0.5 pr-3 pl-0.5 text-[13px] font-semibold md:text-sm ${style.text}`}>
            <BadgeEmblem kind={badge.kind} rank={badge.rank} className="size-6 shrink-0" />
            {badge.label} {badge.category}
            {` #${badge.rank}`}
          </span>
        );
      })}
    </div>
  );
}
