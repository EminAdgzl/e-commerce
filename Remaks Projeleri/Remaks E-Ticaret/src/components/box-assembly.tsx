import { ArrowRight, Ruler } from "lucide-react";
import Link from "next/link";
import type { ProductImageRef } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import { shade } from "./furniture-art";
import { ProductVisual } from "./product-visual";

const STEPS = [
  { title: "Ölçünü yaz", text: "Dolabının iç genişliğini ve derinliğini sipariş notuna yaz." },
  { title: "Ölçüne göre kesilir", text: "Raflar milimetrik kesilir, kenarları bantlanır, koliyle gelir." },
  { title: "Yerine yerleştir", text: "Pimleri tak, rafları sırayla oturt. Alet gerekmez." },
];

// Raflar alttan üste sırayla yerine kayar; döngü bir GIF gibi tekrar eder (globals.css: .shelf-board).
const SHELVES = [372, 288, 204, 120];

/** Ölçüye göre kesilen raf: boş dolabın içine rafların sırayla dizildiği döngü animasyonu. */
export function ShelfAssembly({
  product,
}: {
  product: { slug: string; name: string; priceKurus: number; colorHex: string; colorName: string; artKind: string; images: ProductImageRef[] };
}) {
  const board = product.colorHex && product.colorHex !== "#ffffff" ? product.colorHex : "#d8b98c";
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-3 md:gap-8 lg:grid-cols-[minmax(320px,34%)_minmax(0,1fr)]">
      <div>
        <h2 id="kutu-baslik" className="section-title">Kutudan çıkar, kendin kur</h2>
        <p className="mt-1 max-w-[46ch] text-[clamp(15px,1.05vw,19px)] text-ink/80 md:mt-3">
          Dolabının içine raf mı lazım? Ölçünü ver, rafların tam o ölçüde kesilip kapına gelsin.
        </p>
        <ol className="mt-3 space-y-2 md:mt-5">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-3 rounded-2xl bg-white/60 p-2.5 md:p-3">
              <span aria-hidden className="price grid size-8 shrink-0 place-items-center rounded-full bg-brand font-display text-sm font-semibold text-white">{index + 1}</span>
              <span>
                <span className="block text-[15px] font-semibold md:text-[clamp(15px,1vw,18px)]">{step.title}</span>
                <span className="block text-sm text-ink/75">{step.text}</span>
              </span>
            </li>
          ))}
        </ol>

        <Link href="/ozel-olcu-raf" className="btn mt-3 min-h-[52px] w-full bg-brand text-base text-white hover:bg-accent md:mt-5">
          <Ruler aria-hidden className="size-5" /> Ölçünü yaz, fiyat al
        </Link>
        <Link href={`/urun/${product.slug}`} className="mt-2 flex items-center gap-3 rounded-2xl bg-white p-2 hover:outline-2 hover:outline-ink md:mt-5">
          <span className="block aspect-[2/3] w-12 shrink-0 overflow-hidden rounded-lg bg-paper md:w-16">
            <ProductVisual images={product.images} colorName={product.colorName} kind={product.artKind} colorHex={product.colorHex} thumbnail scene className="block size-full" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 block text-sm font-medium md:text-base">{product.name}</span>
            <span className="price block font-display text-lg font-semibold md:text-xl">{formatTry(product.priceKurus)}&apos;den</span>
          </span>
          <ArrowRight aria-hidden className="size-5 shrink-0" />
        </Link>
      </div>

      <svg viewBox="0 0 900 490" role="img" aria-label="Ölçüye göre kesilen rafların boş dolabın içine alttan üste sırayla yerleşmesi" className="order-first block w-full lg:order-none">
        <ellipse cx="450" cy="474" rx="360" ry="10" fill="#000" opacity="0.1" />
        {/* Boş dolap gövdesi */}
        <rect x="290" y="40" width="320" height="420" rx="3" fill={shade(board, 0.12)} />
        <rect x="306" y="56" width="288" height="388" fill="#2f2a26" opacity="0.88" />
        {/* Raf pimleri */}
        {SHELVES.map((y) => (
          <g key={y} fill="#e0a93b">
            <circle cx="314" cy={y + 18} r="3" />
            <circle cx="586" cy={y + 18} r="3" />
          </g>
        ))}
        {/* Ölçü çizgisi: raflar iç genişliğe göre kesilir */}
        <g className="shelf-measure" stroke="#1c1917" strokeWidth="2" fill="none">
          <path d="M306 24 H594 M306 16 V32 M594 16 V32" />
        </g>
        <text className="shelf-measure" x="450" y="14" textAnchor="middle" fontFamily="var(--font-display)" fontSize="18" fontWeight="600" fill="#1c1917">senin ölçün</text>
        {/* Raflar: sağdaki istifden kalkar, sırayla yerine kayar */}
        {SHELVES.map((y, index) => (
          <g key={y} className="shelf-board" style={{ animationDelay: `${index * 0.55}s`, "--dy": `${372 - (y + 21)}px` } as React.CSSProperties}>
            <rect x="306" y={y + 21} width="288" height="12" rx="1.5" fill={board} stroke="rgb(0 0 0 / 0.25)" strokeWidth="0.75" />
            <rect x="306" y={y + 21} width="288" height="3" fill="#fff" opacity="0.35" />
          </g>
        ))}
        {/* Raflar dolunca eşyalar belirir */}
        <g className="shelf-items">
          <rect x="330" y={SHELVES[0] - 20} width="16" height="41" fill="#a16207" />
          <rect x="348" y={SHELVES[0] - 10} width="14" height="31" fill="#2f4238" />
          <rect x="364" y={SHELVES[0] - 16} width="12" height="37" fill="#e3cfc0" />
          <rect x="470" y={SHELVES[1] - 6} width="70" height="27" rx="4" fill="#e3cfc0" />
          <circle cx="360" cy={SHELVES[2] + 4} r="17" fill="#e0a93b" />
          <rect x="500" y={SHELVES[2] - 14} width="14" height="35" fill="#2f4238" />
          <rect x="516" y={SHELVES[2] - 8} width="14" height="29" fill="#a16207" />
          <rect x="420" y={SHELVES[3] - 4} width="60" height="25" rx="3" fill="#f5f4f1" />
        </g>
        {/* Koli: rafların çıktığı yer */}
        <g>
          <rect x="660" y="372" width="180" height="88" fill="#c49a6c" />
          <rect x="740" y="372" width="20" height="88" fill="#e0c79f" />
          <text x="750" y="424" textAnchor="middle" fontFamily="var(--font-display)" fontSize="22" fontWeight="600" fill="#3c2a18">remaks</text>
        </g>
      </svg>
    </div>
  );
}
