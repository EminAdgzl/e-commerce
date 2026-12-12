"use client";

import { Eye, Heading2, ImagePlus, Lightbulb, List, Package, PenLine, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { deletePostAction, savePostAction } from "@/app/admin/post-actions";
import { imageUrl } from "@/lib/media-url";
import { parsePost, readingMinutes } from "@/lib/post-format";
import type { CatalogPick } from "@/lib/rooms";
import { PostBody } from "../post-body";
import { ProductPicker } from "../product-picker";

type Values = {
  id: number | null;
  title: string;
  slug: string;
  excerpt: string;
  body: string;
  coverPath: string | null;
  status: "draft" | "published";
  seoTitle: string;
  seoDescription: string;
};

async function uploadImage(file: File) {
  const form = new FormData();
  form.append("dosya", file);
  const response = await fetch("/api/admin/gorsel", { method: "POST", body: form });
  const data = (await response.json()) as { paths?: string[]; error?: string };
  if (!response.ok || !data.paths?.[0]) throw new Error(data.error ?? "Görsel yüklenemedi.");
  return data.paths[0];
}

export function PostEditor({ initial, catalog }: { initial: Values; catalog: CatalogPick[] }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [picking, setPicking] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const blocks = useMemo(() => parsePost(values.body), [values.body]);
  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setSaved(false);
    setValues((current) => ({ ...current, [key]: value }));
  };

  /** İmlecin olduğu yere yeni satır olarak ekler. */
  const insert = (snippet: string) => {
    const area = bodyRef.current;
    const at = area?.selectionStart ?? values.body.length;
    const before = values.body.slice(0, at);
    const after = values.body.slice(at);
    const text = `${before}${before && !before.endsWith("\n\n") ? (before.endsWith("\n") ? "\n" : "\n\n") : ""}${snippet}\n\n${after.replace(/^\n+/, "")}`;
    set("body", text);
    setTab("write");
    requestAnimationFrame(() => area?.focus());
  };

  const save = (status: Values["status"]) =>
    startTransition(async () => {
      setError(null);
      const result = await savePostAction({ ...values, status });
      if ("error" in result) return setError(result.error);
      setValues((current) => ({ ...current, status, slug: result.slug, id: result.id }));
      setSaved(true);
      if (!values.id) router.replace(`/admin/rehber/${result.id}`);
      else router.refresh();
    });

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-4">
        <section className="space-y-3 rounded-[20px] border border-line bg-white p-4">
          <input value={values.title} onChange={(e) => set("title", e.target.value)} maxLength={140} placeholder="Başlık: Küçük antre nasıl düzenlenir?" className="field font-display !text-2xl font-semibold" />
          <label className="block text-sm font-medium">
            Özet <span className="font-normal text-muted">(listede ve Google&apos;da görünür)</span>
            <textarea value={values.excerpt} onChange={(e) => set("excerpt", e.target.value)} maxLength={300} rows={2} className="field mt-1" />
          </label>
        </section>

        <section className="rounded-[20px] border border-line bg-white">
          <div className="flex flex-wrap items-center gap-1 border-b border-line p-2">
            <button type="button" onClick={() => setTab("write")} aria-pressed={tab === "write"} className={`btn min-h-9 !px-3 text-[13px] ${tab === "write" ? "bg-ink text-white" : "btn-ghost"}`}><PenLine aria-hidden className="size-4" /> Yaz</button>
            <button type="button" onClick={() => setTab("preview")} aria-pressed={tab === "preview"} className={`btn min-h-9 !px-3 text-[13px] ${tab === "preview" ? "bg-ink text-white" : "btn-ghost"}`}><Eye aria-hidden className="size-4" /> Önizle</button>
            <span className="mx-1 h-6 w-px bg-line" />
            <button type="button" onClick={() => insert("## Ara başlık")} className="btn btn-ghost min-h-9 !px-3 text-[13px]"><Heading2 aria-hidden className="size-4" /> Başlık</button>
            <button type="button" onClick={() => insert("- Birinci madde\n- İkinci madde")} className="btn btn-ghost min-h-9 !px-3 text-[13px]"><List aria-hidden className="size-4" /> Liste</button>
            <button type="button" onClick={() => insert("> İpucu: ")} className="btn btn-ghost min-h-9 !px-3 text-[13px]"><Lightbulb aria-hidden className="size-4" /> İpucu</button>
            <label className="btn btn-ghost min-h-9 cursor-pointer !px-3 text-[13px]">
              <ImagePlus aria-hidden className="size-4" /> Görsel
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  try {
                    insert(`[gorsel:${await uploadImage(file)} Açıklama]`);
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              />
            </label>
            <span className="price ml-auto px-2 text-[12px] text-muted">{readingMinutes(values.body)} dk okuma</span>
          </div>
          <div className="border-b border-line p-2">
            <ProductPicker
              products={catalog}
              value={picking}
              selectedId={null}
              label="Yazıya ürün kartı ekle"
              onChange={({ name, productId }) => {
                const item = productId ? catalog.find((entry) => entry.id === productId) : null;
                if (item) {
                  insert(`[urun:${item.slug}]`);
                  setPicking("");
                } else setPicking(name);
              }}
            />
            <p className="mt-1 flex items-center gap-1 text-[12px] text-muted"><Package aria-hidden className="size-3.5" /> Birden çok ürünü yan yana göstermek için: [urunler:adres-1,adres-2]</p>
          </div>
          {tab === "write" ? (
            <textarea
              ref={bodyRef}
              value={values.body}
              onChange={(e) => set("body", e.target.value)}
              rows={24}
              placeholder={"Giriş paragrafı...\n\n## Ara başlık\n\nParagraf. **Kalın yazı** ve [bağlantı](/olcuye-gore).\n\n- Madde\n- Madde\n\n> İpucu: Ölçüyü kapı pervazından al."}
              className="block w-full resize-y rounded-b-[20px] p-4 font-mono text-[14px] leading-relaxed outline-none"
            />
          ) : (
            <div className="p-5">{blocks.length ? <PostBody blocks={blocks} products={null} /> : <p className="text-muted">Önizlenecek bir şey yok.</p>}</div>
          )}
        </section>
      </div>

      <aside className="space-y-4">
        <section className="rounded-[20px] border border-line bg-white p-4">
          <h2 className="font-semibold">Kapak görseli</h2>
          {values.coverPath ? (
            <div className="relative mt-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl(values.coverPath, true)} alt="" className="aspect-[16/9] w-full rounded-xl bg-paper object-cover" />
              <button type="button" aria-label="Kapağı kaldır" onClick={() => set("coverPath", null)} className="absolute top-2 right-2 flex size-9 items-center justify-center rounded-full bg-white text-danger shadow"><Trash2 aria-hidden className="size-4" /></button>
            </div>
          ) : (
            <label className="mt-2 flex aspect-[16/9] cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-line text-sm text-muted hover:border-ink">
              <ImagePlus aria-hidden className="size-6" /> Görsel seç
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  try {
                    set("coverPath", await uploadImage(file));
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              />
            </label>
          )}
          <p className="mt-1 text-[12px] text-muted">Gerçek ürün ya da oda fotoğrafı kullan.</p>
        </section>
        <section className="space-y-3 rounded-[20px] border border-line bg-white p-4">
          <label className="block text-sm font-medium">
            Adres
            <span className="mt-1 flex items-center gap-1 text-[14px]"><span className="text-muted">/rehber/</span><input value={values.slug} onChange={(e) => set("slug", e.target.value)} maxLength={120} placeholder="basliktan-uretilir" className="field" /></span>
          </label>
          <label className="block text-sm font-medium">
            SEO başlığı <span className="price font-normal text-muted">{values.seoTitle.length}/70</span>
            <input value={values.seoTitle} onChange={(e) => set("seoTitle", e.target.value)} maxLength={70} placeholder={values.title} className="field mt-1" />
          </label>
          <label className="block text-sm font-medium">
            SEO açıklaması <span className="price font-normal text-muted">{values.seoDescription.length}/170</span>
            <textarea value={values.seoDescription} onChange={(e) => set("seoDescription", e.target.value)} maxLength={170} rows={3} placeholder={values.excerpt} className="field mt-1" />
          </label>
        </section>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-danger">{error}</p>}
        <p className="text-[13px] text-muted">Durum: <strong className="text-ink">{values.status === "published" ? "Yayında" : "Taslak"}</strong>{saved ? " · kaydedildi" : ""}</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={pending} onClick={() => save("draft")} className="btn btn-ghost min-h-12">{values.status === "published" ? "Yayından kaldır" : "Taslak kaydet"}</button>
          <button type="button" disabled={pending} onClick={() => save("published")} className="btn btn-primary min-h-12">{values.status === "published" ? "Güncelle" : "Yayınla"}</button>
        </div>
        {values.id && (
          <div className="flex justify-between gap-2">
            {values.status === "published" && <a href={`/rehber/${values.slug}`} target="_blank" rel="noreferrer" className="text-sm font-medium underline">Sitede gör</a>}
            <button
              type="button"
              onClick={() => {
                if (!confirm("Yazı kalıcı olarak silinsin mi?")) return;
                startTransition(async () => {
                  await deletePostAction(values.id!);
                  router.replace("/admin/rehber");
                });
              }}
              className="ml-auto text-sm font-medium text-danger underline"
            >
              Yazıyı sil
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
