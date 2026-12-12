"use client";

import { ExternalLink, FolderOpen, FolderPlus, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { deleteCategoryAction, saveCategoryAction } from "@/app/admin/settings-actions";
import { ART_KINDS, FurnitureArt } from "../furniture-art";

type Category = { id: number; name: string; slug: string; parentId: number | null; artKind: string; sortOrder: number; count: number };

const EMPTY = { id: null as number | null, name: "", parentId: null as number | null, artKind: "cabinet", sortOrder: 0 };

/** Kategori ağacı: ana kategoriler kart, alt kategoriler kartın içinde. Sağdaki form ekleme ve düzenleme içindir. */
export function CategoryManager({ categories }: { categories: Category[] }) {
  const [form, setForm] = useState(EMPTY);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const parents = categories.filter((c) => c.parentId === null);
  const childrenOf = (id: number) => categories.filter((c) => c.parentId === id);
  const totalOf = (parent: Category) => parent.count + childrenOf(parent.id).reduce((sum, child) => sum + child.count, 0);

  const edit = (category: Category) => {
    setMessage(null);
    setForm({ id: category.id, name: category.name, parentId: category.parentId, artKind: category.artKind, sortOrder: category.sortOrder });
    document.getElementById("kategori-formu")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const remove = (category: Category) => {
    if (!window.confirm(`"${category.name}" silinsin mi? İçinde ürün varsa önce ürünleri başka kategoriye taşı.`)) return;
    start(async () => {
      const error = await deleteCategoryAction(category.id);
      setMessage(error ? { ok: false, text: error } : { ok: true, text: `"${category.name}" silindi.` });
    });
  };

  const tools = (category: Category) => (
    <span className="flex shrink-0 items-center gap-0.5">
      <a href={`/kategori/${category.slug}`} target="_blank" rel="noreferrer" aria-label={`${category.name} sitede gör`} title="Sitede gör" className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-paper hover:text-ink">
        <ExternalLink aria-hidden className="size-4" />
      </a>
      <button type="button" onClick={() => edit(category)} aria-label={`${category.name} düzenle`} title="Düzenle" className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-paper hover:text-ink">
        <Pencil aria-hidden className="size-4" />
      </button>
      <button type="button" disabled={pending} onClick={() => remove(category)} aria-label={`${category.name} sil`} title="Sil" className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-red-50 hover:text-danger">
        <Trash2 aria-hidden className="size-4" />
      </button>
    </span>
  );

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">{parents.length} ana kategori, {categories.length - parents.length} alt kategori</p>
          <button type="button" onClick={() => { setForm(EMPTY); setMessage(null); }} className="btn btn-ghost !min-h-10"><Plus aria-hidden className="size-4" /> Ana kategori ekle</button>
        </div>
        <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {parents.map((parent) => {
            const kids = childrenOf(parent.id);
            return (
              <li key={parent.id} className={`rounded-[20px] border bg-white p-4 ${form.id === parent.id ? "border-ink ring-1 ring-ink" : "border-line"}`}>
                <div className="flex items-start gap-3">
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-paper p-1.5"><FurnitureArt kind={parent.artKind} color="#c08a4e" className="size-full" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold leading-snug">{parent.name}</span>
                    <span className="price text-[13px] text-muted">{totalOf(parent)} ürün · /{parent.slug}</span>
                  </span>
                  {tools(parent)}
                </div>
                {kids.length > 0 && (
                  <ul className="mt-3 divide-y divide-line rounded-2xl bg-paper/70">
                    {kids.map((child) => (
                      <li key={child.id} className={`flex items-center gap-2 py-1 pr-1 pl-3 text-sm ${form.id === child.id ? "font-semibold" : ""}`}>
                        <FolderOpen aria-hidden className="size-4 shrink-0 text-muted" />
                        <span className="min-w-0 flex-1 truncate">{child.name}</span>
                        <span className="price shrink-0 text-[12px] text-muted">{child.count}</span>
                        {tools(child)}
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMessage(null);
                    setForm({ ...EMPTY, parentId: parent.id, artKind: parent.artKind });
                    document.getElementById("kategori-formu")?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className="mt-2 flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-accent hover:bg-accent-tint"
                >
                  <FolderPlus aria-hidden className="size-4" /> Alt kategori ekle
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <form
        id="kategori-formu"
        onSubmit={(event) => {
          event.preventDefault();
          start(async () => {
            const error = await saveCategoryAction(form);
            setMessage(error ? { ok: false, text: error } : { ok: true, text: "Kategori kaydedildi." });
            if (!error) setForm(EMPTY);
          });
        }}
        className="scroll-mt-24 space-y-3 rounded-[20px] border border-line bg-white p-5 xl:sticky xl:top-24"
      >
        <h2 className="text-lg font-semibold">
          {form.id ? "Kategoriyi düzenle" : form.parentId ? `Alt kategori: ${parents.find((p) => p.id === form.parentId)?.name ?? ""}` : "Yeni ana kategori"}
        </h2>
        <label className="block text-[13px] font-medium">
          Ad
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Örneğin: Ayakkabılık" className="field mt-1 font-normal" />
          <span className="mt-1 block text-[12px] font-normal text-muted">Yeni kategorinin adresi (örn. /kategori/ayakkabilik) addan oluşur; sonradan ad değişse de adres değişmez.</span>
        </label>
        <label className="block text-[13px] font-medium">
          Üst kategori
          <select value={form.parentId ?? ""} onChange={(e) => setForm({ ...form, parentId: e.target.value ? Number(e.target.value) : null })} className="field mt-1 font-normal">
            <option value="">Yok, bu bir ana kategori (menüde görünür)</option>
            {parents.filter((p) => p.id !== form.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="block text-[13px] font-medium">
          Çizim türü
          <select value={form.artKind} onChange={(e) => setForm({ ...form, artKind: e.target.value })} className="field mt-1 font-normal">
            {Object.entries(ART_KINDS).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <span className="mt-1 block text-[12px] font-normal text-muted">Fotoğrafı olmayan yerlerde bu çizim kullanılır.</span>
        </label>
        <label className="block text-[13px] font-medium">
          Sıra
          <input inputMode="numeric" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) || 0 })} className="field mt-1 font-normal" />
          <span className="mt-1 block text-[12px] font-normal text-muted">Küçük sayı menüde önce görünür.</span>
        </label>
        {message && <p role={message.ok ? "status" : "alert"} className={`rounded-xl p-2.5 text-sm font-medium ${message.ok ? "bg-green-50 text-stock" : "bg-red-50 text-danger"}`}>{message.text}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={pending} className="btn btn-primary min-h-11 flex-1">{pending ? "Kaydediliyor" : "Kaydet"}</button>
          {(form.id || form.parentId) && <button type="button" onClick={() => setForm(EMPTY)} className="btn btn-ghost min-h-11">Vazgeç</button>}
        </div>
      </form>
    </div>
  );
}
