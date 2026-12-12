"use client";

import { ArrowLeft, ArrowRight, Expand, GripVertical, ImagePlus, Scissors, Star, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import { imageUrl } from "@/lib/media-url";
import { ImageLightbox } from "../image-lightbox";
import { CutoutDrawer } from "../cutout-drawer";

export type ImageRow = { path: string; colorName: string; cutout?: [number, number][] | null };

const MAX_IMAGES = 40;

/**
 * Ürün görselleri: büyük kartlar halinde, sürükleyip bırakarak (veya oklarla) sıralanır. İlk görsel kapaktır.
 * Her görsel bir renge bağlanabilir; müşteri o rengi seçince o görsel öne gelir. Dosya kartların üstüne de bırakılabilir.
 */
export function ImageManager({
  images,
  colors,
  onChange,
}: {
  images: ImageRow[];
  colors: string[];
  onChange: (images: ImageRow[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragFile, setDragFile] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [cutting, setCutting] = useState<number | null>(null);

  async function upload(list: FileList | null) {
    if (!list || list.length === 0) return;
    if (images.length + list.length > MAX_IMAGES) {
      setError(`Bir üründe en fazla ${MAX_IMAGES} görsel olabilir.`);
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      Array.from(list).forEach((file) => form.append("dosya", file));
      const response = await fetch("/api/admin/gorsel", { method: "POST", body: form });
      const data = (await response.json()) as { paths?: string[]; error?: string };
      if (!response.ok || !data.paths) {
        setError(data.error ?? "Görsel yüklenemedi. Tekrar dene.");
        return;
      }
      onChange([...images, ...data.paths.map((path) => ({ path, colorName: "" }))]);
    } catch {
      setError("Görsel yüklenemedi. Bağlantını kontrol edip tekrar dene.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function moveTo(from: number, to: number) {
    if (from === to || to < 0 || to >= images.length) return;
    const next = [...images];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  }

  const isFileDrag = (event: React.DragEvent) => event.dataTransfer.types.includes("Files");

  return (
    <div
      onDragOver={(event) => {
        if (!isFileDrag(event)) return;
        event.preventDefault();
        setDragFile(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDragFile(false);
      }}
      onDrop={(event) => {
        if (!isFileDrag(event)) return;
        event.preventDefault();
        setDragFile(false);
        void upload(event.dataTransfer.files);
      }}
      className={`rounded-2xl transition-colors ${dragFile ? "bg-accent-tint ring-2 ring-accent" : ""}`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted">
        <p>
          {images.length} / {MAX_IMAGES} görsel. İlk görsel kapaktır; sırayı kartı sürükleyerek değiştir. 1200x1800 dikey önerilir.
        </p>
      </div>

      <ul className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">
        {images.map((image, index) => (
          <li
            key={image.path}
            draggable
            onDragStart={(event) => {
              setDragIndex(index);
              event.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(event) => {
              if (dragIndex === null) return;
              event.preventDefault();
              setOverIndex(index);
            }}
            onDrop={(event) => {
              if (dragIndex === null) return;
              event.preventDefault();
              event.stopPropagation();
              moveTo(dragIndex, index);
              setDragIndex(null);
              setOverIndex(null);
            }}
            onDragEnd={() => {
              setDragIndex(null);
              setOverIndex(null);
            }}
            className={`group flex flex-col overflow-hidden rounded-2xl border-2 bg-white transition ${index === 0 ? "border-accent" : "border-line"} ${dragIndex === index ? "opacity-40" : ""} ${overIndex === index && dragIndex !== index ? "scale-[1.02] border-ink" : ""}`}
          >
            <div className="relative aspect-[2/3] cursor-grab bg-paper active:cursor-grabbing">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl(image.path, true)} alt={`Görsel ${index + 1}`} draggable={false} className="size-full object-contain" />
              <span className="absolute top-2 left-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">
                {index === 0 ? <><Star aria-hidden className="size-3 fill-[#e0a93b] text-[#e0a93b]" /> Kapak</> : index + 1}
              </span>
              {image.cutout && <span className="absolute top-9 left-2 rounded-full bg-stock px-2 py-0.5 text-[11px] font-semibold text-white">Dekupe hazır</span>}
              <span aria-hidden className="absolute top-2 right-2 rounded-full bg-white/90 p-1 text-muted opacity-0 transition-opacity group-hover:opacity-100"><GripVertical className="size-4" /></span>
              <div className="absolute inset-x-2 bottom-2 flex items-center gap-1 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                <button type="button" aria-label="Büyüt" onClick={() => setPreview(index)} className="flex size-9 items-center justify-center rounded-full bg-white shadow hover:bg-paper"><Expand aria-hidden className="size-4" /></button>
                <button type="button" aria-label="Öne al" disabled={index === 0} onClick={() => moveTo(index, index - 1)} className="flex size-9 items-center justify-center rounded-full bg-white shadow hover:bg-paper disabled:opacity-40"><ArrowLeft aria-hidden className="size-4" /></button>
                <button type="button" aria-label="Geriye al" disabled={index === images.length - 1} onClick={() => moveTo(index, index + 1)} className="flex size-9 items-center justify-center rounded-full bg-white shadow hover:bg-paper disabled:opacity-40"><ArrowRight aria-hidden className="size-4" /></button>
                {index !== 0 && (
                  <button type="button" aria-label="Kapak yap" title="Kapak yap" onClick={() => moveTo(index, 0)} className="flex size-9 items-center justify-center rounded-full bg-white shadow hover:bg-paper"><Star aria-hidden className="size-4" /></button>
                )}
                <button type="button" aria-label="Evine yerleştir için ürünü çevrele" title="Evine yerleştir için ürünü çevrele" onClick={() => setCutting(index)} className={`flex size-9 items-center justify-center rounded-full shadow ${image.cutout ? "bg-stock text-white" : "bg-white hover:bg-paper"}`}><Scissors aria-hidden className="size-4" /></button>
                <button type="button" aria-label="Görseli sil" onClick={() => onChange(images.filter((_, i) => i !== index))} className="ml-auto flex size-9 items-center justify-center rounded-full bg-white text-danger shadow hover:bg-red-50"><Trash2 aria-hidden className="size-4" /></button>
              </div>
            </div>
            <label className="p-2 text-[13px]">
              <span className="sr-only">Görsel {index + 1} rengi</span>
              <select
                value={image.colorName}
                onChange={(event) => onChange(images.map((row, i) => (i === index ? { ...row, colorName: event.target.value } : row)))}
                className="field !min-h-9 !py-1 text-[13px]"
              >
                <option value="">Tüm renklerde</option>
                {colors.map((color) => <option key={color} value={color}>{color} renginde</option>)}
              </select>
            </label>
          </li>
        ))}

        {images.length < MAX_IMAGES && (
          <li>
            <label className={`flex aspect-[2/3] h-full min-h-[180px] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-4 text-center transition-colors ${dragFile ? "border-accent bg-white" : "border-line hover:border-ink hover:bg-paper"}`}>
              <ImagePlus aria-hidden className="size-8 text-muted" />
              <span className="text-sm font-semibold">{uploading ? "Yükleniyor..." : "Görsel ekle"}</span>
              <span className="text-[12px] text-muted">Seç veya buraya sürükle. JPG, PNG, WebP; en fazla 10 MB</span>
              <input ref={inputRef} type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={(event) => void upload(event.target.files)} className="sr-only" />
            </label>
          </li>
        )}
      </ul>
      {error && <p role="alert" className="mt-2 text-sm font-medium text-danger">{error}</p>}

      {cutting !== null && images[cutting] && (
        <div role="dialog" aria-modal="true" aria-label="Ürünü çevrele" className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-3">
          <div className="flex h-[min(92dvh,900px)] w-full max-w-4xl flex-col rounded-[24px] bg-white p-4">
            <div className="mb-2 flex items-center gap-2">
              <h2 className="flex-1 font-display text-xl font-semibold">Evine yerleştir için ürünü çevrele</h2>
              {images[cutting].cutout && (
                <button type="button" onClick={() => { onChange(images.map((row, i) => (i === cutting ? { ...row, cutout: null } : row))); setCutting(null); }} className="btn btn-ghost min-h-10 text-danger">Dekupeyi kaldır</button>
              )}
              <button type="button" aria-label="Kapat" onClick={() => setCutting(null)} className="flex size-10 items-center justify-center rounded-full hover:bg-paper"><X aria-hidden className="size-5" /></button>
            </div>
            <div className="min-h-0 flex-1">
              <CutoutDrawer
                src={imageUrl(images[cutting].path)}
                initial={images[cutting].cutout}
                onCancel={() => setCutting(null)}
                doneLabel="Dekupeyi kullan"
                onDone={(points) => {
                  onChange(images.map((row, i) => (i === cutting ? { ...row, cutout: points } : row)));
                  setCutting(null);
                }}
              />
            </div>
            <p className="mt-2 text-[13px] text-muted">Ürünü kaydedince müşteri bu fotoğrafı odasına hazır kesilmiş olarak yerleştirir. Ürünün karşıdan, tam göründüğü fotoğrafları seç.</p>
          </div>
        </div>
      )}

      {preview !== null && images[preview] && (
        <ImageLightbox paths={images.map((image) => image.path)} index={preview} alt="Ürün görseli" onIndex={setPreview} onClose={() => setPreview(null)} />
      )}
    </div>
  );
}
