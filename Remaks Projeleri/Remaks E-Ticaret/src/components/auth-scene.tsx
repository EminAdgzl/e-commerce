"use client";

import { RemiAuth } from "./mascot-art";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

type Mood = "idle" | "email" | "password" | "peek" | "error";

const LINES: Record<Mood, string> = {
  idle: "Hoş geldin.",
  email: "E-postanı kontrol ediyorum.",
  password: "Bakmıyorum, söz.",
  peek: "Birazcık baktım.",
  error: "Olmadı, bir daha dene.",
};

const SECRET_FIELDS = "input[name=password],input[name=current],input[name=next]";

const ShakeContext = createContext<() => void>(() => {});

/** Form hata verince karakter başını sallasın. Sahnenin dışında hiçbir şey yapmaz. */
export function useMascotShake() {
  return useContext(ShakeContext);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

/** Giriş ekranı: solda karakter, sağda form. Odak form içinden okunur, formlar karakteri bilmez. */
export function AuthScene({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  const [focusMood, setFocusMood] = useState<Exclude<Mood, "error">>("idle");
  const [shaking, setShaking] = useState(false);
  const [gaze, setGaze] = useState({ x: 0, y: 0 });
  const sceneRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const shakeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const shake = useCallback(() => {
    setShaking(true);
    clearTimeout(shakeTimer.current);
    shakeTimer.current = setTimeout(() => setShaking(false), 1600);
  }, []);

  useEffect(() => () => clearTimeout(shakeTimer.current), []);

  const read = useCallback(() => {
    const active = document.activeElement;
    if (!formRef.current || !active || !formRef.current.contains(active)) {
      setFocusMood("idle");
      return;
    }
    // "Şifreyi göster" düğmesindeyken de şifre alanındayız demektir.
    const input = (active.closest("[data-password-field]")?.querySelector("input") ?? active) as HTMLInputElement;
    if (input.matches(SECRET_FIELDS)) {
      setFocusMood(input.type === "password" ? "password" : "peek");
      setGaze({ x: 6, y: 3 });
    } else if (input.tagName === "INPUT" && !["checkbox", "hidden"].includes(input.type)) {
      setFocusMood("email");
      // Yazı uzadıkça gözler soldan sağa kayar.
      setGaze({ x: clamp(-9 + input.value.length * 0.9, -9, 13), y: 11 });
    } else {
      setFocusMood("idle");
    }
  }, []);

  // Boştayken gözler imleci izler.
  useEffect(() => {
    if (focusMood !== "idle") return;
    const onMove = (event: MouseEvent) => {
      const box = sceneRef.current?.getBoundingClientRect();
      if (!box) return;
      const dx = event.clientX - (box.left + box.width / 2);
      const dy = event.clientY - (box.top + box.height / 3);
      const distance = Math.hypot(dx, dy) || 1;
      const reach = Math.min(distance / 18, 13);
      setGaze({ x: (dx / distance) * reach, y: (dy / distance) * reach });
    };
    window.addEventListener("mousemove", onMove, { passive: true });
    return () => window.removeEventListener("mousemove", onMove);
  }, [focusMood]);

  const mood: Mood = shaking ? "error" : focusMood;

  return (
    <div className="mx-auto mt-4 grid max-w-[1100px] gap-4 px-4 md:mt-8 md:grid-cols-2 md:gap-8">
      <div ref={sceneRef} className="flex flex-row items-center justify-center gap-3 rounded-[28px] bg-brand p-4 text-white md:flex-col md:gap-8 md:p-10">
        <div className="w-[110px] shrink-0 md:w-full">
          <RemiAuth mood={mood} gaze={gaze} />
        </div>
        <p aria-hidden className="mascot-bubble rounded-2xl bg-white px-4 py-2.5 font-display text-base font-medium text-ink md:text-xl" key={mood}>
          {LINES[mood]}
        </p>
      </div>

      <div
        ref={formRef}
        className="self-center py-2"
        onFocusCapture={() => setTimeout(read)}
        onBlurCapture={() => setTimeout(read)}
        onInputCapture={read}
        onClickCapture={() => setTimeout(read)}
      >
        <h1 className="text-3xl font-medium md:text-4xl">{title}</h1>
        {intro && <p className="mt-2 text-muted">{intro}</p>}
        <div className="mt-5">
          <ShakeContext.Provider value={shake}>{children}</ShakeContext.Provider>
        </div>
      </div>
    </div>
  );
}
