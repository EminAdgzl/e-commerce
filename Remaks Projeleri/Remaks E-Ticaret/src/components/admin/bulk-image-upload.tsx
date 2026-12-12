"use client";

import { ImagePlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Result = { file: string; ok: boolean; text: string };

export function BulkImageUpload() {
  const router = useRouter();
  const [results, setResults] = useState<Result[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  async function upload(list: FileList | null) {
    if (!list || list.length === 0) return;
    const files = Array.from(list);
    setResults([]);
    setProgress({ done: 0, total: files.length });
    const collected: Result[] = [];
    // Dosyalar tek tek gönderilir: biri hata verirse diğerleri etkilenmez.
    for (const [index, file] of files.entries()) {
      const form = new FormData();
      form.set("dosya", file);
      try {
        const response = await fetch("/api/admin/gorsel-eslestir", { method: "POST", body: form });
        const data = (await response.json()) as { productName?: string; error?: string };
        collected.push({ file: file.name, ok: response.ok, text: response.ok ? `${data.productName} ürününe eklendi` : (data.error ?? "Yüklenemedi") });
      } catch {
        collected.push({ file: file.name, ok: false, text: "Bağlantı hatası" });
      }
      setProgress({ done: index + 1, total: files.length });
      setResults([...collected]);
    }
    setProgress(null);
    router.refresh();
  }

  const failed = results.filter((result) => !result.ok);
  return (
    <section className="rounded-[20px] border border-line bg-white p-5">
      <h2 className="text-lg font-medium">Toplu görsel yükle</h2>
      <p className="mt-1 max-w-[70ch] text-[15px] text-muted">
        Dosya adını stok kodu, barkod veya model kodu yap. Aynı ürüne birkaç görsel için sonuna sıra ekle: RMK-0012-BEY.jpg, RMK-0012-BEY-2.jpg
      </p>
      <label className={`btn btn-primary mt-3 cursor-pointer ${progress ? "pointer-events-none opacity-60" : ""}`}>
        <ImagePlus aria-hidden className="size-4" />
        {progress ? `Yükleniyor: ${progress.done} / ${progress.total}` : "Görselleri seç"}
        <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={Boolean(progress)} onChange={(e) => void upload(e.target.files).then(() => (e.target.value = ""))} />
      </label>
      {results.length > 0 && (
        <div role="status" className="mt-3 text-[13px]">
          <p className="font-medium">{results.length - failed.length} görsel eklendi, {failed.length} hata.</p>
          {failed.length > 0 && (
            <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto">
              {failed.map((result) => (
                <li key={result.file} className="text-danger">{result.file}: {result.text}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
