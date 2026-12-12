"use client";

import { ArrowDown, ArrowUp, Check, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { deleteRoomAction, saveRoomAction } from "@/app/admin/room-actions";
import { imageUrl } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import type { CatalogPick } from "@/lib/rooms";
import { ProductPicker } from "../product-picker";

type Values = {
  id: number | null;
  title: string;
  slug: string;
  description: string;
  coverPath: string | null;
  promotionId: number | null;
  isActive: boolean;
  sortOrder: number;
  productIds: number[];
};

export function RoomEditor({ initial, catalog, bundles }: { initial: Values; catalog: CatalogPick[]; bundles: { id: number; name: string; value: number; isActive: boolean }[] }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const byId = useMemo(() => new Map(catalog.map((item) => [item.id, item])), [catalog]);
  const selected = values.productIds.map((id) => byId.get(id)).filter((item): item is CatalogPick => Boolean(item));
  const total = selected.reduce((sum, item) => sum + (item.priceKurus ?? 0), 0);
  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setSaved(false);
    setValues((current) => ({ ...current, [key]: value }));
  };
  const move = (index: number, delta: number) => {
    const next = [...values.productIds];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    set("productIds", next);
  };

  const save = () =>
    startTransition(async () => {
      setError(null);
      const result = await saveRoomAction(values);
      if ("error" in result) return setError(result.error);
      setSaved(true);
      if (!values.id) router.replace(`/admin/odalar/${result.id}`);
      else router.refresh();
    });

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-4">
        <section className="space-y-3 rounded-[20px] border border-line bg-white p-4">
          <label className="block text-sm font-medium">
            Oda adı
            <input value={values.title} onChange={(e) => set("title", e.target.value)} maxLength={80} placeholder="Öğrenci odası, 5.000 TL altı" className="field mt-1" />
          </label>
          <label className="block text-sm font-medium">
            Adres <span className="font-normal text-muted">(boşsa addan üretilir)</span>
            <span className="mt-1 flex items-center gap-1 text-[14px]"><span className="text-muted">/odalar/</span><input value={values.slug} onChange={(e) => set("slug", e.target.value)} maxLength={80} className="field" /></span>
          </label>
          <label className="block text-sm font-medium">
            Açıklama
            <textarea value={values.description} onChange={(e) => set("description", e.target.value)} maxLength={600} rows={3} placeholder="Küçük bir oda için ders çalışma, kitap ve kıyafet düzeni tek seferde." className="field mt-1" />
          </label>
        </section>

        <section className="rounded-[20px] border border-line bg-white p-4">
          <h2 className="text-lg font-semibold">Ürünler <span className="price text-sm font-normal text-muted">({selected.length}, takım fiyatı {formatTry(total)})</span></h2>
          <div className="mt-2">
            <ProductPicker
              products={catalog.filter((item) => !values.productIds.includes(item.id))}
              value={query}
              selectedId={null}
              label="Ürün ekle"
              onChange={({ name, productId }) => {
                if (productId) {
                  set("productIds", [...values.productIds, productId].slice(0, 12));
                  setQuery("");
                } else setQuery(name);
              }}
            />
          </div>
          <ul className="mt-3 divide-y divide-line">
            {selected.map((item, index) => (
              <li key={item.id} className="flex items-center gap-3 py-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {item.image ? <img src={imageUrl(item.image, true)} alt="" className="size-14 rounded-lg bg-paper object-contain" /> : <span className="size-14 rounded-lg bg-paper" />}
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-1 text-[14px] font-medium">{item.name}</span>
                  <span className="price text-[13px] text-muted">{item.priceKurus ? formatTry(item.priceKurus) : "—"}</span>
                </span>
                <button type="button" aria-label="Yukarı" disabled={index === 0} onClick={() => move(index, -1)} className="flex size-9 items-center justify-center rounded-full hover:bg-paper disabled:opacity-30"><ArrowUp aria-hidden className="size-4" /></button>
                <button type="button" aria-label="Aşağı" disabled={index === selected.length - 1} onClick={() => move(index, 1)} className="flex size-9 items-center justify-center rounded-full hover:bg-paper disabled:opacity-30"><ArrowDown aria-hidden className="size-4" /></button>
                <button type="button" aria-label="Çıkar" onClick={() => set("productIds", values.productIds.filter((id) => id !== item.id))} className="flex size-9 items-center justify-center rounded-full text-danger hover:bg-red-50"><Trash2 aria-hidden className="size-4" /></button>
              </li>
            ))}
          </ul>
          {selected.length === 0 && <p className="mt-2 text-sm text-muted">Arama kutusuna ürün adını yaz ve listeden seç. En az 2, en fazla 12 ürün.</p>}
        </section>
      </div>

      <aside className="space-y-4">
        <section className="rounded-[20px] border border-line bg-white p-4">
          <h2 className="text-lg font-semibold">Kapak fotoğrafı</h2>
          <p className="text-[13px] text-muted">Odanın ürünlerinden birinin gerçek fotoğrafı.</p>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {selected.filter((item) => item.image).map((item) => (
              <button key={item.id} type="button" aria-pressed={values.coverPath === item.image} onClick={() => set("coverPath", item.image)} className={`relative aspect-square overflow-hidden rounded-lg border-2 bg-paper ${values.coverPath === item.image ? "border-accent" : "border-transparent"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imageUrl(item.image!, true)} alt={item.name} className="size-full object-contain" />
                {values.coverPath === item.image && <Check aria-hidden className="absolute top-1 right-1 size-4 rounded-full bg-accent text-white" />}
              </button>
            ))}
          </div>
        </section>
        <section className="space-y-3 rounded-[20px] border border-line bg-white p-4">
          <label className="block text-sm font-medium">
            Takım indirimi
            <select value={values.promotionId ?? ""} onChange={(e) => set("promotionId", e.target.value ? Number(e.target.value) : null)} className="field mt-1">
              <option value="">İndirim yok</option>
              {bundles.map((bundle) => <option key={bundle.id} value={bundle.id}>{bundle.name} (%{bundle.value}){bundle.isActive ? "" : ", kapalı"}</option>)}
            </select>
            <span className="mt-1 block text-[12px] font-normal text-muted">Kampanyalar'da &quot;Takımı tamamla&quot; türünde kampanya açıp aynı ürünleri ekle; burada seçince odada indirim yazar.</span>
          </label>
          <label className="block text-sm font-medium">
            Sıra
            <input type="number" min={0} max={999} value={values.sortOrder} onChange={(e) => set("sortOrder", Math.max(0, Number(e.target.value) || 0))} className="field mt-1 w-28" />
          </label>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={values.isActive} onChange={(e) => set("isActive", e.target.checked)} className="size-5 accent-brand" /> Sitede görünsün
          </label>
        </section>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-danger">{error}</p>}
        <div className="flex gap-2">
          <button type="button" onClick={save} disabled={pending} className="btn btn-primary min-h-12 flex-1">{pending ? "Kaydediliyor..." : saved ? "Kaydedildi" : "Kaydet"}</button>
          {values.id && (
            <button
              type="button"
              onClick={() => {
                if (!confirm("Bu oda silinsin mi? Ürünler silinmez.")) return;
                startTransition(async () => {
                  await deleteRoomAction(values.id!);
                  router.replace("/admin/odalar");
                });
              }}
              className="btn btn-ghost min-h-12 text-danger"
            >
              Sil
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
