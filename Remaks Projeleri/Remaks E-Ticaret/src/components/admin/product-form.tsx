"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { saveProduct, type FormState } from "@/app/admin/actions";
import { desiOf } from "@/lib/availability";
import { USAGE_AREAS } from "@/lib/usage-areas";
import { ART_KINDS } from "../furniture-art";
import { ImageManager, type ImageRow } from "./image-manager";

export type VariantRow = {
  key: string;
  id: number | null;
  sku: string;
  barcode: string;
  colorName: string;
  colorHex: string;
  sizeLabel: string;
  price: string;
  // Üstü çizili eski fiyat (TL). Boşsa indirim gösterilmez.
  comparePrice: string;
  stock: string;
};

export type PackageRow = {
  key: string;
  label: string;
  widthCm: string;
  depthCm: string;
  heightCm: string;
  weightKg: string;
};

export type ProductFormValues = {
  id: number | null;
  name: string;
  categoryId: string;
  description: string;
  artKind: string;
  material: string;
  modelCode: string;
  doorCount: string;
  shelfCount: string;
  usageAreas: string[];
  isFlatPack: boolean;
  widthCm: string;
  depthCm: string;
  heightCm: string;
  stockShipDays: string;
  productionDays: string;
  vatRate: string;
  status: "draft" | "active" | "archived";
  variants: VariantRow[];
  packages: PackageRow[];
  images: ImageRow[];
  seoTitle: string;
  seoDescription: string;
  videoUrl: string;
  assemblyDocPath: string | null;
  assemblyMinutes: string;
  assemblyPeople: string;
};

function AssemblyDocument({ path, onChange }: { path: string | null; onChange: (path: string | null) => void }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("dosya", file);
      const response = await fetch("/api/admin/belge", { method: "POST", body: form });
      const data = (await response.json()) as { path?: string; error?: string };
      if (!response.ok || !data.path) setError(data.error ?? "Dosya yüklenemedi. Tekrar dene.");
      else onChange(data.path);
    } catch {
      setError("Dosya yüklenemedi. Bağlantını kontrol edip tekrar dene.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="text-sm">
      <p className="font-medium">Montaj şeması (PDF)</p>
      {path ? (
        <p className="mt-1 flex items-center gap-3">
          <a href={`/belge/${path}`} target="_blank" rel="noreferrer" className="underline">Şemayı aç</a>
          <button type="button" onClick={() => onChange(null)} className="text-danger underline">Kaldır</button>
        </p>
      ) : (
        <label className={`btn btn-ghost mt-1 w-full cursor-pointer ${uploading ? "pointer-events-none opacity-60" : ""}`}>
          {uploading ? "Yükleniyor" : "PDF seç"}
          <input type="file" accept="application/pdf" className="sr-only" disabled={uploading} onChange={(e) => void upload(e.target.files?.[0])} />
        </label>
      )}
      {error && <p role="alert" className="mt-1 font-medium text-danger">{error}</p>}
    </div>
  );
}

const initial: FormState = { error: null };
let nextKey = 0;
const newKey = () => `yeni-${++nextKey}`;

function numberOrNull(value: string) {
  const parsed = Number(value.replace(",", "."));
  return value.trim() === "" || Number.isNaN(parsed) ? null : parsed;
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block text-sm font-medium ${className ?? ""}`}>
      {label}
      <span className="mt-1 block font-normal">{children}</span>
    </label>
  );
}

function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-32 rounded-[20px] border border-line bg-white p-4">
      <h2 className="text-lg font-bold">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function ProductForm({
  values,
  categories,
  storeSlug,
  saved,
}: {
  values: ProductFormValues;
  categories: { id: number; name: string; parentName: string | null }[];
  storeSlug: string | null;
  saved: boolean;
}) {
  const [state, action, pending] = useActionState(saveProduct, initial);
  const [form, setForm] = useState(values);
  const set = <K extends keyof ProductFormValues>(key: K, value: ProductFormValues[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const updateVariant = (key: string, patch: Partial<VariantRow>) =>
    set("variants", form.variants.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const updatePackage = (key: string, patch: Partial<PackageRow>) =>
    set("packages", form.packages.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const payload = JSON.stringify({
    id: form.id,
    name: form.name,
    categoryId: Number(form.categoryId) || 0,
    description: form.description,
    artKind: form.artKind,
    material: form.material,
    modelCode: form.modelCode,
    doorCount: numberOrNull(form.doorCount),
    shelfCount: numberOrNull(form.shelfCount),
    usageAreas: form.usageAreas,
    isFlatPack: form.isFlatPack,
    widthCm: numberOrNull(form.widthCm),
    depthCm: numberOrNull(form.depthCm),
    heightCm: numberOrNull(form.heightCm),
    stockShipDays: numberOrNull(form.stockShipDays) ?? 0,
    productionDays: numberOrNull(form.productionDays) ?? 0,
    vatRate: numberOrNull(form.vatRate) ?? 0,
    status: form.status,
    variants: form.variants.map(({ id, sku, barcode, colorName, colorHex, sizeLabel, price, comparePrice, stock }) => ({
      id, sku, barcode, colorName, colorHex, sizeLabel, price, comparePrice, stock: numberOrNull(stock) ?? 0,
    })),
    images: form.images,
    seoTitle: form.seoTitle,
    seoDescription: form.seoDescription,
    videoUrl: form.videoUrl,
    assemblyDocPath: form.assemblyDocPath,
    assemblyMinutes: numberOrNull(form.assemblyMinutes),
    assemblyPeople: numberOrNull(form.assemblyPeople),
    // Ölçü ondalıklı yazılsa da (52,5) tam cm'ye yuvarlanır: kargo firmaları tam cm ile çalışır.
    packages: form.packages.map(({ label, widthCm, depthCm, heightCm, weightKg }) => ({
      label,
      widthCm: Math.round(numberOrNull(widthCm) ?? 0),
      depthCm: Math.round(numberOrNull(depthCm) ?? 0),
      heightCm: Math.round(numberOrNull(heightCm) ?? 0),
      weightKg: numberOrNull(weightKg) ?? 0,
    })),
  });

  const totalDesi = form.packages.reduce((sum, p) => {
    const [w, d, h, kg] = [p.widthCm, p.depthCm, p.heightCm, p.weightKg].map((v) => numberOrNull(v) ?? 0);
    return sum + (w && d && h && kg ? desiOf(w, d, h, kg * 1000) : 0);
  }, 0);

  return (
    <form action={action} className="pb-20">
      <input type="hidden" name="payload" value={payload} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/admin/urunler" className="text-sm text-brand hover:underline">Ürünlere dön</Link>
          <h1 className="font-display text-2xl font-semibold md:text-3xl">{form.id ? values.name : "Yeni ürün"}</h1>
        </div>
        {storeSlug && form.status === "active" && (
          <Link href={`/urun/${storeSlug}`} target="_blank" className="btn btn-ghost">Sitede gör</Link>
        )}
      </div>


      {/* Bölümler arası hızlı geçiş: sayfa uzun, aranan alan tek dokunuşla bulunur. */}
      <nav aria-label="Ürün formu bölümleri" className="sticky top-16 z-20 -mx-1 mt-3 flex gap-1 overflow-x-auto rounded-2xl border border-line bg-white/95 p-1 shadow-sm backdrop-blur [scrollbar-width:none]">
        {[
          ["bilgiler", "Bilgiler"],
          ["renkler", `Renk, fiyat, stok (${form.variants.length})`],
          ["gorseller", `Görseller (${form.images.length})`],
          ["koliler", `Koliler (${form.packages.length})`],
          ["yayin", "Yayın"],
          ["teslim", "Teslim"],
          ["montaj", "Montaj ve video"],
          ["seo", "SEO"],
        ].map(([id, label]) => (
          <a key={id} href={`#${id}`} className="price flex min-h-9 shrink-0 items-center rounded-xl px-3 text-[13px] font-semibold whitespace-nowrap text-ink/80 hover:bg-paper hover:text-ink">
            {label}
          </a>
        ))}
      </nav>
      <div className="mt-3 grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">

          <Section id="bilgiler" title="Ürün bilgileri">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Ürün adı" className="md:col-span-2">
                <input required value={form.name} onChange={(e) => set("name", e.target.value)} className="field" />
              </Field>
              <Field label="Kategori">
                <select required value={form.categoryId} onChange={(e) => set("categoryId", e.target.value)} className="field">
                  <option value="">Kategori seç</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.parentName ? `${category.parentName} / ${category.name}` : category.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Model kodu">
                <input value={form.modelCode} onChange={(e) => set("modelCode", e.target.value)} className="field" />
              </Field>
              <Field label="Malzeme">
                <input value={form.material} onChange={(e) => set("material", e.target.value)} className="field" />
              </Field>
              <Field label="Açıklama" className="md:col-span-2">
                <textarea rows={5} value={form.description} onChange={(e) => set("description", e.target.value)} className="field" />
              </Field>
              <Field label="Kapak sayısı">
                <input inputMode="numeric" placeholder="Yok" value={form.doorCount} onChange={(e) => set("doorCount", e.target.value)} className="field" />
              </Field>
              <Field label="Raf sayısı">
                <input inputMode="numeric" placeholder="Yok" value={form.shelfCount} onChange={(e) => set("shelfCount", e.target.value)} className="field" />
              </Field>
              <fieldset className="md:col-span-2">
                <legend className="text-sm font-medium">Kullanım alanı</legend>
                <div className="mt-1 flex flex-wrap gap-x-4">
                  {USAGE_AREAS.map((area) => (
                    <label key={area} className="flex min-h-9 items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={form.usageAreas.includes(area)}
                        onChange={(e) =>
                          set("usageAreas", e.target.checked ? [...form.usageAreas, area] : form.usageAreas.filter((a) => a !== area))
                        }
                        className="size-4 accent-brand"
                      />
                      {area}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="flex min-h-9 items-center gap-2 text-sm md:col-span-2">
                <input type="checkbox" checked={form.isFlatPack} onChange={(e) => set("isFlatPack", e.target.checked)} className="size-4 accent-brand" />
                Demonte gönderilir, müşteri montaj şemasıyla kurar
              </label>
              <div className="grid grid-cols-3 gap-3 md:col-span-2">
                <Field label="Genişlik (cm)"><input inputMode="numeric" value={form.widthCm} onChange={(e) => set("widthCm", e.target.value)} className="field" /></Field>
                <Field label="Derinlik (cm)"><input inputMode="numeric" value={form.depthCm} onChange={(e) => set("depthCm", e.target.value)} className="field" /></Field>
                <Field label="Yükseklik (cm)"><input inputMode="numeric" value={form.heightCm} onChange={(e) => set("heightCm", e.target.value)} className="field" /></Field>
              </div>
            </div>
          </Section>

          <Section id="renkler" title="Renkler, fiyat ve stok">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1060px] text-sm">
                <thead className="text-left text-muted">
                  <tr>
                    <th className="pr-2 pb-1 font-medium">Renk</th>
                    <th className="pr-2 pb-1 font-medium">Renk adı</th>
                    <th className="pr-2 pb-1 font-medium">Ölçü</th>
                    <th className="pr-2 pb-1 font-medium">Stok kodu</th>
                    <th className="pr-2 pb-1 font-medium">Barkod</th>
                    <th className="pr-2 pb-1 font-medium">Eski fiyat (TL)</th>
                    <th className="pr-2 pb-1 font-medium">Satış fiyatı (TL)</th>
                    <th className="pr-2 pb-1 font-medium">Stok</th>
                    <th className="pb-1"><span className="sr-only">İşlem</span></th>
                  </tr>
                </thead>
                <tbody>
                  {form.variants.map((row, index) => (
                    <tr key={row.key}>
                      <td className="py-1 pr-2">
                        <input type="color" aria-label={`Varyant ${index + 1} rengi`} value={row.colorHex} onChange={(e) => updateVariant(row.key, { colorHex: e.target.value })} className="h-9 w-11 cursor-pointer border border-line" />
                      </td>
                      <td className="py-1 pr-2"><input required aria-label={`Varyant ${index + 1} renk adı`} value={row.colorName} onChange={(e) => updateVariant(row.key, { colorName: e.target.value })} className="field" /></td>
                      <td className="py-1 pr-2"><input aria-label={`Varyant ${index + 1} ölçüsü`} placeholder="Yok" value={row.sizeLabel} onChange={(e) => updateVariant(row.key, { sizeLabel: e.target.value })} className="field" /></td>
                      <td className="py-1 pr-2"><input required aria-label={`Varyant ${index + 1} stok kodu`} value={row.sku} onChange={(e) => updateVariant(row.key, { sku: e.target.value })} className="field" /></td>
                      <td className="py-1 pr-2"><input inputMode="numeric" aria-label={`Varyant ${index + 1} barkodu`} placeholder="Yok" value={row.barcode} onChange={(e) => updateVariant(row.key, { barcode: e.target.value })} className="field" /></td>
                      <td className="py-1 pr-2">
                        <input inputMode="decimal" aria-label={`Varyant ${index + 1} eski fiyatı`} placeholder="Yok" value={row.comparePrice} onChange={(e) => updateVariant(row.key, { comparePrice: e.target.value })} className="field price text-muted line-through decoration-danger/60" />
                        <VariantSaving price={row.price} comparePrice={row.comparePrice} />
                      </td>
                      <td className="py-1 pr-2"><input required inputMode="decimal" aria-label={`Varyant ${index + 1} fiyatı`} value={row.price} onChange={(e) => updateVariant(row.key, { price: e.target.value })} className="field price" /></td>
                      <td className="py-1 pr-2"><input required inputMode="numeric" aria-label={`Varyant ${index + 1} stoğu`} value={row.stock} onChange={(e) => updateVariant(row.key, { stock: e.target.value })} className="field price w-20" /></td>
                      <td className="py-1">
                        <button type="button" disabled={form.variants.length === 1} onClick={() => set("variants", form.variants.filter((v) => v.key !== row.key))} className="text-danger underline disabled:invisible">Sil</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              type="button"
              onClick={() => set("variants", [...form.variants, { key: newKey(), id: null, sku: "", barcode: "", colorName: "", colorHex: "#8f9498", sizeLabel: "", price: form.variants.at(-1)?.price ?? "", comparePrice: form.variants.at(-1)?.comparePrice ?? "", stock: "0" }])}
              className="btn btn-ghost mt-3"
            >
              Varyant ekle
            </button>
            <p className="mt-3 text-[13px] text-muted">
              Eski fiyat yazarsan sitede üstü çizili görünür, aradaki fark &quot;indirim&quot; olarak yazılır. Boş bırakırsan indirim gösterilmez;
              sadece satış fiyatını düşürürsen eski fiyat otomatik dolar.
            </p>
          </Section>

          <Section id="gorseller" title="Ürün görselleri">
            <ImageManager
              images={form.images}
              colors={[...new Set(form.variants.map((v) => v.colorName.trim()).filter(Boolean))]}
              onChange={(images) => set("images", images)}
            />
            {form.images.length === 0 && (
              <div className="mt-3 flex flex-wrap items-end gap-3 rounded-xl bg-accent-tint p-3">
                <p className="flex-1 text-[13px]">Bu üründe henüz fotoğraf yok. Fotoğraf eklenene kadar sitede seçtiğin türün simgesi görünür; en kısa sürede gerçek fotoğraf ekle.</p>
                <Field label="Simge türü">
                  <select value={form.artKind} onChange={(e) => set("artKind", e.target.value)} className="field">
                    {Object.entries(ART_KINDS).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </Field>
              </div>
            )}
          </Section>

          <Section id="koliler" title="Kargo kolileri">
            {form.packages.length === 0 && <p className="mb-3 text-sm text-muted">Henüz koli eklenmedi. Kargo ücreti kolilerden hesaplanacak.</p>}
            <div className="space-y-2">
              {form.packages.map((row, index) => (
                <div key={row.key} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1.4fr_repeat(4,1fr)_auto]">
                  <Field label="Koli adı"><input required value={row.label} onChange={(e) => updatePackage(row.key, { label: e.target.value })} className="field" /></Field>
                  <Field label="En (cm)"><input required inputMode="numeric" value={row.widthCm} onChange={(e) => updatePackage(row.key, { widthCm: e.target.value })} className="field" /></Field>
                  <Field label="Boy (cm)"><input required inputMode="numeric" value={row.depthCm} onChange={(e) => updatePackage(row.key, { depthCm: e.target.value })} className="field" /></Field>
                  <Field label="Yük. (cm)"><input required inputMode="numeric" value={row.heightCm} onChange={(e) => updatePackage(row.key, { heightCm: e.target.value })} className="field" /></Field>
                  <Field label="Ağırlık (kg)"><input required inputMode="decimal" value={row.weightKg} onChange={(e) => updatePackage(row.key, { weightKg: e.target.value })} className="field" /></Field>
                  <button type="button" aria-label={`Koli ${index + 1} sil`} onClick={() => set("packages", form.packages.filter((p) => p.key !== row.key))} className="pb-2 text-sm text-danger underline">Sil</button>
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => set("packages", [...form.packages, { key: newKey(), label: `Koli ${form.packages.length + 1}`, widthCm: "", depthCm: "", heightCm: "", weightKg: "" }])}
                className="btn btn-ghost"
              >
                Koli ekle
              </button>
              {totalDesi > 0 && <p className="price text-sm font-semibold">Toplam {totalDesi} desi</p>}
            </div>
          </Section>
        </div>

        <div className="space-y-4">
          <Section id="yayin" title="Yayın durumu">
            <select aria-label="Yayın durumu" value={form.status} onChange={(e) => set("status", e.target.value as ProductFormValues["status"])} className="field">
              <option value="draft">Taslak (sitede görünmez)</option>
              <option value="active">Yayında</option>
              <option value="archived">Arşivde (sitede görünmez)</option>
            </select>
          </Section>

          <Section id="teslim" title="Teslim süreleri">
            <div className="space-y-3">
              <Field label="Stoktaysa kargoya verilme (iş günü)"><input inputMode="numeric" value={form.stockShipDays} onChange={(e) => set("stockShipDays", e.target.value)} className="field" /></Field>
              <Field label="Stokta yoksa üretim + kargo (iş günü)"><input inputMode="numeric" value={form.productionDays} onChange={(e) => set("productionDays", e.target.value)} className="field" /></Field>
              <Field label="KDV oranı (%)"><input inputMode="numeric" value={form.vatRate} onChange={(e) => set("vatRate", e.target.value)} className="field" /></Field>
            </div>
          </Section>

          <Section id="montaj" title="Montaj ve video">
            <div className="space-y-3">
              <AssemblyDocument path={form.assemblyDocPath} onChange={(path) => set("assemblyDocPath", path)} />
              <Field label="Video bağlantısı (YouTube veya Vimeo)">
                <input type="url" placeholder="https://www.youtube.com/watch?v=" value={form.videoUrl} onChange={(e) => set("videoUrl", e.target.value)} className="field" />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Kurulum süresi (dakika)"><input inputMode="numeric" placeholder="örn. 45" value={form.assemblyMinutes} onChange={(e) => set("assemblyMinutes", e.target.value.replace(/\D/g, ""))} className="field" /></Field>
                <Field label="Kaç kişiyle kurulur"><input inputMode="numeric" placeholder="örn. 2" value={form.assemblyPeople} onChange={(e) => set("assemblyPeople", e.target.value.replace(/\D/g, ""))} className="field" /></Field>
              </div>
              <p className="text-[13px] text-muted">Bu bilgiler, kolideki QR kodun açtığı kurulum sayfasında görünür. Etiketi ürünü kaydettikten sonra "Kurulum etiketi" düğmesinden yazdırırsın.</p>
            </div>
          </Section>

          <Section id="seo" title="Arama motoru (SEO)">
            <div className="space-y-3">
              <Field label={`Başlık, ${form.seoTitle.length}/70`}>
                <input maxLength={70} placeholder={form.name} value={form.seoTitle} onChange={(e) => set("seoTitle", e.target.value)} className="field" />
              </Field>
              <Field label={`Açıklama, ${form.seoDescription.length}/170`}>
                <textarea rows={3} maxLength={170} value={form.seoDescription} onChange={(e) => set("seoDescription", e.target.value)} className="field" />
              </Field>
              <p className="text-[13px] text-muted">Boş bırakırsan otomatik doldurulur: başlık ürün adı ve kategoriden, açıklama ölçü, renk, fiyat, teslim süresi ve puandan kurulur. Görsel alt metinleri de otomatik yazılır.</p>
            </div>
          </Section>

        </div>
      </div>

      <div className="fixed right-0 bottom-0 left-0 z-40 border-t border-line bg-white px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] lg:left-[264px]">
        <div className="flex items-center justify-end gap-4">
          {state.error && <p role="alert" className="flex-1 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-danger">Kaydedilmedi: {state.error}</p>}
          {!state.error && saved && !pending && <p role="status" className="flex-1 text-sm font-medium text-stock">Ürün kaydedildi.</p>}
          <button type="submit" disabled={pending} className="btn btn-primary">
            {pending ? "Kaydediliyor" : "Ürünü kaydet"}
          </button>
        </div>
      </div>
    </form>
  );
}

/** Eski fiyat ile satış fiyatı arasındaki farkı anında gösterir. */
function VariantSaving({ price, comparePrice }: { price: string; comparePrice: string }) {
  const toNumber = (value: string) => Number(value.replace(/\./g, "").replace(",", "."));
  const now = toNumber(price);
  const before = toNumber(comparePrice);
  if (!comparePrice.trim() || !Number.isFinite(now) || !Number.isFinite(before)) return null;
  if (before <= now) return <p className="mt-0.5 text-[12px] text-danger">Satış fiyatından yüksek olmalı</p>;
  const diff = before - now;
  return (
    <p className="price mt-0.5 text-[12px] font-semibold text-stock">
      {diff.toLocaleString("tr-TR", { maximumFractionDigits: 2 })} TL indirim (%{Math.round((diff / before) * 100)})
    </p>
  );
}
