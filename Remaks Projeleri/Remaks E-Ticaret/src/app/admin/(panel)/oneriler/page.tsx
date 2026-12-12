import { ArrowRight, ClipboardList, Eye, PackageX, Snail, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getSuggestions } from "@/lib/suggestions";

export const metadata: Metadata = { title: "Öneriler" };

// Her öneri grubunun görünüşü ve personele ne yapması gerektiğini söyleyen kısa açıklama.
const LOOK: Record<string, { Icon: LucideIcon; tone: string; todo: string }> = {
  stok: { Icon: PackageX, tone: "bg-red-50 text-danger", todo: "Satış hızına göre birkaç gün içinde bitecek. Üretime veya tedarike al, stok sayısını güncelle." },
  donusum: { Icon: Eye, tone: "bg-accent-tint text-accent", todo: "Çok kişi bakıyor ama almıyor. Fiyatı, ilk fotoğrafı ve ölçü bilgisini gözden geçir; eski fiyat yazıp indirim göstermeyi dene." },
  yavas: { Icon: Snail, tone: "bg-paper text-muted", todo: "Stokta bekliyor, satmıyor. Kampanyaya ekle veya vitrinde öne çıkar." },
  eksik: { Icon: ClipboardList, tone: "bg-[#eef2ff] text-[#4338ca]", todo: "Görsel, ölçü veya açıklama eksik. Tamamlanan ürün aramada ve Google'da daha iyi görünür." },
};
const DEFAULT_LOOK = { Icon: ClipboardList, tone: "bg-paper text-muted", todo: "" };

export default async function SuggestionsPage() {
  await requireAdmin("products");
  const groups = await getSuggestions();
  const totalWork = groups.reduce((sum, group) => sum + group.total, 0);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-3xl font-semibold">Satış artırıcı öneriler</h1>
        <p className="mt-0.5 max-w-[75ch] text-[15px] text-muted">
          Son 30 ve 90 günün satış ve görüntülenme verisinden hesaplanır. {totalWork > 0 ? `Şu an ${totalWork} ürün için öneri var.` : "Şu an öneri yok, her şey yolunda."}
        </p>
      </div>

      <section aria-label="Özet" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {groups.map((group) => {
          const look = LOOK[group.key] ?? DEFAULT_LOOK;
          return (
            <a key={group.key} href={`#${group.key}`} className="flex items-center gap-3 rounded-[20px] border border-line bg-white p-4 transition-colors hover:border-ink">
              <span className={`flex size-11 shrink-0 items-center justify-center rounded-2xl ${look.tone}`}><look.Icon aria-hidden className="size-5" /></span>
              <span className="min-w-0">
                <span className="price block font-display text-2xl leading-none font-semibold">{group.total}</span>
                <span className="block truncate text-[13px] text-muted">{group.title}</span>
              </span>
            </a>
          );
        })}
      </section>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        {groups.map((group) => {
          const look = LOOK[group.key] ?? DEFAULT_LOOK;
          return (
            <section key={group.key} id={group.key} className="scroll-mt-24 rounded-[20px] border border-line bg-white p-5">
              <div className="flex items-start gap-3">
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${look.tone}`}><look.Icon aria-hidden className="size-5" /></span>
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold">
                    {group.title} <span className="price font-normal text-muted">({group.total})</span>
                  </h2>
                  {look.todo && <p className="mt-0.5 text-[13px] leading-snug text-muted"><span className="font-semibold text-ink">Ne yapmalı?</span> {look.todo}</p>}
                </div>
              </div>
              {group.items.length === 0 ? (
                <p className="mt-3 rounded-2xl bg-paper py-6 text-center text-sm text-muted">{group.empty}</p>
              ) : (
                <ul className="mt-3 divide-y divide-line">
                  {group.items.map((item) => (
                    <li key={item.productId}>
                      <Link href={`/admin/urunler/${item.productId}`} className="group flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-paper">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{item.name}</span>
                          <span className="block text-[13px] text-muted">{item.detail}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1 text-[13px] font-medium text-accent">
                          Düzenle <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {group.total > group.items.length && <p className="mt-2 text-[12px] text-muted">İlk {group.items.length} ürün gösteriliyor.</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
