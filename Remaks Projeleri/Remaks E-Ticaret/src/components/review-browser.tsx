"use client";

import { Camera, ChevronLeft, ChevronRight, Search, Star, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { imageUrl } from "@/lib/media-url";
import type { PublicReview, ReviewPage, ReviewSort, ReviewSummary } from "@/lib/reviews";

const SORT_LABEL: Record<ReviewSort, string> = {
  yeni: "En yeni",
  eski: "En eski",
  yuksek: "En yüksek puan",
  dusuk: "En düşük puan",
  fotografli: "Önce fotoğraflılar",
};

const dateOf = (iso: string) => new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" });
const fmt = (n: number) => n.toLocaleString("tr-TR");

function Stars({ value, size = "size-4" }: { value: number; size?: string }) {
  return (
    <span className="flex gap-0.5" role="img" aria-label={`5 üzerinden ${value} puan`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} aria-hidden className={`${size} ${n <= Math.round(value) ? "fill-accent text-accent" : "fill-line text-line"}`} />
      ))}
    </span>
  );
}

/** 1 2 3 … 12 13 14 … 64 biçiminde sayfa numaraları. */
function pageList(page: number, pages: number) {
  const set = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  const sorted = [...set].sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push("…");
    out.push(n);
  });
  return out;
}

function ReviewCard({ review }: { review: PublicReview }) {
  const [open, setOpen] = useState(false);
  const long = review.comment.length > 320;
  return (
    <li className="flex flex-col rounded-2xl border border-line bg-white p-4 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Stars value={review.rating} />
          <p className="mt-1 truncate font-medium">{review.authorName}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xs text-muted">{dateOf(review.createdAt)}</p>
          {review.source === "trendyol" && <span className="mt-1 inline-block rounded-full bg-[#f27a1a]/10 px-2 py-0.5 text-[11px] font-semibold text-[#b45309]">Trendyol&apos;da yazıldı</span>}
        </div>
      </div>
      <p className={`mt-2 whitespace-pre-line leading-relaxed ${long && !open ? "line-clamp-5" : ""}`}>{review.comment}</p>
      {long && (
        <button type="button" onClick={() => setOpen(!open)} className="mt-1 self-start text-[13px] font-semibold text-accent hover:underline">
          {open ? "Daha az göster" : "Devamını oku"}
        </button>
      )}
      {review.images.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {review.images.map((path) => (
            <a key={path} href={imageUrl(path)} target="_blank" rel="noreferrer" className="h-20 w-14 overflow-hidden rounded-lg bg-paper ring-1 ring-line hover:ring-accent">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl(path, true)} alt={`${review.authorName} görseli`} loading="lazy" className="size-full object-cover" />
            </a>
          ))}
        </div>
      )}
      {review.reply && <p className="mt-3 rounded-xl bg-paper p-2.5"><span className="font-medium">Remaks:</span> {review.reply}</p>}
    </li>
  );
}

/**
 * Değerlendirmeler: solda puan özeti (çubuğa tıklayınca o puan süzülür), sağda arama, sıralama ve
 * 25'li sayfalar. İlk sayfa sunucudan gelir; sonrakiler istekle yüklenir, sayfa değişince liste başına kayar.
 */
export function ReviewBrowser({ productId, average, ratingCount, summary, initial, topics = [] }: { productId: number; average: number; ratingCount: number; summary: ReviewSummary; initial: ReviewPage; topics?: { label: string; word: string; count: number }[] }) {
  const [data, setData] = useState(initial);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<ReviewSort>("yeni");
  const [rating, setRating] = useState<number | null>(null);
  const [photos, setPhotos] = useState(false);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  // Arama yazarken her harfte istek atılmaz.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [text]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({ urun: String(productId), sayfa: String(page), sirala: sort });
    if (rating) params.set("puan", String(rating));
    if (photos) params.set("foto", "1");
    if (q) params.set("q", q);
    setLoading(true);
    fetch(`/api/yorumlar?${params}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json() as Promise<ReviewPage>;
      })
      .then((next) => {
        setData(next);
        setFailed(false);
        setLoading(false);
      })
      .catch((error: Error) => {
        if (error.name === "AbortError") return;
        setFailed(true);
        setLoading(false);
      });
    return () => controller.abort();
  }, [productId, page, sort, rating, photos, q]);

  const go = (next: number) => {
    setPage(next);
    const box = top.current;
    if (box && box.getBoundingClientRect().top < 0) box.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const filter = (apply: () => void) => {
    apply();
    setPage(1);
  };

  const totalRated = Object.values(summary.distribution).reduce((a, b) => a + b, 0);
  const from = data.total === 0 ? 0 : (data.page - 1) * 25 + 1;
  const to = Math.min(data.page * 25, data.total);
  const filtered = rating !== null || photos || q !== "";

  return (
    <div ref={top} className="grid scroll-mt-28 gap-6 lg:grid-cols-[280px_minmax(0,1fr)] xl:gap-10">
      {/* Özet */}
      <aside className="space-y-4 lg:sticky lg:top-28 lg:self-start">
        <div className="flex items-center gap-4">
          <p className="price font-display text-5xl leading-none font-semibold">{average.toFixed(1).replace(".", ",")}</p>
          <div>
            <Stars value={average} size="size-5" />
            <p className="price mt-1 text-[13px] text-muted">{fmt(ratingCount)} değerlendirme · {fmt(summary.written)} yorum</p>
          </div>
        </div>
        <ul className="space-y-1">
          {([5, 4, 3, 2, 1] as const).map((star) => {
            const n = summary.distribution[star];
            const percent = totalRated ? Math.round((n / totalRated) * 100) : 0;
            const active = rating === star;
            return (
              <li key={star}>
                <button
                  type="button"
                  aria-pressed={active}
                  disabled={n === 0}
                  onClick={() => filter(() => setRating(active ? null : star))}
                  className={`price grid w-full grid-cols-[34px_minmax(0,1fr)_44px] items-center gap-2 rounded-lg px-1.5 py-1.5 text-[13px] transition-colors disabled:opacity-40 ${active ? "bg-accent-tint font-semibold" : "hover:bg-paper"}`}
                >
                  <span className="flex items-center gap-0.5">{star}<Star aria-hidden className="size-3.5 fill-accent text-accent" /></span>
                  <span className="h-2 overflow-hidden rounded-full bg-line">
                    <span className="block h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
                  </span>
                  <span className="text-right text-muted">{fmt(n)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {summary.photos > 0 && (
          <button
            type="button"
            aria-pressed={photos}
            onClick={() => filter(() => setPhotos(!photos))}
            className={`flex min-h-11 w-full items-center gap-2 rounded-xl border px-3 text-sm font-medium ${photos ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-ink"}`}
          >
            <Camera aria-hidden className="size-4" /> Fotoğraflı yorumlar <span className="price ml-auto opacity-70">{fmt(summary.photos)}</span>
          </button>
        )}
        {summary.trendyol > 0 && (
          <p className="text-xs leading-relaxed text-muted">Bazı değerlendirmeler bu ürünü Trendyol&apos;da Remaks mağazasından alanlar tarafından yazıldı; düşük puanlılar dahil hepsi gösterilir.</p>
        )}
      </aside>

      {/* Liste */}
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-0 flex-1 basis-60">
            <span className="sr-only">Yorumlarda ara</span>
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Yorumlarda ara: montaj, kalite, kargo…" className="field !min-h-11 pl-9" />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted">Sırala</span>
            <select value={sort} onChange={(e) => filter(() => setSort(e.target.value as ReviewSort))} className="field !min-h-11 !w-auto pr-8">
              {(Object.keys(SORT_LABEL) as ReviewSort[]).map((key) => <option key={key} value={key}>{SORT_LABEL[key]}</option>)}
            </select>
          </label>
        </div>

        {topics.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Yorumlarda en çok geçenler">
            {topics.map((topic) => {
              const active = q === topic.word;
              return (
                <li key={topic.word}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => setText(active ? "" : topic.word)}
                    className={`price flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors ${active ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-ink"}`}
                  >
                    {topic.label} <span className={active ? "opacity-80" : "text-muted"}>({fmt(topic.count)})</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="mt-3 flex min-h-8 flex-wrap items-center gap-2 text-[13px]">
          <p className="price text-muted" aria-live="polite">
            {data.total === 0 ? "Sonuç yok" : `${fmt(data.total)} yorumdan ${fmt(from)}–${fmt(to)} gösteriliyor`}
          </p>
          {rating !== null && (
            <button type="button" onClick={() => filter(() => setRating(null))} className="flex items-center gap-1 rounded-full bg-accent-tint px-2.5 py-1 font-medium">
              {rating} yıldız <X aria-hidden className="size-3.5" />
            </button>
          )}
          {photos && (
            <button type="button" onClick={() => filter(() => setPhotos(false))} className="flex items-center gap-1 rounded-full bg-accent-tint px-2.5 py-1 font-medium">
              Fotoğraflı <X aria-hidden className="size-3.5" />
            </button>
          )}
          {q && (
            <button type="button" onClick={() => setText("")} className="flex items-center gap-1 rounded-full bg-accent-tint px-2.5 py-1 font-medium">
              &quot;{q}&quot; <X aria-hidden className="size-3.5" />
            </button>
          )}
        </div>

        {failed && <p role="alert" className="mt-2 rounded-xl bg-red-50 p-3 text-sm text-danger">Yorumlar yüklenemedi. Tekrar dene.</p>}

        {data.items.length === 0 ? (
          <div className="mt-3 rounded-2xl bg-paper p-6 text-center text-sm text-muted">
            {filtered ? "Bu seçime uyan yorum yok. Süzgeçleri kaldırıp tekrar bak." : "Henüz yazılı değerlendirme yok."}
          </div>
        ) : (
          <ul className={`mt-2 grid gap-3 transition-opacity md:grid-cols-2 2xl:grid-cols-3 ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
            {data.items.map((review) => <ReviewCard key={review.id} review={review} />)}
          </ul>
        )}

        {data.pages > 1 && (
          <nav aria-label="Yorum sayfaları" className="mt-5 flex flex-wrap items-center justify-center gap-1">
            <button type="button" disabled={data.page <= 1 || loading} onClick={() => go(data.page - 1)} aria-label="Önceki sayfa" className="flex size-11 items-center justify-center rounded-full border border-line bg-white hover:border-ink disabled:opacity-40">
              <ChevronLeft aria-hidden className="size-4" />
            </button>
            {pageList(data.page, data.pages).map((item, index) =>
              item === "…" ? (
                <span key={`e${index}`} className="px-1 text-muted">…</span>
              ) : (
                <button
                  key={item}
                  type="button"
                  aria-current={item === data.page ? "page" : undefined}
                  onClick={() => go(item)}
                  className={`price min-w-11 rounded-full px-3 py-2.5 text-sm font-semibold ${item === data.page ? "bg-ink text-white" : "hover:bg-paper"}`}
                >
                  {fmt(item)}
                </button>
              ),
            )}
            <button type="button" disabled={data.page >= data.pages || loading} onClick={() => go(data.page + 1)} aria-label="Sonraki sayfa" className="flex size-11 items-center justify-center rounded-full border border-line bg-white hover:border-ink disabled:opacity-40">
              <ChevronRight aria-hidden className="size-4" />
            </button>
          </nav>
        )}
      </div>
    </div>
  );
}
