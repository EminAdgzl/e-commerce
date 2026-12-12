// Gerçek ürün fotoğrafları gelene kadar kullanılan, seçilen renge boyanan çizimler.

export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  const adjust = (channel: number) => {
    const target = amount < 0 ? 0 : 255;
    return Math.round(channel + (target - channel) * Math.abs(amount));
  };
  const [r, g, b] = [adjust((n >> 16) & 255), adjust((n >> 8) & 255), adjust(n & 255)];
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

const METAL = "#26221f";
const INSIDE = "#2f2a26";

function R(props: React.SVGProps<SVGRectElement>) {
  return <rect className="art-shape" {...props} />;
}

function Handle({ x, y, h = 26 }: { x: number; y: number; h?: number }) {
  return <rect x={x} y={y} width={3.5} height={h} rx={1.75} fill={METAL} />;
}

function Legs({ x1, x2, y = 240 }: { x1: number; x2: number; y?: number }) {
  return (
    <path d={`M${x1} ${y} l-4 9 M${x2} ${y} l4 9`} stroke={METAL} strokeWidth={5} strokeLinecap="round" />
  );
}

/** Çok amaçlı dolap: bir kapak açık, raflar görünür. */
function Cabinet({ c }: { c: string }) {
  return (
    <>
      <R x={132} y={44} width={150} height={196} rx={3} fill={shade(c, -0.1)} />
      <R x={138} y={50} width={69} height={184} fill={INSIDE} />
      {[84, 120, 156, 192].map((y) => (
        <R key={y} x={138} y={y} width={69} height={5} fill={c} />
      ))}
      <rect x={146} y={70} width={14} height={14} rx={2} fill="#c9b79c" />
      <rect x={174} y={106} width={20} height={14} rx={2} fill="#8f8577" />
      <rect x={150} y={176} width={26} height={16} rx={2} fill="#a89a83" />
      <R x={207} y={50} width={69} height={184} fill={shade(c, 0.06)} />
      <Handle x={213} y={126} />
      <path d="M138 50 L104 62 L104 224 L138 234 Z" className="art-shape" fill={shade(c, 0.12)} />
      <Handle x={110} y={128} />
      <Legs x1={144} x2={270} />
    </>
  );
}

function Wardrobe({ c }: { c: string }) {
  return (
    <>
      <R x={92} y={36} width={216} height={206} rx={3} fill={shade(c, -0.1)} />
      {[96, 166, 236].map((x, index) => (
        <g key={x}>
          <R x={x} y={40} width={68} height={198} fill={shade(c, 0.06)} />
          <Handle x={index === 2 ? x + 6 : x + 58} y={124} h={34} />
        </g>
      ))}
      <Legs x1={102} x2={298} y={242} />
    </>
  );
}

function Shoe({ c }: { c: string }) {
  return (
    <>
      <R x={92} y={96} width={216} height={144} rx={3} fill={shade(c, -0.1)} />
      {[100, 148, 196].map((y) => (
        <g key={y}>
          <R x={97} y={y} width={138} height={42} fill={shade(c, 0.07)} />
          <rect x={146} y={y + 6} width={40} height={4} rx={2} fill={METAL} />
        </g>
      ))}
      <R x={240} y={100} width={63} height={136} fill={INSIDE} />
      <R x={240} y={166} width={63} height={4} fill={c} />
      <path d="M248 158 q6 -14 14 -8 l10 6 q6 2 6 6 h-30 z" fill="#b9a488" />
      <path d="M248 226 q6 -14 14 -8 l10 6 q6 2 6 6 h-30 z" fill="#7b6f60" />
      <Legs x1={102} x2={298} />
    </>
  );
}

function Coat({ c }: { c: string }) {
  return (
    <>
      <R x={112} y={44} width={176} height={150} rx={3} fill={c} />
      <R x={106} y={38} width={188} height={8} rx={2} fill={shade(c, -0.14)} />
      {[140, 186, 232].map((x) => (
        <circle key={x} cx={x} cy={70} r={4.5} fill={METAL} />
      ))}
      <path d="M128 72 h24 l8 76 q-20 8 -40 0 z" fill="#5f6b6f" />
      <path d="M222 72 h20 l6 52 q-16 6 -32 0 z" fill="#b9a488" />
      <R x={104} y={190} width={192} height={50} rx={3} fill={shade(c, -0.1)} />
      {[108, 202].map((x) => (
        <g key={x}>
          <R x={x} y={194} width={90} height={42} fill={shade(c, 0.07)} />
          <rect x={x + 30} y={200} width={30} height={3.5} rx={1.75} fill={METAL} />
        </g>
      ))}
      <Legs x1={114} x2={286} />
    </>
  );
}

function Bath({ c }: { c: string }) {
  return (
    <>
      <R x={120} y={36} width={160} height={206} rx={3} fill={shade(c, -0.1)} />
      {[124, 201].map((x, index) => (
        <g key={x}>
          <R x={x} y={40} width={75} height={70} fill={shade(c, 0.06)} />
          <Handle x={index ? x + 6 : x + 66} y={84} h={18} />
        </g>
      ))}
      <R x={124} y={114} width={152} height={124} fill={INSIDE} />
      <rect x={146} y={126} width={108} height={110} rx={4} fill="#f4f3f0" />
      <rect x={146} y={126} width={108} height={16} rx={3} fill="#e4e2dd" />
      <circle cx={200} cy={190} r={34} fill="#d9d7d2" />
      <circle cx={200} cy={190} r={25} fill="#3f4649" />
      <circle cx={162} cy={134} r={3} fill="#8d8b86" />
    </>
  );
}

function Kitchen({ c }: { c: string }) {
  return (
    <>
      <R x={70} y={36} width={260} height={74} rx={3} fill={shade(c, -0.1)} />
      {[74, 139, 204, 269].map((x, index) => (
        <g key={x}>
          <R x={x} y={40} width={57} height={66} fill={shade(c, 0.06)} />
          <Handle x={index % 2 ? x + 5 : x + 48} y={86} h={14} />
        </g>
      ))}
      <rect x={70} y={110} width={260} height={50} fill="#d9d4cc" />
      <rect x={250} y={124} width={54} height={36} rx={3} fill="#3f3b37" />
      <rect x={100} y={138} width={22} height={22} rx={3} fill="#a89a83" />
      <rect x={62} y={160} width={276} height={7} rx={2} fill={shade(c, -0.22)} />
      <R x={70} y={167} width={260} height={73} rx={2} fill={shade(c, -0.1)} />
      {[74, 139, 204, 269].map((x, index) => (
        <g key={x}>
          <R x={x} y={171} width={57} height={65} fill={shade(c, 0.06)} />
          <Handle x={index % 2 ? x + 5 : x + 48} y={178} h={14} />
        </g>
      ))}
      <Legs x1={80} x2={320} />
    </>
  );
}

function Toy({ c }: { c: string }) {
  const bins = ["#c2743d", "#5d8a8c", "#d6b25c", "#8a6c9c", "#74935f", "#c25e5e"];
  return (
    <>
      <R x={96} y={92} width={208} height={148} rx={8} fill={c} />
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const x = 104 + (i % 3) * 66;
        const y = 100 + Math.floor(i / 3) * 68;
        return (
          <g key={i}>
            <rect x={x} y={y} width={60} height={62} rx={3} fill={INSIDE} />
            <rect x={x + 5} y={y + 18} width={50} height={44} rx={5} fill={bins[i]} />
            <rect x={x + 22} y={y + 26} width={16} height={4} rx={2} fill="#fff" opacity={0.7} />
          </g>
        );
      })}
      <Legs x1={110} x2={290} />
    </>
  );
}

function Bookcase({ c }: { c: string }) {
  const books = [
    [146, 16, "#6b7a7d"], [163, 12, "#b9a488"], [176, 18, "#8c5a44"], [224, 14, "#3f4649"], [239, 18, "#c9b79c"],
  ] as const;
  return (
    <>
      <R x={118} y={34} width={164} height={208} rx={3} fill={c} />
      <R x={125} y={40} width={150} height={196} fill={INSIDE} />
      {[84, 132, 180].map((y) => (
        <R key={y} x={125} y={y} width={150} height={6} fill={c} />
      ))}
      {books.map(([x, w, color]) => (
        <rect key={x} x={x} y={52} width={w} height={32} rx={1} fill={color} />
      ))}
      {books.map(([x, w, color]) => (
        <rect key={`b${x}`} x={x - 12} y={148} width={w} height={32} rx={1} fill={color} />
      ))}
      <circle cx={232} cy={118} r={14} fill="#a89a83" />
      <rect x={140} y={110} width={40} height={22} rx={2} fill="#8f8577" />
      <rect x={196} y={202} width={48} height={32} rx={2} fill="#b9a488" />
    </>
  );
}

function Shelf({ c }: { c: string }) {
  return (
    <>
      <path d="M126 38 V246 M274 38 V246" stroke={METAL} strokeWidth={6} strokeLinecap="round" />
      {[62, 118, 174, 228].map((y) => (
        <R key={y} x={112} y={y} width={176} height={9} rx={1} fill={c} />
      ))}
      <rect x={140} y={36} width={34} height={26} rx={2} fill="#b9a488" />
      <circle cx={232} cy={102} r={15} fill="#8f8577" />
      <rect x={146} y={92} width={16} height={26} rx={1} fill="#6b7a7d" />
      <rect x={164} y={96} width={12} height={22} rx={1} fill="#c9b79c" />
      <rect x={210} y={146} width={44} height={28} rx={3} fill="#a89a83" />
      <rect x={144} y={202} width={36} height={26} rx={3} fill="#7b6f60" />
    </>
  );
}

function Console({ c }: { c: string }) {
  return (
    <>
      <ellipse cx={200} cy={82} rx={44} ry={56} fill="#e8e6e1" stroke={METAL} strokeWidth={3} />
      <ellipse cx={190} cy={70} rx={16} ry={28} fill="#fff" opacity={0.6} />
      <R x={106} y={164} width={188} height={30} rx={3} fill={c} />
      <R x={112} y={170} width={84} height={18} fill={shade(c, 0.1)} />
      <R x={204} y={170} width={84} height={18} fill={shade(c, 0.1)} />
      <rect x={142} y={177} width={24} height={3.5} rx={1.75} fill={METAL} />
      <rect x={234} y={177} width={24} height={3.5} rx={1.75} fill={METAL} />
      <path d="M116 194 L108 248 M284 194 L292 248" stroke={METAL} strokeWidth={5} strokeLinecap="round" />
    </>
  );
}

function Stand({ c }: { c: string }) {
  return (
    <>
      <path d="M120 40 V170 M280 40 V170" stroke={METAL} strokeWidth={5} strokeLinecap="round" />
      <R x={110} y={44} width={180} height={8} rx={1} fill={c} />
      <R x={110} y={100} width={180} height={8} rx={1} fill={c} />
      <rect x={140} y={72} width={20} height={28} rx={3} fill="#c9b79c" />
      <rect x={166} y={80} width={20} height={20} rx={3} fill="#8f8577" />
      <rect x={228} y={74} width={30} height={26} rx={3} fill="#a89a83" />
      <rect x={150} y={132} width={46} height={40} rx={5} fill="#2f2a26" />
      <rect x={158} y={150} width={18} height={14} fill="#6e645a" />
      <rect x={220} y={146} width={44} height={26} rx={4} fill="#e8e6e1" />
      <R x={104} y={170} width={192} height={70} rx={3} fill={shade(c, -0.1)} />
      {[108, 202].map((x) => (
        <g key={x}>
          <R x={x} y={174} width={90} height={62} fill={shade(c, 0.07)} />
          <rect x={x + 30} y={182} width={30} height={3.5} rx={1.75} fill={METAL} />
        </g>
      ))}
      <Legs x1={114} x2={286} />
    </>
  );
}

function Dresser({ c }: { c: string }) {
  return (
    <>
      <R x={106} y={90} width={188} height={150} rx={3} fill={shade(c, -0.1)} />
      {[95, 143, 191].map((y) => (
        <g key={y}>
          <R x={111} y={y} width={178} height={43} fill={shade(c, 0.07)} />
          <rect x={180} y={y + 20} width={40} height={4} rx={2} fill={METAL} />
        </g>
      ))}
      <Legs x1={116} x2={284} />
    </>
  );
}

function TvUnit({ c }: { c: string }) {
  return (
    <>
      <rect x={118} y={58} width={164} height={94} rx={4} fill="#1b1917" />
      <rect x={122} y={62} width={156} height={84} fill="#35302c" />
      <rect x={190} y={152} width={20} height={14} fill="#1b1917" />
      <R x={40} y={166} width={320} height={74} rx={3} fill={shade(c, -0.1)} />
      <R x={45} y={171} width={100} height={64} fill={shade(c, 0.07)} />
      <R x={255} y={171} width={100} height={64} fill={shade(c, 0.07)} />
      <R x={150} y={171} width={100} height={64} fill={INSIDE} />
      <R x={150} y={200} width={100} height={4} fill={c} />
      <rect x={134} y={190} width={3.5} height={22} rx={1.75} fill={METAL} />
      <rect x={262} y={190} width={3.5} height={22} rx={1.75} fill={METAL} />
      <Legs x1={54} x2={346} />
    </>
  );
}

function Coffee({ c }: { c: string }) {
  return (
    <>
      <R x={78} y={154} width={244} height={12} rx={3} fill={c} />
      <R x={102} y={196} width={196} height={8} rx={2} fill={shade(c, -0.1)} />
      <path d="M96 166 L88 248 M304 166 L312 248 M112 166 L118 240 M288 166 L282 240" stroke={METAL} strokeWidth={5} strokeLinecap="round" />
      <rect x={126} y={140} width={42} height={14} rx={2} fill="#b9a488" />
      <circle cx={246} cy={142} r={12} fill="#8f8577" />
    </>
  );
}

function Table({ c }: { c: string }) {
  return (
    <>
      <R x={60} y={122} width={280} height={13} rx={3} fill={c} />
      <R x={60} y={133} width={280} height={4} fill={shade(c, -0.25)} />
      <path d="M86 137 L72 248 M314 137 L328 248 M118 137 L128 234 M282 137 L272 234" stroke={METAL} strokeWidth={6} strokeLinecap="round" />
      <circle cx={140} cy={108} r={14} fill="#c9b79c" />
      <rect x={210} y={102} width={50} height={20} rx={3} fill="#8f8577" />
    </>
  );
}

function Desk({ c }: { c: string }) {
  return (
    <>
      <R x={52} y={120} width={296} height={12} rx={2} fill={c} />
      <R x={238} y={132} width={92} height={80} fill={shade(c, -0.1)} />
      {[136, 162, 188].map((y) => (
        <g key={y}>
          <R x={242} y={y} width={84} height={22} fill={shade(c, 0.08)} />
          <rect x={272} y={y + 9} width={24} height={3.5} rx={1.75} fill={METAL} />
        </g>
      ))}
      <path d="M70 132 L60 248 M224 132 L224 248 M336 132 L344 248" stroke={METAL} strokeWidth={5} strokeLinecap="round" />
      <rect x={108} y={62} width={92} height={56} rx={4} fill="#1b1917" />
      <rect x={112} y={66} width={84} height={46} fill="#35302c" />
      <rect x={148} y={116} width={14} height={5} fill="#1b1917" />
    </>
  );
}

export const ART_KINDS = {
  cabinet: { label: "Çok amaçlı dolap", Shape: Cabinet },
  wardrobe: { label: "Gardırop", Shape: Wardrobe },
  shoe: { label: "Ayakkabılık", Shape: Shoe },
  coat: { label: "Askılık ve portmanto", Shape: Coat },
  bath: { label: "Banyo dolabı", Shape: Bath },
  kitchen: { label: "Mutfak dolabı", Shape: Kitchen },
  toy: { label: "Oyuncak dolabı", Shape: Toy },
  bookcase: { label: "Kitaplık", Shape: Bookcase },
  shelf: { label: "Raf", Shape: Shelf },
  console: { label: "Dresuar ve konsol", Shape: Console },
  stand: { label: "Mutfak standı", Shape: Stand },
  dresser: { label: "Şifonyer ve komodin", Shape: Dresser },
  tvunit: { label: "TV ünitesi", Shape: TvUnit },
  coffee: { label: "Sehpa", Shape: Coffee },
  table: { label: "Mutfak masası", Shape: Table },
  desk: { label: "Çalışma masası", Shape: Desk },
} as const;

// Küçük görsellerde her ürün tipinin kendi duvar rengi: liste tek düze görünmesin.
const WALLS: Record<string, string> = {
  cabinet: "#d8ded3",
  wardrobe: "#e4d9cb",
  shoe: "#cfdadd",
  coat: "#e6d3c5",
  bath: "#cbdcd9",
  kitchen: "#ecdfc6",
  toy: "#dcd5e3",
  bookcase: "#d4dccb",
  shelf: "#e8dcd0",
  console: "#dbd3d6",
  stand: "#e8e0c9",
  dresser: "#d2dbe0",
  tvunit: "#e2d6c8",
  coffee: "#d6e0d6",
  table: "#ead9cb",
  desk: "#d3dad2",
};

/** Fotoğraf gelene kadar küçük görsel: ürün, duvar ve zemin olan küçük bir odada durur. */
export function SceneArt({ kind, color, title, className }: { kind: string; color: string; title?: string; className?: string }) {
  return (
    <span className={`scene ${className ?? ""}`} style={{ "--wall": WALLS[kind] ?? "#e4dfd6" } as React.CSSProperties}>
      <FurnitureArt kind={kind} color={color} title={title} className="scene-art" />
    </span>
  );
}

/** Yalnızca mobilyanın şekli: başka bir SVG'nin içine ölçekli yerleştirmek için. */
export function ArtShape({ kind, color }: { kind: string; color: string }) {
  const Shape = ART_KINDS[kind as keyof typeof ART_KINDS]?.Shape ?? Cabinet;
  return (
    <g stroke="rgb(0 0 0 / 0.16)" strokeWidth={0.75}>
      <Shape c={color} />
    </g>
  );
}

export function FurnitureArt({
  kind,
  color,
  title,
  className,
}: {
  kind: string;
  color: string;
  title?: string;
  className?: string;
}) {
  const Shape = ART_KINDS[kind as keyof typeof ART_KINDS]?.Shape ?? Cabinet;
  return (
    <svg
      viewBox="0 0 400 270"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className={className}
    >
      <ellipse cx={200} cy={251} rx={165} ry={7} fill="#000" opacity={0.13} />
      <g stroke="rgb(0 0 0 / 0.16)" strokeWidth={0.75}>
        <Shape c={color} />
      </g>
    </svg>
  );
}
