"use client";

import { useEffect, useRef, useState } from "react";
import { cleanQuantity, QTY_PICK_UP_TO } from "@/lib/quantity";

/**
 * Adet kutusu. Masaüstünde tıklayıp yazılır (Enter ya da dışarı tıklayınca kaydolur).
 * Telefonda dokununca 1-100 arası liste açılır; "Daha fazla" seçilirse elle yazmaya geçer.
 */
export function QuantityField({ name, value, onChange, className = "" }: { name: string; value: number; onChange: (value: number) => void; className?: string }) {
  const [draft, setDraft] = useState(String(value));
  const [typing, setTyping] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => setDraft(String(value)), [value]);
  useEffect(() => {
    if (typing) input.current?.focus();
  }, [typing]);

  const commit = () => {
    const next = cleanQuantity(draft);
    setDraft(String(next));
    setTyping(false);
    if (next !== value) onChange(next);
  };

  const field = (
    <input
      ref={input}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      enterKeyHint="done"
      aria-label={`${name} adedi`}
      value={draft}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.target.value.replace(/\D/g, "").slice(0, 4))}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setDraft(String(value));
          setTyping(false);
        }
      }}
      className="price w-full min-w-0 bg-transparent text-center text-sm font-semibold outline-none"
    />
  );

  const options = Array.from({ length: QTY_PICK_UP_TO }, (_, i) => i + 1);
  if (value > QTY_PICK_UP_TO) options.push(value);

  return (
    <span className={`relative flex items-center justify-center ${className}`}>
      {/* Masaüstü: doğrudan yazılır. */}
      <span className="hidden w-full md:flex">{field}</span>
      {/* Telefon: dokununca liste, istenirse yazma. */}
      <span className="flex w-full md:hidden">
        {typing ? (
          field
        ) : (
          <>
            <span aria-hidden className="price pointer-events-none w-full text-center text-sm font-semibold underline decoration-dotted underline-offset-4">{value}</span>
            <select
              aria-label={`${name} adedi`}
              value={value}
              onChange={(event) => {
                if (event.target.value === "yaz") {
                  setDraft("");
                  setTyping(true);
                } else onChange(Number(event.target.value));
              }}
              className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
            >
              {options.map((n) => <option key={n} value={n}>{n}</option>)}
              <option value="yaz">Daha fazla, kendim yazacağım</option>
            </select>
          </>
        )}
      </span>
    </span>
  );
}
