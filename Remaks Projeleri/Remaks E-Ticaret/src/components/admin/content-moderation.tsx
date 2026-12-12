"use client";

import { Star } from "lucide-react";
import { useState, useTransition } from "react";
import { answerQuestionAction, moderateReviewAction, rejectQuestionAction } from "@/app/admin/content-actions";
import { imageUrl } from "@/lib/media-url";

const small = "btn !min-h-9 !py-1 !text-[13px]";

export function QuestionRow({ id, status, initialAnswer }: { id: number; status: string; initialAnswer: string | null }) {
  const [answer, setAnswer] = useState(initialAnswer ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <label className="block text-[13px] font-medium">
        Cevap, sitede herkes görür
        <textarea rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} className="field mt-1 !min-h-0 font-normal" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={() => start(async () => setError(await answerQuestionAction(id, answer)))} className={`${small} btn-primary`}>
          {status === "answered" ? "Cevabı güncelle" : "Cevapla ve yayınla"}
        </button>
        {status !== "rejected" && (
          <button type="button" disabled={pending} onClick={() => start(async () => setError(await rejectQuestionAction(id)))} className={`${small} btn-ghost`}>
            Yayınlama
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-[13px] font-medium text-danger">{error}</p>}
    </div>
  );
}

export function ReviewRow({ id, status, rating, comment, images, initialReply }: { id: number; status: string; rating: number; comment: string; images: string[]; initialReply: string | null }) {
  const [reply, setReply] = useState(initialReply ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const act = (next: "approved" | "rejected") => start(async () => setError(await moderateReviewAction(id, next, reply)));
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-0.5" aria-label={`5 üzerinden ${rating}`}>
        {[1, 2, 3, 4, 5].map((value) => (
          <Star key={value} aria-hidden className={`size-4 ${value <= rating ? "fill-accent text-accent" : "text-line"}`} />
        ))}
      </p>
      <p className="whitespace-pre-line text-[15px]">{comment}</p>
      {images.length > 0 && (
        <div className="flex gap-2">
          {images.map((path) => (
            <a key={path} href={imageUrl(path)} target="_blank" rel="noreferrer" className="size-16 overflow-hidden rounded-lg bg-paper">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl(path, true)} alt="Müşteri görseli" loading="lazy" className="size-full object-cover" />
            </a>
          ))}
        </div>
      )}
      <label className="block text-[13px] font-medium">
        Yanıtın (isteğe bağlı), sitede görünür
        <textarea rows={2} value={reply} onChange={(e) => setReply(e.target.value)} className="field mt-1 !min-h-0 font-normal" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={() => act("approved")} className={`${small} btn-primary`}>
          {status === "approved" ? "Yanıtı kaydet" : "Onayla ve yayınla"}
        </button>
        {status !== "rejected" && (
          <button type="button" disabled={pending} onClick={() => act("rejected")} className={`${small} btn-ghost`}>
            {status === "approved" ? "Yayından kaldır" : "Reddet"}
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-[13px] font-medium text-danger">{error}</p>}
    </div>
  );
}
