"use client";

import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { imageUrl } from "@/lib/media-url";

const ZOOM = 2.5;

/**
 * Ürün görselleri tam ekran: ok, klavye ve sürükleyerek geçilir. Tıklayınca tıklanan noktaya yakınlaşır,
 * yakındayken sürükleyince görsel içinde gezinilir. Esc veya dışarı dokununca kapanır.
 */
export function ImageLightbox({
  paths,
  index,
  alt,
  onClose,
  onIndex,
}: {
  paths: string[];
  index: number;
  alt: string;
  onClose: () => void;
  onIndex: (index: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [zoom, setZoom] = useState(false);
  const [origin, setOrigin] = useState({ x: 50, y: 50 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null);
  const count = paths.length;
  const go = (step: number) => {
    setZoom(false);
    onIndex((index + step + count) % count);
  };

  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") go(1);
      if (event.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const point = (event: React.PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - box.left) / box.width) * 100, y: ((event.clientY - box.top) / box.height) * 100 };
  };

  return (
    <dialog
      ref={dialog}
      aria-label={`${alt}, büyük görsel`}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-black/95 p-0 text-white backdrop:bg-black/80"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-3 px-3 py-2 md:px-5">
          <span className="price text-sm font-medium">{index + 1} / {count}</span>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setZoom((value) => !value)} aria-label={zoom ? "Uzaklaştır" : "Yakınlaştır"} className="flex size-11 items-center justify-center rounded-full hover:bg-white/15">
              {zoom ? <ZoomOut aria-hidden className="size-5" /> : <ZoomIn aria-hidden className="size-5" />}
            </button>
            <button type="button" onClick={() => dialog.current?.close()} aria-label="Kapat" className="flex size-11 items-center justify-center rounded-full hover:bg-white/15">
              <X aria-hidden className="size-6" />
            </button>
          </div>
        </div>

        <div
          className={`relative min-h-0 flex-1 touch-none overflow-hidden select-none ${zoom ? "cursor-move" : "cursor-zoom-in"}`}
          onPointerDown={(event) => {
            // Sürükleme pencere dışına taşsa da izlenir; yakalanamazsa (eski tarayıcı) sürükleme yine çalışır.
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {}
            drag.current = { x: event.clientX, y: event.clientY, ox: origin.x, oy: origin.y, moved: false };
          }}
          onPointerMove={(event) => {
            const start = drag.current;
            if (!start) return;
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            if (Math.abs(dx) + Math.abs(dy) > 6) start.moved = true;
            // Yakındayken sürüklemek görselin içinde gezdirir (ters yönde: parmağı takip eder).
            if (zoom) {
              const box = event.currentTarget.getBoundingClientRect();
              setOrigin({
                x: Math.min(100, Math.max(0, start.ox - (dx / box.width) * 100)),
                y: Math.min(100, Math.max(0, start.oy - (dy / box.height) * 100)),
              });
            }
          }}
          onPointerUp={(event) => {
            const start = drag.current;
            drag.current = null;
            if (!start) return;
            const dx = event.clientX - start.x;
            if (!zoom && start.moved && Math.abs(dx) > 50) {
              go(dx < 0 ? 1 : -1);
              return;
            }
            if (!start.moved) {
              // Dokunma: uzaktaysa dokunulan noktaya yakınlaş, yakındaysa uzaklaş.
              if (!zoom) setOrigin(point(event));
              setZoom((value) => !value);
            }
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageUrl(paths[index])}
            alt={`${alt}, görsel ${index + 1}`}
            draggable={false}
            className="absolute inset-0 m-auto size-full object-contain transition-transform duration-200"
            style={{ transform: zoom ? `scale(${ZOOM})` : undefined, transformOrigin: `${origin.x}% ${origin.y}%` }}
          />
          {count > 1 && !zoom && (
            <>
              <button type="button" aria-label="Önceki görsel" onPointerDown={(event) => event.stopPropagation()} onClick={() => go(-1)} className="absolute top-1/2 left-2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-ink hover:bg-white md:left-5">
                <ChevronLeft aria-hidden className="size-7" />
              </button>
              <button type="button" aria-label="Sonraki görsel" onPointerDown={(event) => event.stopPropagation()} onClick={() => go(1)} className="absolute top-1/2 right-2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-ink hover:bg-white md:right-5">
                <ChevronRight aria-hidden className="size-7" />
              </button>
            </>
          )}
        </div>

        {count > 1 && (
          <div className="flex justify-center gap-2 overflow-x-auto px-3 py-3 [scrollbar-width:none]" role="group" aria-label="Görseller">
            {paths.map((path, position) => (
              <button
                key={path}
                type="button"
                aria-label={`Görsel ${position + 1}`}
                aria-pressed={position === index}
                onClick={() => {
                  setZoom(false);
                  onIndex(position);
                }}
                className={`aspect-[2/3] w-12 shrink-0 overflow-hidden rounded-md border-2 bg-white md:w-14 ${position === index ? "border-white" : "border-transparent opacity-60 hover:opacity-100"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imageUrl(path, true)} alt="" loading="lazy" className="size-full object-contain" />
              </button>
            ))}
          </div>
        )}
      </div>
    </dialog>
  );
}
