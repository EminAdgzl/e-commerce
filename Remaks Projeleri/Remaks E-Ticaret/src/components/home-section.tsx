"use client";

import { useEffect, useRef } from "react";

type Event = { s: string; k: "v" | "c" };
let queue: Event[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  if (!queue.length) return;
  const body = JSON.stringify({ events: queue });
  queue = [];
  if (!navigator.sendBeacon?.("/api/vitrin-olcum", new Blob([body], { type: "application/json" }))) {
    void fetch("/api/vitrin-olcum", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => undefined);
  }
}

function push(event: Event) {
  queue.push(event);
  if (timer) clearTimeout(timer);
  timer = setTimeout(flush, 1500);
}

if (typeof window !== "undefined") window.addEventListener("pagehide", flush);

/**
 * Ana sayfa bölümünü sarar: bölüm ekranda yarısı görününce bir "görülme", içindeki bir bağlantıya ya da
 * düğmeye tıklanınca bir "tıklama" sayılır (her sayfa açılışında en fazla birer kez).
 */
export function HomeSection({ id, children }: { id: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useRef(false);
  const clicked = useRef(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        // Kısa bölümde üçte biri, ekrandan uzun bölümde ekranın yarısı dolunca görüldü sayılır.
        const visible = entry.intersectionRatio >= 0.35 || entry.intersectionRect.height >= window.innerHeight * 0.5;
        if (entry.isIntersecting && visible && !seen.current) {
          seen.current = true;
          push({ s: id, k: "v" });
          observer.disconnect();
        }
      },
      { threshold: [0, 0.1, 0.2, 0.35, 0.5, 0.75, 1] },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [id]);

  return (
    <div
      ref={ref}
      data-bolum={id}
      onClickCapture={(event) => {
        if (clicked.current || !(event.target as Element).closest("a, button")) return;
        clicked.current = true;
        push({ s: id, k: "c" });
      }}
    >
      {children}
    </div>
  );
}
