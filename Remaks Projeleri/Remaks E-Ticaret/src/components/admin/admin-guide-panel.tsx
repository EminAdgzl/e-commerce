"use client";

import { Check, Lightbulb, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { GuideSection } from "@/lib/admin-guide";
import { MiniCabinet } from "../mascot-art";

const SEEN_KEY = "remaks-panel-rehber-gorulen";

function readSeen(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function markSeen(href: string) {
  try {
    const seen = readSeen();
    if (!seen.includes(href)) localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, href]));
  } catch {
    // Tarayıcı kayıt tutmuyorsa rehber her ilk girişte yeniden açılır; zararı yok.
  }
}

/**
 * Bölümün kullanım rehberi: maskot adım adım anlatır. Personel bir bölüme bu tarayıcıda ilk kez
 * girdiğinde kendiliğinden açılır, sonra üst çubuktaki "Nasıl kullanılır?" ile açılır.
 */
export function AdminGuidePanel({ section, open, onOpenChange }: { section: GuideSection; open: boolean; onOpenChange: (open: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(0);

  // İlk ziyaret: kısa bir gecikmeyle açılır ki sayfa önce görünsün.
  useEffect(() => {
    if (readSeen().includes(section.href)) return;
    const timer = setTimeout(() => onOpenChange(true), 700);
    return () => clearTimeout(timer);
  }, [section.href, onOpenChange]);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      setStep(0);
      element.showModal();
    }
    if (!open && element.open) element.close();
  }, [open]);

  const close = () => {
    markSeen(section.href);
    onOpenChange(false);
  };

  const last = step >= section.steps.length - 1;

  return (
    <dialog
      ref={dialog}
      aria-labelledby="rehber-baslik"
      onClose={close}
      onClick={(event) => {
        if (event.target === dialog.current) close();
      }}
      className="m-auto w-[min(560px,calc(100vw-24px))] rounded-[28px] bg-transparent p-0 backdrop:bg-black/45 print:hidden"
    >
      <div className="overflow-hidden rounded-[28px] bg-white shadow-2xl">
        <div className="relative flex items-end gap-4 bg-[#1c1917] px-6 pt-6 text-white">
          <div className="w-20 shrink-0 translate-y-2">
            <MiniCabinet gaze={{ x: 2, y: 1 }} wink={false} talking eating={false} sleeping={false} />
          </div>
          <div className="min-w-0 pb-5">
            <p className="text-[13px] font-medium text-[#e0a93b]">Remi anlatıyor: nasıl kullanılır?</p>
            <h2 id="rehber-baslik" className="font-display text-2xl leading-tight font-semibold">{section.label}</h2>
            <p className="mt-1 text-[14px] leading-snug text-white/75">{section.summary}</p>
          </div>
          <button type="button" aria-label="Rehberi kapat" onClick={close} className="absolute top-3 right-3 flex size-10 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white">
            <X aria-hidden className="size-5" />
          </button>
        </div>

        <div className="p-6">
          <ol className="space-y-2">
            {section.steps.map((text, index) => {
              const done = index < step;
              const current = index === step;
              return (
                <li key={text}>
                  <button
                    type="button"
                    onClick={() => setStep(index)}
                    aria-current={current ? "step" : undefined}
                    className={`flex w-full items-start gap-3 rounded-2xl p-3 text-left text-[15px] leading-snug transition-colors ${
                      current ? "bg-accent-tint ring-1 ring-accent/30" : "hover:bg-paper"
                    }`}
                  >
                    <span
                      aria-hidden
                      className={`flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold ${
                        done ? "bg-green-600 text-white" : current ? "bg-ink text-white" : "bg-paper text-muted"
                      }`}
                    >
                      {done ? <Check className="size-4" /> : index + 1}
                    </span>
                    <span className={current || done ? "text-ink" : "text-ink/70"}>{text}</span>
                  </button>
                </li>
              );
            })}
          </ol>

          {section.tips && section.tips.length > 0 && (
            <div className="mt-4 rounded-2xl border border-line bg-paper p-4">
              <p className="flex items-center gap-1.5 text-[13px] font-semibold text-accent">
                <Lightbulb aria-hidden className="size-4" /> İpuçları
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[14px] leading-snug text-ink/80">
                {section.tips.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-5 flex items-center justify-between gap-3">
            <p className="text-[13px] text-muted">
              Adım {Math.min(step + 1, section.steps.length)} / {section.steps.length}
            </p>
            <div className="flex gap-2">
              {step > 0 && (
                <button type="button" onClick={() => setStep(step - 1)} className="btn btn-ghost min-h-11">
                  Geri
                </button>
              )}
              <button type="button" onClick={() => (last ? close() : setStep(step + 1))} className="btn btn-primary min-h-11 px-5">
                {last ? "Anladım" : "Sonraki adım"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
