import { Factory, PackageOpen, Ruler, Truck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getCategoryCounts } from "@/lib/catalog";
import { storeRating } from "@/lib/merchandising";
import { getSiteSettings } from "@/lib/settings";

export const metadata: Metadata = {
  title: "Hakkımızda",
  description: "Remaks Mobilya: İzmir'deki fabrikamızda ürettiğimiz demonte dolap, kitaplık, TV ünitesi ve rafları Türkiye'nin her yerine gönderiyoruz.",
  alternates: { canonical: "/hakkimizda" },
};

const POINTS = [
  { Icon: Factory, title: "Kendi üretimimiz", text: "Ürünlerimizi İzmir'deki fabrikamızda 18 mm, 1. sınıf suntalam ve metal gövdeyle üretiyoruz." },
  { Icon: PackageOpen, title: "Demonte, kolay kurulum", text: "Her ürün montaj şeması ve bağlantı parçalarıyla gelir; çoğunu tek başına kurarsın." },
  { Icon: Ruler, title: "Ölçüne göre", text: "Her üründe ölçüler yazılı; özel ölçü rafları da senin ölçüne göre kesiyoruz." },
  { Icon: Truck, title: "Türkiye'nin her yerine", text: "Stoktaki ürünler 2 iş gününde, stokta olmayanlar üretilip kargoya verilir." },
];

/** Gösterilen sayılar sitedeki gerçek veriden gelir. */
export default async function AboutPage() {
  const [counts, rating, site] = await Promise.all([getCategoryCounts(), storeRating(), getSiteSettings()]);
  const models = [...counts.values()].reduce((sum, count) => sum + count, 0);
  return (
    <div className="wrap-read pt-8">
      <h1 className="section-title">Hakkımızda</h1>
      <div className="mt-3 grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start">
        <div className="space-y-3 text-[clamp(15px,1.05vw,19px)] leading-relaxed text-ink/85">
          <p>Remaks Mobilya olarak evin her köşesine uyan, ölçüsü belli, kurulumu kolay mobilyalar üretiyoruz. Dolap, kitaplık, TV ünitesi, ayakkabılık, banyo ve mutfak rafları gibi ürünlerimizin hepsi demonte gelir ve kendi fabrikamızdan çıkar.</p>
          <p>Trendyol'daki Remaks mağazamızdan tanıyor olabilirsin; şimdi bütün ürünlerimizi kendi sitemizde, stok durumu, kargoya veriliş tarihi ve ölçüleriyle açıkça gösteriyoruz. Stokta olmayan ürünü de senin için üretip gönderiyoruz.</p>
          {site.company.legalName && <p className="text-[15px] text-muted">Satıcı: {site.company.legalName}{site.company.address ? `, ${site.company.address}` : ""}.</p>}
        </div>
        <dl className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-[#1c1917] p-4 text-white">
            <dt className="text-sm text-white/65">Model</dt>
            <dd className="price font-display text-[clamp(32px,2.6vw,48px)] font-semibold text-[#e0a93b]">{models}</dd>
          </div>
          {rating && (
            <div className="rounded-2xl bg-[#2f4238] p-4 text-white">
              <dt className="text-sm text-white/65">{rating.count.toLocaleString("tr-TR")} değerlendirme</dt>
              <dd className="price font-display text-[clamp(32px,2.6vw,48px)] font-semibold">{rating.average.toFixed(1).replace(".", ",")} / 5</dd>
            </div>
          )}
        </dl>
      </div>

      <ul className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {POINTS.map(({ Icon, title, text }) => (
          <li key={title} className="rounded-2xl border border-line bg-white p-5">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-accent-tint text-accent"><Icon aria-hidden className="size-6" /></span>
            <p className="card-title mt-3">{title}</p>
            <p className="mt-1 text-[15px] text-muted">{text}</p>
          </li>
        ))}
      </ul>

      <p className="mt-8 flex flex-wrap gap-3">
        <Link href="/arama" className="btn btn-primary min-h-12 px-6">Ürünlere bak</Link>
        <Link href="/iletisim" className="btn btn-ghost min-h-12 px-6">Bize ulaş</Link>
      </p>
    </div>
  );
}
