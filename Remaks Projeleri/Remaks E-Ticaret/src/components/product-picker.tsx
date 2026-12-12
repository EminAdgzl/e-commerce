"use client";

import { Search, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { imageUrl } from "@/lib/media-url";
import { formatTry } from "@/lib/money";

export type PickerProduct = { id: number; name: string; image: string | null; priceKurus: number | null };

// Türkçe büyük/küçük harf ve şapkalı harf farkını yok sayar: "ayakkabilik" de "AYAKKABILIK" da bulur.
const fold = (value: string) =>
  value
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .replace(/[ğ]/g, "g")
    .replace(/[ü]/g, "u")
    .replace(/[ş]/g, "s")
    .replace(/[ö]/g, "o")
    .replace(/[ç]/g, "c")
    .replace(/[âîû]/g, (c) => ({ â: "a", î: "i", û: "u" })[c] ?? c);

const LIMIT = 40;

/**
 * Fotoğraflı ürün seçici. Yazdıkça katalogdan eşleşenler fotoğraf ve fiyatıyla listelenir;
 * katalogda yoksa yazılan ad olduğu gibi kalır (özel istek). Klavyeyle ↑ ↓ Enter Esc çalışır.
 */
export function ProductPicker({
  products,
  value,
  selectedId,
  onChange,
  label,
}: {
  products: PickerProduct[];
  value: string;
  selectedId: number | null;
  onChange: (next: { name: string; productId: number | null }) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const selected = selectedId !== null ? products.find((product) => product.id === selectedId) : undefined;

  const index = useMemo(() => products.map((product) => ({ product, key: fold(product.name) })), [products]);
  const results = useMemo(() => {
    const words = fold(value).split(/\s+/).filter(Boolean);
    if (selected && value === selected.name) return index.slice(0, LIMIT).map((row) => row.product);
    return index.filter((row) => words.every((word) => row.key.includes(word))).slice(0, LIMIT).map((row) => row.product);
  }, [index, value, selected]);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (product: PickerProduct) => {
    onChange({ name: product.name, productId: product.id });
    setOpen(false);
  };

  return (
    <div ref={box} className="relative min-w-0">
      <div className={`flex min-h-12 items-center gap-2 rounded-xl border bg-white pr-1 pl-1.5 transition-colors ${open ? "border-ink" : "border-line"}`}>
        <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-paper">
          {selected?.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageUrl(selected.image, true)} alt="" className="size-full object-cover" />
          ) : (
            <Search aria-hidden className="size-4 text-muted" />
          )}
        </span>
        <input
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && results[active] ? `${id}-${results[active].id}` : undefined}
          value={value}
          placeholder="Ürün ara: dolap, kitaplık, ayakkabılık…"
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            onChange({ name: event.target.value, productId: null });
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setOpen(true);
              setActive((current) => Math.min(current + 1, results.length - 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((current) => Math.max(current - 1, 0));
            } else if (event.key === "Enter" && open && results[active]) {
              event.preventDefault();
              choose(results[active]);
            } else if (event.key === "Escape") setOpen(false);
          }}
          className="min-w-0 flex-1 bg-transparent py-2 text-[15px] outline-none placeholder:text-muted focus-visible:outline-none"
        />
        {value && (
          <button type="button" aria-label="Seçimi temizle" onClick={() => onChange({ name: "", productId: null })} className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-paper hover:text-ink">
            <X aria-hidden className="size-4" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute inset-x-0 top-[calc(100%+6px)] z-30 overflow-hidden rounded-2xl border border-line bg-white shadow-xl shadow-black/10">
          {results.length === 0 ? (
            <p className="p-4 text-sm text-muted">
              Katalogda &quot;{value}&quot; bulunamadı. Yazdığın gibi gönderebilirsin; özel istek olarak fiyatlandırırız.
            </p>
          ) : (
            <ul ref={list} id={`${id}-list`} role="listbox" aria-label="Ürünler" className="max-h-[min(360px,50vh)] overflow-y-auto overscroll-contain p-1.5">
              {results.map((product, i) => (
                <li
                  key={product.id}
                  id={`${id}-${product.id}`}
                  data-index={i}
                  role="option"
                  aria-selected={i === active}
                  onPointerEnter={() => setActive(i)}
                  onPointerDown={(event) => {
                    event.preventDefault();
                    choose(product);
                  }}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl p-1.5 ${i === active ? "bg-accent-tint" : ""}`}
                >
                  <span className="block size-12 shrink-0 overflow-hidden rounded-lg bg-paper">
                    {product.image && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={imageUrl(product.image, true)} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-sm leading-snug font-medium">{product.name}</span>
                    {product.priceKurus !== null && <span className="price text-[12px] text-muted">Site fiyatı {formatTry(product.priceKurus)}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
