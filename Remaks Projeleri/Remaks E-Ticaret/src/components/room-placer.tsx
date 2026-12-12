"use client";

import { Camera, Download, FlipHorizontal2, ImagePlus, Ruler, Share2, Sofa, Sun, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { imageUrl, pickImages, type ProductImageRef } from "@/lib/media-url";
import { CutoutDrawer, renderCutout, type CutoutPoints } from "./cutout-drawer";

export type PlacerImage = ProductImageRef & { cutout: CutoutPoints | null };

type Point = { x: number; y: number };
type Step = "room" | "product" | "draw" | "place";

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });

/**
 * "Evine yerleştir": müşteri odasının fotoğrafını açar, ürünün gerçek fotoğrafından kesilen ürünü
 * sürükleyip yerleştirir. Ölçü çizgisi verirse ürün gerçek genişliğine göre ölçeklenir.
 * Oda fotoğrafı cihazdan çıkmaz: sunucuya gönderilmez.
 */
export function RoomPlacer({ name, images, colorName, widthCm, heightCm }: { name: string; images: PlacerImage[]; colorName: string | null; widthCm: number | null; heightCm: number | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex w-full items-center gap-3 rounded-2xl border border-line bg-white p-3 text-left hover:border-accent"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#1c1917] text-[#e0a93b]"><Camera aria-hidden className="size-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold leading-snug 2xl:text-base">Evine yerleştir</span>
          <span className="block text-[13px] text-muted">Odanın fotoğrafını çek, ürünü içine koyup nasıl durduğuna bak.</span>
        </span>
      </button>
      {open && createPortal(<PlacerDialog name={name} images={pickImages(images, colorName) as PlacerImage[]} widthCm={widthCm} heightCm={heightCm} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function PlacerDialog({ name, images, widthCm, heightCm, onClose }: { name: string; images: PlacerImage[]; widthCm: number | null; heightCm: number | null; onClose: () => void }) {
  const [step, setStep] = useState<Step>("room");
  const [room, setRoom] = useState<{ url: string; w: number; h: number } | null>(null);
  const [chosen, setChosen] = useState<PlacerImage | null>(null);
  const [cut, setCut] = useState<{ url: string; w: number; h: number } | null>(null);
  const [pos, setPos] = useState<Point>({ x: 0, y: 0 });
  const [width, setWidth] = useState(0);
  const [flip, setFlip] = useState(false);
  const [light, setLight] = useState(100);
  const [measure, setMeasure] = useState<{ a: Point; b: Point; cm: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ kind: "product" | "a" | "b"; dx: number; dy: number } | null>(null);

  // Kapatınca oda fotoğrafının bellekteki adresi bırakılır.
  useEffect(() => () => { if (room) URL.revokeObjectURL(room.url); }, [room]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  const pxPerCm = (() => {
    if (!measure) return null;
    const cm = Number.parseInt(measure.cm, 10);
    const length = Math.hypot(measure.b.x - measure.a.x, measure.b.y - measure.a.y);
    return Number.isInteger(cm) && cm > 0 && length > 10 ? length / cm : null;
  })();

  // Ölçü verildiyse ürün gerçek genişliğinde (genişlik yoksa yüksekliğinden) durur.
  const scaledWidth = useCallback(
    (cutSize: { w: number; h: number }, perCm: number | null) => {
      if (!perCm) return null;
      if (widthCm) return widthCm * perCm;
      if (heightCm) return heightCm * perCm * (cutSize.w / cutSize.h);
      return null;
    },
    [widthCm, heightCm],
  );

  useEffect(() => {
    if (!cut) return;
    const real = scaledWidth(cut, pxPerCm);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (real) setWidth(real);
  }, [pxPerCm, cut, scaledWidth]);

  async function pickRoom(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError("Fotoğraf dosyası seç.");
    const url = URL.createObjectURL(file);
    try {
      const image = await loadImage(url);
      setRoom({ url, w: image.naturalWidth, h: image.naturalHeight });
      setError(null);
      setStep("product");
    } catch {
      URL.revokeObjectURL(url);
      setError("Bu fotoğraf açılamadı. Başka bir fotoğraf dene.");
    }
  }

  async function placeCutout(image: PlacerImage, points: CutoutPoints) {
    if (!room) return;
    try {
      const source = await loadImage(imageUrl(image.path));
      const canvas = renderCutout(source, points);
      const next = { url: canvas.toDataURL("image/png"), w: canvas.width, h: canvas.height };
      setCut(next);
      setWidth(scaledWidth(next, pxPerCm) ?? room.w * 0.35);
      setPos({ x: room.w / 2, y: room.h * 0.62 });
      setStep("place");
    } catch {
      setError("Ürün fotoğrafı yüklenemedi. Tekrar dene.");
    }
  }

  const scale = () => {
    const rect = stageRef.current?.getBoundingClientRect();
    return rect && room ? { rect, k: rect.width / room.w } : null;
  };

  const onPointerDown = (event: React.PointerEvent, kind: "product" | "a" | "b") => {
    const s = scale();
    if (!s) return;
    event.stopPropagation();
    const x = (event.clientX - s.rect.left) / s.k;
    const y = (event.clientY - s.rect.top) / s.k;
    const origin = kind === "product" ? pos : measure![kind];
    drag.current = { kind, dx: x - origin.x, dy: y - origin.y };
    stageRef.current?.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const s = scale();
    if (!s || !drag.current || !room) return;
    const x = Math.min(Math.max((event.clientX - s.rect.left) / s.k - drag.current.dx, 0), room.w);
    const y = Math.min(Math.max((event.clientY - s.rect.top) / s.k - drag.current.dy, 0), room.h);
    const kind = drag.current.kind;
    if (kind === "product") setPos({ x, y });
    else setMeasure((current) => (current ? { ...current, [kind]: { x, y } } : current));
  };

  const height = cut ? (width * cut.h) / cut.w : 0;

  async function exportImage(share: boolean) {
    if (!room || !cut) return;
    const [roomImage, cutImage] = await Promise.all([loadImage(room.url), loadImage(cut.url)]);
    const k = Math.min(1, 2000 / Math.max(room.w, room.h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(room.w * k);
    canvas.height = Math.round(room.h * k);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(roomImage, 0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.filter = `brightness(${light}%) drop-shadow(0 ${12 * k}px ${14 * k}px rgba(0,0,0,0.35))`;
    ctx.translate(pos.x * k, pos.y * k);
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(cutImage, (-width / 2) * k, -height * k, width * k, height * k);
    ctx.restore();
    ctx.font = `${Math.round(22 * Math.max(k, 0.6))}px sans-serif`;
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fillText("remaks", 16, canvas.height - 16);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) return;
    const file = new File([blob], "remaks-odam.jpg", { type: "image/jpeg" });
    if (share && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: name, text: `${name} odamda böyle duruyor` }).catch(() => undefined);
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Evine yerleştir" className="fixed inset-0 z-[60] flex flex-col bg-paper">
      <header className="flex items-center gap-3 border-b border-line bg-white px-4 py-3">
        <span className="flex size-9 items-center justify-center rounded-xl bg-[#1c1917] text-[#e0a93b]"><Sofa aria-hidden className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-lg font-semibold">Evine yerleştir</h2>
          <p className="truncate text-[13px] text-muted">{name}</p>
        </div>
        <ol aria-label="Adımlar" className="hidden items-center gap-1 text-[13px] font-medium sm:flex">
          {(["Oda fotoğrafı", "Ürün", "Yerleştir"] as const).map((label, index) => {
            const current = step === "room" ? 0 : step === "place" ? 2 : 1;
            return (
              <li key={label} className={`rounded-full px-3 py-1 ${index === current ? "bg-ink text-white" : index < current ? "bg-green-50 text-stock" : "text-muted"}`}>
                {index + 1}. {label}
              </li>
            );
          })}
        </ol>
        <button type="button" onClick={onClose} aria-label="Kapat" className="flex size-11 items-center justify-center rounded-full hover:bg-paper"><X aria-hidden className="size-5" /></button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {error && <p role="alert" className="mx-auto mb-3 max-w-xl rounded-xl bg-red-50 p-3 text-sm font-medium text-danger">{error}</p>}

        {step === "room" && (
          <div className="mx-auto grid max-w-3xl gap-4 pt-4 md:grid-cols-2">
            <label className="flex min-h-56 cursor-pointer flex-col items-center justify-center gap-3 rounded-[24px] border-2 border-dashed border-line bg-white p-6 text-center hover:border-accent">
              <Camera aria-hidden className="size-10 text-accent" />
              <span className="text-lg font-semibold">Odanın fotoğrafını çek</span>
              <span className="text-[13px] text-muted">Ürünü koyacağın duvarı karşıdan, düz tutarak çek.</span>
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(event) => void pickRoom(event.target.files?.[0])} />
            </label>
            <label className="flex min-h-56 cursor-pointer flex-col items-center justify-center gap-3 rounded-[24px] border-2 border-dashed border-line bg-white p-6 text-center hover:border-accent">
              <ImagePlus aria-hidden className="size-10 text-accent" />
              <span className="text-lg font-semibold">Galeriden seç</span>
              <span className="text-[13px] text-muted">Daha önce çektiğin bir oda fotoğrafı da olur.</span>
              <input type="file" accept="image/*" className="sr-only" onChange={(event) => void pickRoom(event.target.files?.[0])} />
            </label>
            <p className="text-center text-[13px] text-muted md:col-span-2">Fotoğrafın yalnızca bu cihazda işlenir, bize gönderilmez.</p>
          </div>
        )}

        {step === "product" && (
          <div className="mx-auto max-w-4xl">
            <h3 className="text-lg font-semibold">Hangi fotoğraftaki ürünü yerleştirelim?</h3>
            <p className="text-[14px] text-muted">Ürünün karşıdan ve tamamen göründüğü fotoğrafı seç. Hazır işaretli olanlar tek dokunuşla yerleşir.</p>
            <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {images.map((image) => (
                <li key={image.path}>
                  <button
                    type="button"
                    onClick={() => {
                      setChosen(image);
                      if (image.cutout) void placeCutout(image, image.cutout);
                      else setStep("draw");
                    }}
                    className="relative block aspect-square w-full overflow-hidden rounded-xl border-2 border-line bg-white hover:border-accent"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={imageUrl(image.path, true)} alt="" className="size-full object-contain" />
                    {image.cutout && <span className="absolute top-1.5 left-1.5 rounded-full bg-stock px-2 py-0.5 text-[11px] font-semibold text-white">Hazır</span>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {step === "draw" && chosen && (
          <div className="mx-auto flex h-full max-w-4xl flex-col">
            <CutoutDrawer src={imageUrl(chosen.path)} onCancel={() => setStep("product")} onDone={(points) => void placeCutout(chosen, points)} doneLabel="Odaya koy" />
          </div>
        )}

        {step === "place" && room && cut && (
          <div className="mx-auto grid max-w-[1600px] gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex items-start justify-center">
              <div
                ref={stageRef}
                onPointerMove={onPointerMove}
                onPointerUp={() => (drag.current = null)}
                onPointerCancel={() => (drag.current = null)}
                className="relative w-full touch-none overflow-hidden rounded-2xl bg-[#1c1917] select-none"
                style={{ aspectRatio: `${room.w} / ${room.h}`, maxWidth: `calc((100dvh - 190px) * ${room.w / room.h})` }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={room.url} alt="Odanın fotoğrafı" draggable={false} className="pointer-events-none absolute inset-0 size-full" />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={cut.url}
                  alt={name}
                  draggable={false}
                  onPointerDown={(event) => onPointerDown(event, "product")}
                  className="absolute cursor-grab active:cursor-grabbing"
                  style={{
                    left: `${((pos.x - width / 2) / room.w) * 100}%`,
                    top: `${((pos.y - height) / room.h) * 100}%`,
                    width: `${(width / room.w) * 100}%`,
                    transform: flip ? "scaleX(-1)" : undefined,
                    filter: `brightness(${light}%) drop-shadow(0 10px 12px rgba(0,0,0,.35))`,
                  }}
                />
                {measure && (
                  <svg viewBox={`0 0 ${room.w} ${room.h}`} className="pointer-events-none absolute inset-0 size-full">
                    <line x1={measure.a.x} y1={measure.a.y} x2={measure.b.x} y2={measure.b.y} stroke="#e0a93b" strokeWidth={Math.max(room.w / 300, 3)} strokeDasharray={`${room.w / 80} ${room.w / 160}`} />
                    {(["a", "b"] as const).map((key) => (
                      <circle
                        key={key}
                        cx={measure[key].x}
                        cy={measure[key].y}
                        r={Math.max(room.w / 70, 12)}
                        fill="#e0a93b"
                        stroke="#1c1917"
                        strokeWidth={Math.max(room.w / 400, 2)}
                        className="pointer-events-auto cursor-grab"
                        onPointerDown={(event) => onPointerDown(event, key)}
                      />
                    ))}
                  </svg>
                )}
              </div>
            </div>

            <aside className="space-y-3">
              <section className="rounded-2xl border border-line bg-white p-3">
                <h3 className="flex items-center gap-2 font-semibold"><Ruler aria-hidden className="size-4 text-accent" /> Gerçek boyutta göster</h3>
                {widthCm || heightCm ? (
                  measure ? (
                    <>
                      <p className="mt-1 text-[13px] text-muted">Sarı çizginin uçlarını ölçüsünü bildiğin bir şeyin iki ucuna taşı (kapı, duvar, masa). Gerçek uzunluğunu yaz.</p>
                      <label className="mt-2 block text-sm font-medium">
                        Çizginin gerçek uzunluğu
                        <span className="relative mt-1 block">
                          <input inputMode="numeric" value={measure.cm} onChange={(event) => setMeasure({ ...measure, cm: event.target.value.replace(/\D/g, "").slice(0, 4) })} className="field pr-10" placeholder="örn. 200" />
                          <span aria-hidden className="absolute top-1/2 right-3 -translate-y-1/2 text-[13px] text-muted">cm</span>
                        </span>
                      </label>
                      <p aria-live="polite" className={`mt-2 rounded-xl p-2 text-[13px] font-medium ${pxPerCm ? "bg-green-50 text-stock" : "bg-paper text-muted"}`}>
                        {pxPerCm ? (widthCm ? `Ürün ${widthCm} cm genişliğine göre boyutlandı.` : `Ürün ${heightCm} cm yüksekliğine göre boyutlandı.`) : "Uzunluğu yazınca ürün kendi ölçüsüne gelir."}
                      </p>
                      <button type="button" onClick={() => setMeasure(null)} className="mt-2 text-[13px] font-medium underline">Ölçü çizgisini kaldır</button>
                    </>
                  ) : (
                    <>
                      <p className="mt-1 text-[13px] text-muted">Fotoğraftaki bir şeyin ölçüsünü verirsen ürünü gerçek boyutunda yerleştiririz. Örneğin kapı genelde 200 cm yüksekliğindedir.</p>
                      <button
                        type="button"
                        onClick={() => setMeasure({ a: { x: room.w * 0.3, y: room.h * 0.85 }, b: { x: room.w * 0.7, y: room.h * 0.85 }, cm: "" })}
                        className="btn btn-primary mt-2 min-h-11 w-full"
                      >
                        <Ruler aria-hidden className="size-4" /> Ölçü çizgisi koy
                      </button>
                    </>
                  )
                ) : (
                  <p className="mt-1 text-[13px] text-muted">Bu ürünün ölçüsü girilmemiş; boyutu kaydırma çubuğuyla ayarla.</p>
                )}
              </section>

              <section className="space-y-3 rounded-2xl border border-line bg-white p-3">
                <label className="block text-sm font-medium">
                  Boyut {pxPerCm && <span className="font-normal text-muted">(ölçüye göre ayarlı)</span>}
                  <input
                    type="range"
                    min={room.w * 0.05}
                    max={room.w * 1.2}
                    step={room.w / 500}
                    value={width}
                    onChange={(event) => {
                      setWidth(Number(event.target.value));
                      setMeasure(null);
                    }}
                    className="mt-1 w-full accent-[#e0a93b]"
                  />
                </label>
                <label className="block text-sm font-medium">
                  <span className="flex items-center gap-1.5"><Sun aria-hidden className="size-4" /> Işık</span>
                  <input type="range" min={60} max={130} value={light} onChange={(event) => setLight(Number(event.target.value))} className="mt-1 w-full accent-[#e0a93b]" />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setFlip((value) => !value)} className="btn btn-ghost min-h-11 flex-1"><FlipHorizontal2 aria-hidden className="size-4" /> Çevir</button>
                  <button type="button" onClick={() => setStep("product")} className="btn btn-ghost min-h-11 flex-1">Başka fotoğraf</button>
                </div>
                <p className="text-[13px] text-muted">Ürünü parmağınla ya da fareyle sürükleyerek yerleştir.</p>
              </section>

              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => void exportImage(false)} className="btn btn-ghost min-h-12"><Download aria-hidden className="size-4" /> Kaydet</button>
                <button type="button" onClick={() => void exportImage(true)} className="btn btn-primary min-h-12"><Share2 aria-hidden className="size-4" /> Paylaş</button>
              </div>
              <button type="button" onClick={() => { setStep("room"); setCut(null); setMeasure(null); }} className="w-full text-center text-[13px] font-medium underline">Başka oda fotoğrafı seç</button>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
