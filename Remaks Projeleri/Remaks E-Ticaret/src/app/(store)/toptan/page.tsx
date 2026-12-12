import { sql } from "drizzle-orm";
import { ArrowDown, BadgeCheck, Clock3, FileText, MessageCircle, Phone, ShoppingBag, Truck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db";
import { ShowcaseRotator } from "@/components/showcase-rotator";
import type { PickerProduct } from "@/components/product-picker";
import { WholesaleForm } from "@/components/wholesale-form";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { showcasePool } from "@/lib/merchandising";
import { getSiteSettings } from "@/lib/settings";
import { WHOLESALE_MIN, WHOLESALE_TIERS } from "@/lib/wholesale";

export const metadata: Metadata = {
  title: "Toptan satış",
  description: `Bayi, otel, yurt, ofis ve proje alımları için adede göre özel fiyat. ${WHOLESALE_MIN} adetten itibaren ürünleri seç, 1 iş günü içinde faturalı fiyat teklifi gönderelim.`,
  alternates: { canonical: "/toptan" },
};

const STEPS = [
  { title: "Ürünleri seç", text: "Fotoğraflı listeden ürünleri ve adetleri seç, firma bilgilerini ekle." },
  { title: "Teklifi al", text: "1 iş günü içinde adet fiyatı, kargo ve teslim süresiyle teklif e-postana gelir." },
  { title: "Onayla", text: "Teklif sayfasından tek tıkla onayla; ödeme ve sevkiyatı birlikte planlayalım." },
];

// Merdiven bloklarının görünüşü: adet büyüdükçe blok yükselir ve koyulaşır.
const STAIR = [
  { height: "md:min-h-[300px]", tone: "bg-[#f6ead2] text-ink", sub: "text-ink/65", mark: "text-accent", rule: "border-ink/10" },
  { height: "md:min-h-[380px]", tone: "bg-[#e0a93b] text-[#1c1917]", sub: "text-[#1c1917]/70", mark: "text-[#1c1917]", rule: "border-[#1c1917]/15" },
  { height: "md:min-h-[460px]", tone: "bg-[#1c1917] text-white", sub: "text-white/65", mark: "text-[#e0a93b]", rule: "border-white/15" },
];

/** Katalog: seçicide fotoğrafı ve en düşük site fiyatıyla görünür. */
async function pickerProducts(): Promise<(PickerProduct & { slug: string })[]> {
  const { rows } = await db.execute<{ id: number; name: string; slug: string; image: string | null; price: number | null }>(sql`
    select p.id, p.name, p.slug,
      (select i.path from product_images i where i.product_id = p.id order by i.sort_order, i.id limit 1) as image,
      (select min(v.price_kurus)::int from variants v where v.product_id = p.id and v.is_active) as price
    from products p
    where p.status = 'active'
    order by p.name
  `);
  return rows.map((row) => ({ id: row.id, name: row.name, slug: row.slug, image: row.image, priceKurus: row.price }));
}

export default async function WholesalePage({ searchParams }: { searchParams: Promise<{ urun?: string }> }) {
  const { urun } = await searchParams;
  const [catalog, picks, customer, site] = await Promise.all([pickerProducts(), showcasePool(), getCurrentCustomer(), getSiteSettings()]);
  const initial = typeof urun === "string" ? (catalog.find((product) => product.slug === urun)?.id ?? null) : null;
  const phone = site.company.phone;
  const whatsapp = phone.replace(/\D/g, "").replace(/^0/, "90");

  return (
    <>
      {/* Hero: solda vaat ve iletişim, sağda gerçek ürün fotoğraflarından derli toplu bir kolaj. */}
      <section className="band !mt-0 overflow-hidden bg-[#1c1917] text-white">
        <div className="wrap grid items-center gap-10 py-[clamp(8px,2vw,40px)] lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] 2xl:gap-20">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-sm font-medium text-[#e0a93b]">
              <BadgeCheck aria-hidden className="size-4" /> {WHOLESALE_MIN} adetten itibaren toptan fiyat
            </p>
            <h1 className="mt-5 max-w-[16ch] font-display text-[clamp(38px,4.6vw,88px)] leading-[0.98] font-semibold tracking-tight">Çok alana fabrikadan fiyat.</h1>
            <p className="mt-5 max-w-[52ch] text-[clamp(16px,1.15vw,20px)] leading-relaxed text-white/70">
              Bayi, otel, yurt, ofis ya da proje için mi alıyorsun? Ürünleri ve adetleri seç; firmana özel, faturalı fiyat teklifini 1 iş günü içinde gönderelim.
            </p>
            <div className="mt-8 flex flex-wrap gap-2.5">
              <a href="#teklif" className="btn min-h-[54px] bg-[#e0a93b] px-7 text-base text-[#1c1917] hover:bg-[#f0bb4d]">
                Teklif iste <ArrowDown aria-hidden className="size-5" />
              </a>
              {phone && (
                <a href={`tel:${phone.replace(/\s/g, "")}`} className="btn min-h-[54px] border border-white/20 px-5 text-white hover:bg-white/10">
                  <Phone aria-hidden className="size-4" /> {phone}
                </a>
              )}
              {whatsapp.length >= 11 && (
                <a href={`https://wa.me/${whatsapp}?text=${encodeURIComponent("Merhaba, toptan fiyat almak istiyorum.")}`} target="_blank" rel="noreferrer" className="btn min-h-[54px] border border-white/20 px-5 text-white hover:bg-white/10">
                  <MessageCircle aria-hidden className="size-4" /> WhatsApp
                </a>
              )}
            </div>
            <ul className="mt-10 grid max-w-[640px] grid-cols-3 gap-4 border-t border-white/10 pt-6 text-sm">
              {[
                { Icon: Clock3, text: "1 iş günü içinde teklif" },
                { Icon: FileText, text: "Firma adına e-fatura" },
                { Icon: Truck, text: "Türkiye geneli sevkiyat" },
              ].map(({ Icon, text }) => (
                <li key={text} className="flex flex-col gap-2 text-white/80 sm:flex-row sm:items-center">
                  <Icon aria-hidden className="size-5 shrink-0 text-[#e0a93b]" /> {text}
                </li>
              ))}
            </ul>
          </div>

          <ShowcaseRotator items={picks} />
        </div>
      </section>

      {/* Adet kademeleri: merdiven gibi yükselen bloklar. */}
      <section aria-labelledby="kademeler" className="wrap mt-[clamp(48px,5vw,104px)]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 id="kademeler" className="section-title max-w-[20ch]">Adet arttıkça fiyat düşer</h2>
          <p className="max-w-[46ch] text-[15px] text-muted">Kademeler toplam adete göre. Farklı ürünleri bir arada sayarız; kesin fiyatı teklifte yazarız.</p>
        </div>
        <ol className="mt-8 grid gap-3 md:grid-cols-3 md:items-end">
          {WHOLESALE_TIERS.map((tier, index) => {
            const look = STAIR[index];
            return (
              <li key={tier.min} className={`flex flex-col justify-between rounded-[28px] p-6 md:p-8 ${look.tone} ${look.height}`}>
                <div>
                  <p className={`text-sm font-semibold ${look.sub}`}>{index === 0 ? "Başlangıç" : index === 1 ? "Proje" : "Büyük proje"}</p>
                  <p className="price mt-2 font-display text-[clamp(64px,6vw,120px)] leading-[0.9] font-semibold tracking-tight">
                    {tier.min}
                    <span className={look.mark}>+</span>
                  </p>
                  <p className="mt-1 text-[15px] font-medium">adet</p>
                </div>
                <div className={`mt-8 border-t pt-5 ${look.rule}`}>
                  <p className="font-display text-xl font-semibold">{tier.title}</p>
                  <ul className={`mt-2 space-y-1 text-[15px] ${look.sub}`}>
                    {tier.perks.map((perk) => <li key={perk}>{perk}</li>)}
                  </ul>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Süreç: gerçekten sıralı olduğu için numaralı. */}
      <section aria-labelledby="surec" className="wrap mt-[clamp(48px,5vw,104px)]">
        <h2 id="surec" className="section-title">Üç adımda teklif</h2>
        <ol className="relative mt-8 grid gap-6 md:grid-cols-3 md:gap-10">
          <span aria-hidden className="absolute top-6 right-[calc((100%-5rem)/3)] left-6 hidden h-px bg-line md:block" />
          {STEPS.map((step, index) => (
            <li key={step.title} className="relative">
              <span className="price relative flex size-12 items-center justify-center rounded-full bg-[#1c1917] font-display text-lg font-semibold text-[#e0a93b] ring-8 ring-paper">{index + 1}</span>
              <p className="mt-4 font-display text-xl font-semibold">{step.title}</p>
              <p className="mt-1 max-w-[36ch] text-[15px] text-muted">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Form ve yanında kısa bilgi. */}
      <section id="teklif" className="wrap mt-[clamp(48px,5vw,104px)] grid scroll-mt-28 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px] xl:gap-10">
        <WholesaleForm
          products={catalog.map(({ id, name, image, priceKurus }) => ({ id, name, image, priceKurus }))}
          initialProductId={initial}
          loggedIn={customer !== null}
          contact={{ name: customer ? `${customer.firstName} ${customer.lastName}`.trim() : "", email: customer?.email ?? "", phone: customer?.phone ?? "" }}
        />
        <aside className="space-y-3 xl:sticky xl:top-28">
          <div className="rounded-[24px] bg-[#f6ead2] p-6">
            <p className="font-display text-xl font-semibold">Teklifte neler var?</p>
            <ul className="mt-3 space-y-2.5 text-[15px]">
              {["Her ürün için toptan birim fiyat ve site fiyatına göre kazancın", "Kargo ya da paletli sevkiyat ücreti", "Teslim süresi ve ödeme şekli", "Tek tıkla onay ve yazdırılabilir teklif"].map((item) => (
                <li key={item} className="flex gap-2.5"><BadgeCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-accent" /> {item}</li>
              ))}
            </ul>
          </div>
          {phone && (
            <div className="rounded-[24px] border border-line bg-white p-6">
              <p className="font-semibold">Hemen konuşmak ister misin?</p>
              <p className="mt-0.5 text-sm text-muted">{site.company.workingHours}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a href={`tel:${phone.replace(/\s/g, "")}`} className="btn btn-ghost min-h-11"><Phone aria-hidden className="size-4" /> Ara</a>
                {whatsapp.length >= 11 && (
                  <a href={`https://wa.me/${whatsapp}?text=${encodeURIComponent("Merhaba, toptan fiyat almak istiyorum.")}`} target="_blank" rel="noreferrer" className="btn btn-ghost min-h-11">
                    <MessageCircle aria-hidden className="size-4" /> WhatsApp
                  </a>
                )}
              </div>
            </div>
          )}
          <Link href="/" className="flex items-center gap-3 rounded-[24px] border border-line bg-white p-5 hover:border-accent">
            <ShoppingBag aria-hidden className="size-5 shrink-0 text-accent" />
            <span className="text-sm"><span className="font-semibold">{WHOLESALE_MIN} adetten az mı?</span> <span className="text-muted">Ürünleri doğrudan sepete ekleyip site fiyatıyla alabilirsin.</span></span>
          </Link>
        </aside>
      </section>
    </>
  );
}
