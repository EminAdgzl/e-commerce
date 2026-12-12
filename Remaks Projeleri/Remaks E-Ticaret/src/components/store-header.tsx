import { ArrowRight, BadgePercent, Building2, Gift, Ruler, Sparkles, Truck, UserRound } from "lucide-react";
import Link from "next/link";
import { getCategoryCounts, getCategoryTree } from "@/lib/catalog";
import { categoryCovers, categoryMinPrices } from "@/lib/merchandising";
import { imageUrl } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import { getStorefront } from "@/lib/storefront";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { CartLink } from "./cart-context";
import { WheelButton } from "./prize-wheel";
import { SearchBox } from "./search-box";
import { CompareLink } from "./store-lists";

/** Remaks'ın asıl logosu (public/logo.png, kenar boşlukları kırpılmış). Altın renk açık ve koyu zeminde okunur. */
export function Logo({ className = "h-5 md:h-8" }: { light?: boolean; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/logo.png" alt="Remaks" width={451} height={96} className={`block w-auto max-w-none ${className}`} />
  );
}

export async function StoreHeader() {
  const [tree, customer, counts, minPrices, covers, storefront] = await Promise.all([getCategoryTree(), getCurrentCustomer(), getCategoryCounts(), categoryMinPrices(), categoryCovers(), getStorefront()]);
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-[#fafaf9]/95 backdrop-blur-md">
      <div className="wrap flex items-center gap-x-3 py-2 md:gap-x-6 md:py-3">
        <Link href="/" aria-label="Remaks ana sayfa">
          <Logo />
        </Link>
        <SearchBox categories={tree.flatMap((parent) => parent.children).filter((child) => (counts.get(child.id) ?? 0) > 0).map(({ name, slug }) => ({ name, slug }))} />
        <div className="flex shrink-0 items-center gap-2">
          <CompareLink />
          <Link href={customer ? "/hesabim" : "/giris"} aria-label={customer ? "Hesabım" : "Giriş yap"} className="btn btn-ghost hidden whitespace-nowrap md:inline-flex">
            <UserRound aria-hidden className="size-[18px]" />
            <span className="hidden sm:inline">{customer ? customer.firstName : "Giriş yap"}</span>
          </Link>
          <span className="hidden md:block"><CartLink /></span>
        </div>
      </div>

      <nav aria-label="Kategoriler" className="hidden md:block">
        <div className="wrap flex items-stretch gap-6">
          {/* Solda kategoriler, sağda kısayollar. Dar ekranda kategoriler yana kayar. */}
          <ul className="flex min-w-0 flex-1 items-stretch gap-[clamp(10px,0.95vw,26px)] overflow-x-auto [scrollbar-width:none]">
            {tree.map((parent) => {
              const total = parent.children.reduce((sum, child) => sum + (counts.get(child.id) ?? 0), counts.get(parent.id) ?? 0);
              // Sağdaki yuvarlak fotoğraflar: fotoğrafı olan ilk dört alt kategori.
              const faces = parent.children.filter((child) => covers[child.id]).slice(0, 4);
              return (
                // Menü başlığın altında tam genişlikte açılır: konumu li'ye değil yapışkan başlığa göre.
                <li key={parent.id} className="group flex shrink-0">
                  <Link href={`/kategori/${parent.slug}`} className="nav-tab">
                    {parent.name}
                  </Link>
                  {parent.children.length > 0 && (
                    <div className="mega invisible absolute inset-x-0 top-full z-30 hidden border-b border-line bg-[#f5f4f1] opacity-0 shadow-xl shadow-black/10 lg:block lg:group-focus-within:visible lg:group-focus-within:opacity-100 lg:group-hover:visible lg:group-hover:opacity-100">
                      <div className="wrap flex items-start gap-[clamp(24px,3vw,64px)] py-7">
                        <div className="min-w-0 flex-1">
                          <Link href={`/kategori/${parent.slug}`} className="text-[16px] font-bold tracking-[0.02em] uppercase hover:text-accent">
                            {parent.name}
                            <span className="price ml-2 text-[13px] font-medium tracking-normal text-muted normal-case">{total > 0 ? `${total} model` : "yakında"}</span>
                          </Link>
                          <ul className="mega-links mt-3">
                            {parent.children.map((child) => (
                              <li key={child.id}>
                                <Link href={`/kategori/${child.slug}`} className="flex items-baseline gap-2 py-1.5 text-[16px] hover:text-accent hover:underline">
                                  {child.name}
                                  {(counts.get(child.id) ?? 0) > 0 && <span className="price text-[13px] text-muted">{counts.get(child.id)}</span>}
                                </Link>
                              </li>
                            ))}
                          </ul>
                          <Link href={`/kategori/${parent.slug}`} className="mt-3 inline-flex items-center gap-1 text-[15px] font-semibold text-accent hover:underline">
                            Tümünü gör <ArrowRight aria-hidden className="size-4" />
                          </Link>
                        </div>
                        {faces.length > 0 && (
                          <ul className="flex shrink-0 gap-[clamp(16px,2vw,40px)]">
                            {faces.map((child) => {
                              const from = minPrices.get(child.id);
                              return (
                                <li key={child.id}>
                                  <Link href={`/kategori/${child.slug}`} className="group/face block w-[clamp(132px,10vw,180px)] text-center">
                                    <span className="block aspect-square overflow-hidden rounded-full bg-white ring-2 ring-white outline-1 outline-line transition-shadow group-hover/face:ring-accent">
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img src={imageUrl(covers[child.id], true)} alt={`${child.name} modelleri`} loading="lazy" decoding="async" width={600} height={900} className="size-full object-cover transition-transform duration-500 group-hover/face:scale-[1.06]" />
                                    </span>
                                    <span className="mt-2.5 block text-[15px] font-medium group-hover/face:text-accent">{child.name}</span>
                                    {from !== undefined && <span className="price block text-[13px] text-muted">{formatTry(from)}&apos;den başlayan</span>}
                                  </Link>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <ul className="flex shrink-0 items-stretch gap-[clamp(14px,1.6vw,28px)]">
            {storefront.wheel.enabled && (
              <li className="flex">
                <WheelButton className="nav-tab text-[#a16207]">
                  <Gift aria-hidden className="size-4" /> Çarkı çevir
                </WheelButton>
              </li>
            )}
            <li className="flex">
              <Link href="/kampanyalar" aria-label="Kampanyalar" title="Kampanyalar" className="nav-tab text-accent">
                <Sparkles aria-hidden className="size-4" /> <span className="hidden min-[2400px]:inline">Kampanyalar</span>
              </Link>
            </li>
            <li className="flex">
              <Link href="/arama?indirim=1" aria-label="İndirimdekiler" title="İndirimdekiler" className="nav-tab">
                <BadgePercent aria-hidden className="size-4 text-accent" /> <span className="hidden min-[2400px]:inline">İndirimdekiler</span>
              </Link>
            </li>
            <li className="flex">
              <Link href="/arama?stok=1" aria-label="Hemen kargoda" title="Hemen kargoda" className="nav-tab">
                <Truck aria-hidden className="size-4 text-stock" /> <span className="hidden min-[2400px]:inline">Hemen kargoda</span>
              </Link>
            </li>
            <li className="flex">
              <Link href="/olcuye-gore" aria-label="Ölçüye göre bul" title="Ölçüye göre bul" className="nav-tab">
                <Ruler aria-hidden className="size-4 text-stock" /> <span className="hidden min-[2400px]:inline">Ölçüye göre</span>
              </Link>
            </li>
            <li className="flex">
              <Link href="/ozel-olcu-raf" aria-label="Özel ölçü raf" title="Özel ölçü raf" className="nav-tab">
                <Ruler aria-hidden className="size-4 text-[#a16207]" /> <span className="hidden min-[2400px]:inline">Özel ölçü raf</span>
              </Link>
            </li>
            <li className="flex">
              <Link href="/toptan" aria-label="Toptan satış" title="Toptan satış" className="nav-tab">
                <Building2 aria-hidden className="size-4 text-[#a16207]" /> <span className="hidden min-[2400px]:inline">Toptan satış</span>
              </Link>
            </li>
          </ul>
        </div>
      </nav>
    </header>
  );
}
