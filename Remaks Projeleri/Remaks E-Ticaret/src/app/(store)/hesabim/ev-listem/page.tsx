import { ExternalLink, Gift, Home, ListChecks } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ProductVisual } from "@/components/product-visual";
import { RegistryItemControls, RegistrySettingsForm, ShareRegistry } from "@/components/registry-ui";
import { requireCustomer } from "@/lib/customer-auth";
import { formatTry } from "@/lib/money";
import { ensureRegistry, publicRegistry, REGISTRY_KINDS, registryItemsOf, registryTotals, registryUrl } from "@/lib/registry";
import { siteUrl } from "@/lib/site-url";

export const metadata: Metadata = { title: "Ev listem", robots: { index: false } };

export default async function MyRegistryPage() {
  const customer = await requireCustomer("/hesabim/ev-listem");
  const registry = await ensureRegistry(customer.id);
  const [items, view] = await Promise.all([registryItemsOf(registry.id), publicRegistry(registry.token)]);
  const totals = registryTotals(items);
  const url = `${siteUrl()}${registryUrl(registry.token)}`;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Ev listem</h1>
          <p className="mt-0.5 max-w-[65ch] text-[15px] text-muted">
            Yeni evin için ihtiyaçlarını listele, bağlantıyı yakınlarınla paylaş. Aldıkları ürün listede işaretlenir, aynı hediye iki kez gelmez.
          </p>
        </div>
        {registry.isPublic && (
          <Link href={registryUrl(registry.token)} target="_blank" className="btn btn-ghost min-h-11"><ExternalLink aria-hidden className="size-4" /> Listeyi misafir gibi gör</Link>
        )}
      </div>

      <div className="mt-4 grid gap-4 2xl:grid-cols-[minmax(0,1fr)_400px]">
        <section aria-labelledby="urunler" className="min-w-0">
          <div className="rounded-[20px] bg-[#1c1917] p-5 text-white">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="urunler" className="flex items-center gap-2 text-lg font-semibold"><ListChecks aria-hidden className="size-5 text-[#e0a93b]" /> {registry.title}</h2>
              <p className="price text-[15px] text-white/80">{totals.purchased}/{totals.wanted} ürün alındı</p>
            </div>
            <div aria-hidden className="mt-3 h-2 overflow-hidden rounded-full bg-white/15">
              <span className="block h-full rounded-full bg-[#e0a93b]" style={{ width: `${totals.wanted ? (totals.purchased / totals.wanted) * 100 : 0}%` }} />
            </div>
            {(view?.giftFundKurus ?? 0) > 0 && (
              <p className="price mt-3 flex items-center gap-2 text-[14px] text-[#e0a93b]"><Gift aria-hidden className="size-4" /> {view!.giftFundCount} hediye kartıyla {formatTry(view!.giftFundKurus)} cüzdanına yüklendi.</p>
            )}
          </div>

          {items.length === 0 ? (
            <div className="mt-3 rounded-[20px] border border-dashed border-line bg-white p-8 text-center">
              <Home aria-hidden className="mx-auto size-10 text-accent" />
              <p className="mt-2 text-lg font-semibold">Listen boş</p>
              <p className="mx-auto mt-1 max-w-md text-[15px] text-muted">Beğendiğin ürünün sayfasında renk ve adedi seç, "Ev listeme ekle"ye bas.</p>
              <Link href="/arama" className="btn btn-primary mt-4 min-h-11">Ürünlere göz at</Link>
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-line rounded-[20px] border border-line bg-white">
              {items.map((item) => {
                const done = item.purchasedQty >= item.wantedQty;
                return (
                  <li key={item.id} className={`flex flex-wrap items-center gap-3 p-3 ${done ? "bg-green-50/50" : ""}`}>
                    <Link href={`/urun/${item.slug}?renk=${encodeURIComponent(item.colorName)}`} className="block size-20 shrink-0 overflow-hidden rounded-xl bg-paper">
                      <ProductVisual images={item.image ? [{ path: item.image, colorName: item.colorName }] : []} colorName={item.colorName} kind={item.artKind} colorHex={item.colorHex} alt={item.name} thumbnail className="block size-full" />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <Link href={`/urun/${item.slug}`} className="line-clamp-2 text-[15px] font-medium hover:underline">{item.name}</Link>
                      <p className="text-[13px] text-muted">{item.colorName}{item.sizeLabel ? `, ${item.sizeLabel}` : ""} · <span className="price">{formatTry(item.priceKurus)}</span></p>
                      <p className={`price mt-0.5 text-[13px] font-medium ${done ? "text-stock" : "text-ink/70"}`}>{done ? "Alındı" : `${item.purchasedQty}/${item.wantedQty} alındı`}</p>
                    </div>
                    <RegistryItemControls id={item.id} wantedQty={item.wantedQty} done={done} />
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside className="grid content-start gap-4 lg:grid-cols-2 2xl:grid-cols-1">
          <section className="rounded-[20px] border border-line bg-white p-4">
            <h2 className="text-lg font-semibold">Paylaş</h2>
            {registry.isPublic ? (
              <>
                <p className="mt-0.5 mb-3 text-[14px] text-muted">Bağlantıyı alan kişi listeden ürün alabilir ya da cüzdanına hediye kartı yükleyebilir. Adresin ve soyadın görünmez.</p>
                <ShareRegistry url={url} title={registry.title} />
              </>
            ) : (
              <p className="mt-0.5 text-[14px] text-muted">Listen şu an gizli. Paylaşmak için aşağıdan "herkes görebilsin" kutusunu işaretle.</p>
            )}
          </section>
          <section className="rounded-[20px] border border-line bg-white p-4">
            <h2 className="mb-3 text-lg font-semibold">Liste ayarları</h2>
            <RegistrySettingsForm
              kinds={REGISTRY_KINDS}
              initial={{ title: registry.title, kind: registry.kind, eventDate: registry.eventDate ?? "", message: registry.message, isPublic: registry.isPublic }}
            />
          </section>
        </aside>
      </div>
    </>
  );
}
