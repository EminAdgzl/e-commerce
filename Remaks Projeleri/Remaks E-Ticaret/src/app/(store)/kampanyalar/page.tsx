import { ArrowRight, BadgePercent, Clock, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Countdown } from "@/components/countdown";
import { ProductGrid } from "@/components/product-card";
import { campaignCards, type CampaignCard } from "@/lib/campaign-cards";
import { listProducts } from "@/lib/catalog";
import { imageUrl } from "@/lib/media-url";

export const metadata: Metadata = { title: "Kampanyalar", alternates: { canonical: "/kampanyalar" } };

// Kartlar sırayla bu renklerde: markanın renkleri, yan yana gelenler ayrışır.
const TONES = [
  { bg: "#1c1917", fg: "#ffffff", stamp: "#e0a93b", stampText: "#1c1917" },
  { bg: "#2f4238", fg: "#ffffff", stamp: "#e0a93b", stampText: "#1c1917" },
  { bg: "#a16207", fg: "#ffffff", stamp: "#ffffff", stampText: "#1c1917" },
  { bg: "#e3cfc0", fg: "#1c1917", stamp: "#1c1917", stampText: "#e0a93b" },
];

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "Europe/Istanbul" });

function Card({ card, index, featured, full }: { card: CampaignCard; index: number; featured: boolean; full: boolean }) {
  const tone = TONES[index % TONES.length];
  return (
    <li className={`campaign-card ${full ? "md:col-span-full" : featured ? "md:col-span-2" : ""}`} style={{ "--d": `${index * 90}ms` } as React.CSSProperties}>
      <Link
        href={card.href}
        className={`group relative flex h-full overflow-hidden rounded-[24px] shadow-lg shadow-black/10 transition-shadow hover:shadow-2xl ${featured ? "flex-col md:h-[clamp(320px,24vw,460px)] md:flex-row" : "min-h-[420px] flex-col"}`}
        style={{ background: tone.bg, color: tone.fg }}
      >
        {/* Görsel: kampanyanın kendi görseli, yoksa kapsadığı ürünün fotoğrafı. Yavaşça yakınlaşır. */}
        {card.imagePath && (
          <span aria-hidden className={`relative block shrink-0 overflow-hidden ${featured ? "h-56 md:order-2 md:h-auto md:w-[52%]" : "h-56"}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl(card.imagePath)} alt={`${card.name} kampanyası`} loading={index < 2 ? "eager" : "lazy"} className="campaign-photo size-full object-cover md:absolute md:inset-0" />
            <span className="absolute inset-0" style={{ background: featured ? `linear-gradient(to right, ${tone.bg}, transparent 45%)` : `linear-gradient(to top, ${tone.bg}, transparent 55%)` }} />
          </span>
        )}

        <span className={`relative flex flex-1 flex-col p-5 md:p-7 ${card.imagePath && !featured ? "-mt-16" : ""}`}>
          {/* Kupon gibi damga: kampanyanın değeri, üstünden ara ara ışık geçer. */}
          <span className="campaign-stamp relative inline-flex self-start overflow-hidden rounded-2xl px-4 py-2 font-display font-bold leading-none shadow-md" style={{ background: tone.stamp, color: tone.stampText }}>
            <span className={featured ? "text-[clamp(40px,4vw,72px)]" : "text-[clamp(34px,2.8vw,52px)]"}>{card.headline}</span>
          </span>

          <span className="card-title mt-4 block">{card.name}</span>
          {card.description && <span className="mt-1.5 block max-w-[46ch] text-[15px] leading-snug opacity-85 md:text-[clamp(15px,1vw,18px)]">{card.description}</span>}

          {card.conditions.length > 0 && (
            <span className="mt-3 flex flex-wrap gap-1.5">
              {card.conditions.map((condition) => (
                <span key={condition} className="rounded-full px-2.5 py-1 text-[13px] font-medium" style={{ background: `color-mix(in srgb, ${tone.fg} 12%, transparent)` }}>
                  {condition}
                </span>
              ))}
            </span>
          )}

          <span className="mt-auto flex flex-wrap items-end justify-between gap-3 pt-5">
            {card.endsAt ? (
              <span className="text-[13px]">
                <span className="mb-1 flex items-center gap-1 opacity-80"><Clock aria-hidden className="size-3.5" /> {shortDate(card.endsAt)} tarihine kadar</span>
                <Countdown endsAt={card.endsAt} />
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[13px] opacity-80"><Sparkles aria-hidden className="size-3.5" /> Süresiz</span>
            )}
            <span className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 font-semibold transition-transform group-hover:translate-x-1" style={{ background: tone.fg, color: tone.bg }}>
              Ürünlere bak <ArrowRight aria-hidden className="size-4" />
            </span>
          </span>
        </span>
      </Link>
    </li>
  );
}

export default async function CampaignsPage() {
  const [cards, onSale] = await Promise.all([campaignCards(), listProducts({ onSale: true, perPage: 12, sort: "fiyat-azalan" })]);
  return (
    <div className="wrap pt-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="section-title flex items-center gap-3">
            <BadgePercent aria-hidden className="size-[0.9em] text-accent" /> Kampanyalar
          </h1>
          <p className="mt-1 text-[clamp(15px,1.05vw,19px)] text-muted">Hepsi sepette kendiliğinden uygulanır, kod gerekmez. En avantajlısı seçilir.</p>
        </div>
        {cards.length > 0 && <p className="price rounded-full bg-accent-tint px-4 py-2 text-sm font-semibold text-accent">{cards.length} kampanya şu an geçerli</p>}
      </div>

      {cards.length === 0 ? (
        <div className="stage mt-5 p-10 text-center">
          <p className="card-title">Şu an aktif kampanya yok</p>
          <p className="mt-1 text-muted">İndirimdeki ürünlere aşağıdan bakabilirsin.</p>
        </div>
      ) : (
        <ul className="mt-5 grid gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
          {cards.map((card, index) => (
            // İlk kampanya öne çıkar; tek kampanya varsa satırı doldurur.
            <Card key={card.id} card={card} index={index} featured={index === 0 && cards.length !== 2} full={cards.length === 1} />
          ))}
        </ul>
      )}

      {onSale.items.length > 0 && (
        <section className="mt-12" aria-labelledby="indirimli">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="indirimli" className="section-title">İndirimdeki ürünler</h2>
            <Link href="/arama?indirim=1" className="font-medium hover:underline">Tümünü gör</Link>
          </div>
          <div className="mt-4"><ProductGrid products={onSale.items} /></div>
        </section>
      )}
    </div>
  );
}
