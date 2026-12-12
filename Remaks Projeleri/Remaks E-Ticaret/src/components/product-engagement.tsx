"use client";

import { ImagePlus, Star } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { askQuestionAction } from "@/app/(store)/engagement-actions";

export function QuestionForm({ productId, slug, loggedIn }: { productId: number; slug: string; loggedIn: boolean }) {
  const [question, setQuestion] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();

  if (!loggedIn) {
    return (
      <p className="mt-3 text-[15px]">
        Soru sormak için <Link href={`/giris?sonra=/urun/${slug}`} className="font-medium underline">giriş yap</Link>.
      </p>
    );
  }
  if (done) return <p role="status" className="mt-3 rounded-xl bg-green-50 p-3 text-[15px] font-medium text-stock">Sorunu aldık. Cevabı bu sayfadaki soru-cevap bölümünde ve Hesabım &gt; Sorularım sayfasında görürsün.</p>;

  return (
    <form
      className="mt-3"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        start(async () => {
          const result = await askQuestionAction(productId, question);
          if (result.error) setError(result.error);
          else setDone(true);
        });
      }}
    >
      <label className="block text-sm font-medium">
        Sorun
        <textarea required rows={3} maxLength={1000} value={question} onChange={(e) => setQuestion(e.target.value)} className="field mt-1 font-normal" />
      </label>
      {error && <p role="alert" className="mt-2 text-sm font-medium text-danger">{error}</p>}
      <button type="submit" disabled={pending} className="btn btn-primary mt-2">{pending ? "Gönderiliyor" : "Soruyu gönder"}</button>
    </form>
  );
}

export function ReviewForm({ productId, reward }: { productId: number; reward?: { base: number; photo: number } | null }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (rating === 0) {
      setError("Puan seç.");
      return;
    }
    setPending(true);
    setError(null);
    const form = new FormData();
    form.set("productId", String(productId));
    form.set("rating", String(rating));
    form.set("comment", comment);
    files.forEach((file) => form.append("dosya", file));
    try {
      const response = await fetch("/api/yorum", { method: "POST", body: form });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error ?? "Yorum gönderilemedi. Tekrar dene.");
        return;
      }
      // Sayfa yenilenmez: yenilenirse form kalkar ve teşekkür mesajı kaybolur.
      setDone(true);
    } catch {
      setError("Yorum gönderilemedi. Bağlantını kontrol edip tekrar dene.");
    } finally {
      setPending(false);
    }
  }

  if (done)
    return (
      <p role="status" className="mt-3 rounded-xl bg-green-50 p-3 text-[15px] font-medium text-stock">
        Yorumunu aldık. Onaydan sonra burada görünecek{reward && reward.base > 0 ? ` ve cüzdanına ${reward.base + (files.length ? reward.photo : 0)} RemiPara yüklenecek` : ""}.
      </p>
    );

  return (
    <form onSubmit={submit} className="stage mt-3 p-4">
      <h3 className="font-medium">Bu ürünü değerlendir</h3>
      {reward && reward.base > 0 && (
        <p className="mt-1 inline-flex flex-wrap items-center gap-1 rounded-full bg-green-50 px-2.5 py-1 text-[13px] font-semibold text-stock">
          Onaylanınca {reward.base} RemiPara{reward.photo > 0 ? `, fotoğraf eklersen ${reward.base + reward.photo} RemiPara` : ""} kazanırsın
        </p>
      )}
      <div className="mt-2 flex gap-1" role="radiogroup" aria-label="Puan">
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={rating === value}
            aria-label={`${value} puan`}
            onClick={() => setRating(value)}
            className="flex size-11 items-center justify-center rounded-full hover:bg-white"
          >
            <Star aria-hidden className={`size-6 ${value <= rating ? "fill-accent text-accent" : "text-muted"}`} />
          </button>
        ))}
      </div>
      <label className="mt-2 block text-sm font-medium">
        Yorumun
        <textarea required rows={3} minLength={5} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} className="field mt-1 font-normal" />
      </label>
      <label className="btn btn-ghost mt-2 cursor-pointer">
        <ImagePlus aria-hidden className="size-4" />
        {files.length ? `${files.length} görsel seçildi` : "Görsel ekle (en fazla 3)"}
        <input
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 3))}
        />
      </label>
      {error && <p role="alert" className="mt-2 text-sm font-medium text-danger">{error}</p>}
      <button type="submit" disabled={pending} className="btn btn-primary mt-3 block">{pending ? "Gönderiliyor" : "Yorumu gönder"}</button>
    </form>
  );
}
