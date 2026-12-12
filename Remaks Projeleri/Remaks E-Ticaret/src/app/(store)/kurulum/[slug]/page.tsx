import { asc, eq } from "drizzle-orm";
import { Camera, Clock3, FileText, MessageCircle, Package, PlayCircle, Users, Wrench } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductVisual } from "@/components/product-visual";
import { db } from "@/db";
import { packages, productImages, products } from "@/db/schema";
import { formatPoints } from "@/lib/points";
import { getSiteSettings } from "@/lib/settings";
import { getStorefront } from "@/lib/storefront";
import { videoEmbedUrl } from "@/lib/video";

type Props = { params: Promise<{ slug: string }> };

async function load(slug: string) {
  const [product] = await db.select().from(products).where(eq(products.slug, slug)).limit(1);
  if (!product || product.status === "draft") return null;
  const [images, boxes] = await Promise.all([
    db.select({ path: productImages.path, colorName: productImages.colorName }).from(productImages).where(eq(productImages.productId, product.id)).orderBy(asc(productImages.sortOrder)).limit(1),
    db.select({ label: packages.label }).from(packages).where(eq(packages.productId, product.id)).orderBy(asc(packages.id)),
  ]);
  return { product, images, boxes };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load((await params).slug);
  return data
    ? { title: `${data.product.name} kurulumu`, description: `${data.product.name} için kurulum videosu, montaj şeması ve ipuçları.`, alternates: { canonical: `/kurulum/${data.product.slug}` } }
    : { title: "Kurulum" };
}

const TIPS = [
  "Kutuları açmadan önce kurulacak odaya taşı; parçalar ağır olabilir.",
  "Parçaları halı ya da karton üstüne ser, yüzeyler çizilmesin.",
  "Vida ve bağlantı parçalarını şemadaki harflere göre ayır, eksik var mı say.",
  "Vidaları önce elle tuttur, gövde düzgün oturunca sık. Fazla sıkmak suntayı zedeler.",
  "Uzun dolapları devrilmeye karşı kutudaki duvar bağlantısıyla sabitle.",
];

/** Kolideki QR kodun açtığı sayfa: video, şema, süre ve takılınca yardım. */
export default async function AssemblyPage({ params }: Props) {
  const data = await load((await params).slug);
  if (!data) notFound();
  const { product, images, boxes } = data;
  const [site, storefront] = await Promise.all([getSiteSettings(), getStorefront()]);
  const embed = videoEmbedUrl(product.videoUrl);
  const reward = site.loyalty.enabled ? site.loyalty.reviewPoints + site.loyalty.reviewPhotoPoints : 0;
  const whatsapp = storefront.whatsapp.replace(/\D/g, "");
  const facts = [
    product.assemblyMinutes ? { icon: Clock3, label: "Süre", value: product.assemblyMinutes >= 60 ? `${Math.floor(product.assemblyMinutes / 60)} sa${product.assemblyMinutes % 60 ? ` ${product.assemblyMinutes % 60} dk` : ""}` : `${product.assemblyMinutes} dk` } : null,
    product.assemblyPeople ? { icon: Users, label: "Kişi", value: `${product.assemblyPeople} kişi` } : null,
    boxes.length ? { icon: Package, label: "Koli", value: `${boxes.length} koli` } : null,
    { icon: Wrench, label: "Alet", value: "Tornavida yeterli" },
  ].filter((fact): fact is NonNullable<typeof fact> => fact !== null);

  return (
    <div className="wrap-read py-8">
      <div className="flex items-center gap-4">
        <span className="block size-20 shrink-0 overflow-hidden rounded-2xl bg-paper">
          <ProductVisual images={images} colorName={null} kind={product.artKind} colorHex="#d6d3d1" alt={product.name} thumbnail className="block size-full" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium text-accent">Kurulum rehberi</p>
          <h1 className="font-display text-[clamp(22px,3vw,34px)] leading-tight font-semibold">{product.name}</h1>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {facts.map(({ icon: Icon, label, value }) => (
          <div key={label} className="rounded-2xl bg-white p-3 ring-1 ring-line">
            <dt className="flex items-center gap-1.5 text-[13px] text-muted"><Icon aria-hidden className="size-4 text-accent" /> {label}</dt>
            <dd className="mt-0.5 font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="video" className="mt-6">
        <h2 id="video" className="flex items-center gap-2 text-lg font-semibold"><PlayCircle aria-hidden className="size-5 text-accent" /> Kurulum videosu</h2>
        {embed ? (
          <div className="mt-2 aspect-video overflow-hidden rounded-2xl bg-black">
            <iframe src={embed} title={`${product.name} kurulum videosu`} className="size-full" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" loading="lazy" />
          </div>
        ) : (
          <p className="mt-2 rounded-2xl bg-paper p-4 text-[15px] text-muted">Bu ürünün videosu hazırlanıyor. Şimdilik montaj şemasını takip et; takılırsan bize yaz.</p>
        )}
      </section>

      <div className="mt-4 flex flex-wrap gap-2">
        {product.assemblyDocPath && (
          <a href={`/belge/${product.assemblyDocPath}`} target="_blank" rel="noreferrer" className="btn btn-primary min-h-12 flex-1">
            <FileText aria-hidden className="size-4" /> Montaj şemasını aç
          </a>
        )}
        {whatsapp && (
          <a href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(`Merhaba, ${product.name} kurulumunda takıldım.`)}`} target="_blank" rel="noreferrer" className="btn min-h-12 flex-1 bg-[#128c7e] text-white hover:bg-[#0f766e]">
            <MessageCircle aria-hidden className="size-4" /> Takıldım, WhatsApp&apos;tan yaz
          </a>
        )}
      </div>

      {boxes.length > 1 && (
        <section aria-labelledby="koliler" className="mt-6">
          <h2 id="koliler" className="text-lg font-semibold">Koliler</h2>
          <p className="text-[14px] text-muted">Kuruluma başlamadan bütün kolilerin geldiğini kontrol et.</p>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {boxes.map((box, index) => (
              <li key={`${box.label}-${index}`} className="flex items-center gap-2 rounded-xl bg-white p-3 ring-1 ring-line"><Package aria-hidden className="size-4 text-accent" /> {box.label || `${index + 1}. koli`}</li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="ipuclari" className="mt-6">
        <h2 id="ipuclari" className="text-lg font-semibold">Başlamadan önce</h2>
        <ol className="mt-2 space-y-2">
          {TIPS.map((tip, index) => (
            <li key={tip} className="flex gap-3 rounded-xl bg-white p-3 text-[15px] ring-1 ring-line">
              <span className="price flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-tint text-[13px] font-semibold text-accent">{index + 1}</span>
              {tip}
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-8 overflow-hidden rounded-[24px] bg-[#14532d] p-6 text-white">
        <h2 className="flex items-center gap-2 font-display text-2xl font-semibold"><Camera aria-hidden className="size-6 text-[#facc15]" /> Kurdun mu? Bir fotoğrafını görelim</h2>
        <p className="mt-1 max-w-[56ch] text-[15px] text-white/80">
          Kurduğun ürünün fotoğrafıyla yorum yaz; başka müşteriler evde nasıl durduğunu görsün.
          {reward > 0 && ` Yorumun yayınlanınca ${formatPoints(reward * 100)} cüzdanına yüklenir.`}
        </p>
        <Link href={`/urun/${product.slug}#yorumlar`} className="btn mt-4 min-h-12 bg-[#facc15] px-6 text-[#14532d] hover:bg-[#fde047]">Fotoğraflı yorum yaz</Link>
      </section>
    </div>
  );
}
