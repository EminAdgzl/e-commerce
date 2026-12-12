"use client";

import { Check, Eraser, Undo2 } from "lucide-react";
import { useRef, useState } from "react";

export type CutoutPoints = [number, number][];

/** Fotoğrafı noktaların çevrelediği bölgeye göre keser; kesilen parçanın kenarlarına kadar kırpar. */
export function renderCutout(image: HTMLImageElement, points: CutoutPoints) {
  const w = image.naturalWidth;
  const h = image.naturalHeight;
  const xs = points.map(([x]) => x * w);
  const ys = points.map(([, y]) => y * h);
  const left = Math.max(Math.floor(Math.min(...xs)), 0);
  const top = Math.max(Math.floor(Math.min(...ys)), 0);
  const width = Math.max(Math.min(Math.ceil(Math.max(...xs)), w) - left, 1);
  const height = Math.max(Math.min(Math.ceil(Math.max(...ys)), h) - top, 1);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.beginPath();
  points.forEach(([x, y], index) => (index === 0 ? ctx.moveTo(x * w - left, y * h - top) : ctx.lineTo(x * w - left, y * h - top)));
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(image, -left, -top);
  return canvas;
}

/**
 * Ürünün fotoğraftaki dış çizgisini çizdirir: her dokunuş bir köşe ekler, noktalar sürüklenerek düzeltilir.
 * Ürünlerin çoğu köşeli olduğu için 4-8 nokta yeterli olur.
 */
export function CutoutDrawer({
  src,
  initial,
  onDone,
  onCancel,
  doneLabel = "Bitti",
}: {
  src: string;
  initial?: CutoutPoints | null;
  onDone: (points: CutoutPoints) => void;
  onCancel?: () => void;
  doneLabel?: string;
}) {
  const [points, setPoints] = useState<CutoutPoints>(initial ?? []);
  const [ratio, setRatio] = useState<number | null>(null);
  const dragging = useRef<number | null>(null);
  const moved = useRef(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const toPoint = (event: React.PointerEvent): [number, number] | null => {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const x = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
    const y = Math.min(Math.max((event.clientY - rect.top) / rect.height, 0), 1);
    return [Number(x.toFixed(4)), Number(y.toFixed(4))];
  };

  const path = points.map(([x, y]) => `${x * 1000},${y * 1000 * (ratio ?? 1)}`).join(" ");

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <p className="text-[14px] text-ink/80">
        Ürünün köşelerine sırayla dokun. Yanlış koyduğun noktayı sürükleyerek düzelt. Duvarı ve zemini dışarıda bırak.
      </p>
      <div className="flex min-h-0 flex-1 items-center justify-center rounded-2xl bg-[#1c1917] p-2">
        <div
          ref={boxRef}
          className="relative touch-none select-none"
          style={ratio ? { aspectRatio: `1 / ${ratio}`, maxHeight: "100%", maxWidth: "100%", height: ratio > 1 ? "100%" : undefined, width: ratio <= 1 ? "100%" : undefined } : undefined}
          onPointerDown={(event) => {
            const target = (event.target as Element).closest("[data-point]");
            moved.current = false;
            if (target) {
              dragging.current = Number(target.getAttribute("data-point"));
              (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
            }
          }}
          onPointerMove={(event) => {
            if (dragging.current === null) return;
            const point = toPoint(event);
            if (!point) return;
            moved.current = true;
            setPoints((current) => current.map((p, i) => (i === dragging.current ? point : p)));
          }}
          onPointerUp={(event) => {
            const wasDragging = dragging.current !== null;
            dragging.current = null;
            if (wasDragging && moved.current) return;
            if (wasDragging) return;
            const point = toPoint(event);
            if (point && points.length < 200) setPoints((current) => [...current, point]);
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt="Ürün fotoğrafı"
            draggable={false}
            onLoad={(event) => setRatio(event.currentTarget.naturalHeight / event.currentTarget.naturalWidth)}
            className="pointer-events-none block size-full object-contain"
          />
          {ratio && (
            <svg viewBox={`0 0 1000 ${1000 * ratio}`} className="absolute inset-0 size-full">
              <defs>
                <mask id="cutout-mask">
                  <rect width="1000" height={1000 * ratio} fill="white" />
                  {points.length >= 3 && <polygon points={path} fill="black" />}
                </mask>
              </defs>
              {points.length >= 3 && <rect width="1000" height={1000 * ratio} fill="#1c1917" fillOpacity="0.55" mask="url(#cutout-mask)" />}
              {points.length >= 2 && <polyline points={points.length >= 3 ? `${path} ${points[0][0] * 1000},${points[0][1] * 1000 * ratio}` : path} fill="none" stroke="#e0a93b" strokeWidth="4" vectorEffect="non-scaling-stroke" />}
              {points.map(([x, y], index) => (
                <circle
                  key={index}
                  data-point={index}
                  cx={x * 1000}
                  cy={y * 1000 * ratio}
                  r="14"
                  fill={index === 0 ? "#e0a93b" : "#ffffff"}
                  stroke="#1c1917"
                  strokeWidth="3"
                  className="cursor-grab"
                />
              ))}
            </svg>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setPoints((current) => current.slice(0, -1))} disabled={!points.length} className="btn btn-ghost min-h-11">
          <Undo2 aria-hidden className="size-4" /> Son noktayı sil
        </button>
        <button type="button" onClick={() => setPoints([])} disabled={!points.length} className="btn btn-ghost min-h-11">
          <Eraser aria-hidden className="size-4" /> Baştan çiz
        </button>
        <span className="price text-sm text-muted">{points.length} nokta</span>
        <span className="flex-1" />
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn btn-ghost min-h-11">Vazgeç</button>
        )}
        <button type="button" onClick={() => onDone(points)} disabled={points.length < 3} className="btn btn-primary min-h-11">
          <Check aria-hidden className="size-4" /> {doneLabel}
        </button>
      </div>
    </div>
  );
}
