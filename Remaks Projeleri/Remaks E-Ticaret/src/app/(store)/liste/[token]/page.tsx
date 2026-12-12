import { CalendarHeart, CheckCircle2, Gift } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductVisual } from "@/components/product-visual";
import { RegistryAddToCart } from "@/components/registry-ui";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { formatTry } from "@/lib/money";
import { formatRegistryDate, publicRegistry, REGISTRY_KINDS, registryTotals } from "@/lib/registry";
import { getSiteSettings } from "@/lib/settings";

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const registry = await publicRegistry((await params).token.slice(0, 64));
  return {
    title: registry ? `${registry.title} | Ev listesi` : "Ev listesi",
    description: registry ? `${registry.ownerName} yeni evi için ihtiyaç listesini paylaştı. Listeden hediye al ya da hediye kartı gönder.` : undefined,
    robots: { index: false, follow: false },
  };
}

/** Paylaşılan ev listesi: misafir ürünü sepete ekler; ödeme alınınca listede "alındı" görünür. */
export default async function PublicRegistryPage({ params }: Props) {
  const { token } = await params;
  const registry = await publicRegistry(token.slice(0, 64));
  if (!registry) notFound();
  const [customer, site] = await Promise.all([getCurrentCustomer(), getSiteSettings()]);
  const isOwner = customer?.id === registry.customerId;
  const totals = registryTotals(registry.items);
  const date = formatRegistryDate(registry.eventDate);
  const daysLeft = registry.eventDate ? Math.ceil((new Date(`${registry.eventDate}T12:00:00Z`).getTime() - Date.now()) / 86_400_000) : null;
  const open = registry.items.filter((item) => item.purchasedQty < item.wantedQty && item.isActive && item.status === "active");
  const done = registry.items.filter((item) => !open.includes(item));

  return (
    <div className="pb-14">
      <section className="band bg-[#f6ead2]">
        <div className="wrap grid grid-cols-[minmax(0,1fr)] items-end gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,1fr)]">
          <div>
            <p className="text-sm font-medium text-accent">{REGISTRY_KINDS[registry.kind]} listesi · {registry.ownerName}</p>
            <h1 className="mt-1 font-display text-[clamp(32px,4.2vw,68px)] leading-[1.02] font-semibold">{registry.title}</h1>
            {registry.message && <p className="mt-3 max-w-[60ch] text-[16px] text-ink/80">{registry.message}</p>}
            {date && (
              <p className="mt-3 flex items-center gap-2 text-[15px] font-medium">
                <CalendarHeart aria-hidden className="size-5 text-accent" /> {date}
                {daysLeft !== null && daysLeft > 0 && <span className="price rounded-full bg-white px-2.5 py-0.5 text-[13px]">{daysLeft} gün kaldı</span>}
              </p>
            )}
          </div>
          <div className="rounded-[24px] bg-white p-5 shadow-sm">
            <p className="price font-display text-4xl font-semibold">{totals.purchased}<span className="text-xl text-muted">/{totals.wanted}</span></p>
            <p className="text-[14px] text-muted">ürün hediye edildi</p>
            <div aria-hidden className="mt-3 h-2.5 overflow-hidden rounded-full bg-paper">
              <span className="block h-full rounded-full bg-accent" style={{ width: `${totals.wanted ? (totals.purchased / totals.wanted) * 100 : 0}%` }} />
            </div>
            {site.loyalty.enabled && !isOwner && (
              <Link href={`/hediye-karti?liste=${registry.token}`} className="btn btn-ghost mt-4 min-h-11 w-full">
                <Gift aria-hidden className="size-4" /> Ürün seçemedim, hediye kartı gönder
              </Link>
            )}
            {registry.giftFundCount > 0 && <p className="mt-2 text-center text-[13px] text-muted">{registry.giftFundCount} kişi hediye kartı gönderdi.</p>}
          </div>
        </div>
      </section>

      <div className="wrap mt-6">
        {isOwner && (
          <p className="mb-4 rounded-2xl bg-accent-tint p-3 text-[14px]">
            Bu senin listen; misafirlerin bu sayfayı böyle görür. <Link href="/hesabim/ev-listem" className="font-semibold underline">Listeyi düzenle</Link>
          </p>
        )}
        {registry.items.length === 0 ? (
          <p className="rounded-2xl border border-line bg-white p-8 text-center text-muted">Bu listeye henüz ürün eklenmemiş.</p>
        ) : (
          <>
            <h2 className="section-title">{open.length ? "Hâlâ ihtiyaç var" : "Listedeki her şey alındı, teşekkürler!"}</h2>
            <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
              {open.map((item) => {
                const remaining = item.wantedQty - item.purchasedQty;
                return (
                  <li key={item.id} className="flex flex-col rounded-[20px] border border-line bg-white p-2">
                    <Link href={`/urun/${item.slug}?renk=${encodeURIComponent(item.colorName)}`} className="block aspect-[4/5] overflow-hidden rounded-2xl bg-paper">
                      <ProductVisual images={item.image ? [{ path: item.image, colorName: item.colorName }] : []} colorName={item.colorName} kind={item.artKind} colorHex={item.colorHex} alt={item.name} thumbnail className="block size-full" />
                    </Link>
                    <div className="flex flex-1 flex-col px-1 pt-2">
                      <Link href={`/urun/${item.slug}`} className="line-clamp-2 text-[14px] font-medium hover:underline">{item.name}</Link>
                      <p className="mt-0.5 text-[12px] text-muted">{item.colorName}{item.sizeLabel ? `, ${item.sizeLabel}` : ""}</p>
                      <p className="price mt-1 font-display text-lg font-semibold">{formatTry(item.priceKurus)}</p>
                      <p className="price mb-2 text-[12px] font-medium text-ink/70">{remaining} adet daha isteniyor</p>
                      <div className="mt-auto">
                        {isOwner ? null : <RegistryAddToCart token={registry.token} title={registry.title} variantId={item.variantId} remaining={remaining} />}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            {done.length > 0 && (
              <>
                <h2 className="section-title mt-8">Hediye edilenler</h2>
                <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8">
                  {done.map((item) => (
                    <li key={item.id} className="relative overflow-hidden rounded-2xl border border-line bg-white p-1.5 opacity-80">
                      <div className="aspect-square overflow-hidden rounded-xl bg-paper grayscale">
                        <ProductVisual images={item.image ? [{ path: item.image, colorName: item.colorName }] : []} colorName={item.colorName} kind={item.artKind} colorHex={item.colorHex} alt={item.name} thumbnail className="block size-full" />
                      </div>
                      <p className="mt-1 line-clamp-1 text-[12px]">{item.name}</p>
                      <span className="absolute top-2.5 left-2.5 flex items-center gap-1 rounded-full bg-stock px-2 py-0.5 text-[11px] font-semibold text-white"><CheckCircle2 aria-hidden className="size-3" /> Alındı</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        <p className="mt-8 text-center text-[13px] text-muted">Aldığın ürünü teslimat adresine sen yazarsın; liste sahibinin adresi paylaşılmaz.</p>
      </div>
    </div>
  );
}
