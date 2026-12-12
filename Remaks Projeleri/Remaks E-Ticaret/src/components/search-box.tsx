"use client";

import { Clock, Search, TrendingUp, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatTry } from "@/lib/money";
import type { SearchSuggestion } from "@/lib/merchandising";
import { ProductVisual } from "./product-visual";

// Türkçe soru eki: son ünlüye göre mı, mi, mu, mü.
function questionSuffix(word: string) {
  const vowel = [...word.toLocaleLowerCase("tr")].reverse().find((char) => "aeıioöuü".includes(char));
  return vowel === "e" || vowel === "i" ? "mi" : vowel === "o" || vowel === "u" ? "mu" : vowel === "ö" || vowel === "ü" ? "mü" : "mı";
}

/** Kutuda yazılıp silinen örnekler: sitedeki gerçek kategorilerden üretilir. */
export function searchHints(categories: string[], compact = false) {
  // Telefonda kutu dar: kısa cümleler, yoksa yazı yarıda kesilir.
  if (compact) {
    const short = categories.slice(0, 4).map((name) => name.toLocaleLowerCase("tr")).map((name) => (name.length <= 20 ? `${name} ara` : name));
    return ["Ne lazım? Yaz, bulalım", ...short, "Stok koduyla da ara"];
  }
  const fromCategories = categories.slice(0, 4).map((name) => `${name} ${questionSuffix(name)} arıyorsun?`);
  return ["Ne lazım? Yaz, hemen bulalım", ...fromCategories, "Ürün adı ya da stok kodu yaz"];
}

const RECENT_KEY = "remaks-aramalar";
const RECENT_MAX = 6;

function readRecent(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

function writeRecent(list: string[]) {
  try {
    if (list.length) localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
    else localStorage.removeItem(RECENT_KEY);
  } catch {
    // Saklanamazsa geçmiş yalnızca gösterilmez.
  }
}

/** Son aramalar (yalnızca bu tarayıcıda) ve sitedeki popüler aramalar. */
function useSearchMemory(open: boolean) {
  const [recent, setRecent] = useState<string[]>([]);
  const [popular, setPopular] = useState<string[] | null>(null);
  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRecent(readRecent());
    if (popular !== null) return;
    fetch("/api/populer-aramalar")
      .then((response) => (response.ok ? (response.json() as Promise<{ terms: string[] }>) : { terms: [] }))
      .then((data) => setPopular(data.terms))
      .catch(() => setPopular([]));
  }, [open, popular]);
  const remember = (term: string) => {
    const clean = term.replace(/\s+/g, " ").trim().slice(0, 60);
    if (clean.length < 2) return;
    const next = [clean, ...readRecent().filter((item) => item.toLocaleLowerCase("tr") !== clean.toLocaleLowerCase("tr"))];
    writeRecent(next);
    setRecent(next.slice(0, RECENT_MAX));
  };
  const forget = (term: string | null) => {
    const next = term === null ? [] : readRecent().filter((item) => item !== term);
    writeRecent(next);
    setRecent(next);
  };
  return { recent, popular: popular ?? [], remember, forget };
}

const TYPE_MS = 55;
const ERASE_MS = 28;
const HOLD_MS = 1600;

/** Yazı makinesi: bir örneği harf harf yazar, bekler, siler ve sıradakine geçer. */
function useTypewriter(lines: string[], active: boolean) {
  const [text, setText] = useState(lines[0] ?? "");
  useEffect(() => {
    if (!active || lines.length === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setText(lines[0] ?? "");
      return;
    }
    let line = 0;
    let length = 0;
    let erasing = false;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      const current = lines[line];
      if (!erasing) {
        length += 1;
        setText(current.slice(0, length));
        if (length >= current.length) {
          erasing = true;
          timer = setTimeout(step, HOLD_MS);
          return;
        }
        timer = setTimeout(step, TYPE_MS);
      } else {
        length -= 1;
        setText(current.slice(0, length));
        if (length <= 0) {
          erasing = false;
          line = (line + 1) % lines.length;
          timer = setTimeout(step, 400);
          return;
        }
        timer = setTimeout(step, ERASE_MS);
      }
    };
    setText("");
    timer = setTimeout(step, 600);
    return () => clearTimeout(timer);
  }, [lines, active]);
  return text;
}

/** Arama kutusu: yazarken ürün ve kategori önerir, Enter yine arama sayfasına gider. */
export function SearchBox({ categories }: { categories: { name: string; slug: string }[] }) {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [hints, setHints] = useState(() => searchHints(categories.map((category) => category.name)));
  useEffect(() => {
    // Sunucu ekran genişliğini bilmez: telefonda kısa örneklere ilk açılışta geçilir.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (window.innerWidth < 768) setHints(searchHints(categories.map((category) => category.name), true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const hint = useTypewriter(hints, !focused && query === "");
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<SearchSuggestion | null>(null);
  const root = useRef<HTMLFormElement>(null);
  const memory = useSearchMemory(open);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/arama-oneri?q=${encodeURIComponent(term)}`, { signal: controller.signal })
        .then((response) => (response.ok ? (response.json() as Promise<SearchSuggestion>) : null))
        .then(setResult)
        .catch(() => undefined);
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);

  const typing = query.trim().length >= 2;
  const close = () => {
    setOpen(false);
    setQuery("");
  };

  return (
    <form
      ref={root}
      action="/arama"
      role="search"
      // Geniş ekranda kutu uzayıp gitmez: ortada makul bir genişlikte durur.
      className="relative min-w-0 flex-1 md:mx-auto md:max-w-[520px] xl:max-w-[600px]"
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
      onSubmit={() => memory.remember(query)}
    >
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-muted md:left-4" />
      <input
        type="search"
        name="q"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => {
          setFocused(true);
          setOpen(true);
        }}
        onBlur={() => setFocused(false)}
        autoComplete="off"
        aria-label="Ürün ara"
        // Ekran okuyucu için sabit ipucu; görünen yazı aşağıdaki akan örneklerdir.
        placeholder={focused ? "Ne arıyorsun?" : ""}
        className="h-10 w-full rounded-full border border-line bg-white pr-3 pl-10 text-base placeholder:text-muted focus:border-ink focus:outline-none md:h-11 md:pr-4 md:pl-11 md:text-[15px]"
      />
      {!focused && query === "" && (
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 left-10 flex items-center overflow-hidden text-sm whitespace-nowrap text-muted md:right-4 md:left-11 md:text-[15px]">
          {hint}
          <span className="search-caret" />
        </span>
      )}

      {open && (
        <div className="absolute top-full z-50 mt-2 rounded-2xl max-md:fixed max-md:inset-x-2 max-md:top-full md:inset-x-0 border border-line bg-white p-3 shadow-xl shadow-black/10">
          {!typing && memory.recent.length > 0 && (
            <div className="mb-3">
              <div className="flex items-center justify-between px-1">
                <p className="text-sm font-medium">Son aramaların</p>
                <button type="button" onClick={() => memory.forget(null)} className="min-h-9 text-[13px] text-muted hover:text-ink hover:underline">Temizle</button>
              </div>
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {memory.recent.map((term) => (
                  <li key={term} className="flex items-center rounded-full bg-paper">
                    <Link href={`/arama?q=${encodeURIComponent(term)}`} onClick={() => { memory.remember(term); close(); }} className="flex items-center gap-1.5 py-1.5 pl-3 text-sm hover:underline">
                      <Clock aria-hidden className="size-3.5 text-muted" /> {term}
                    </Link>
                    <button type="button" aria-label={`${term} aramasını sil`} onClick={() => memory.forget(term)} className="flex size-8 items-center justify-center rounded-full text-muted hover:text-ink">
                      <X aria-hidden className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!typing && memory.popular.length > 0 && (
            <div className="mb-3">
              <p className="px-1 text-sm font-medium">Popüler aramalar</p>
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {memory.popular.map((term) => (
                  <li key={term}>
                    <Link href={`/arama?q=${encodeURIComponent(term)}`} onClick={() => { memory.remember(term); close(); }} className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm hover:border-accent hover:text-accent">
                      <TrendingUp aria-hidden className="size-3.5 text-accent" /> {term}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!typing && categories.length > 0 && (
            <>
              <p className="px-1 text-sm font-medium">Kategoriler</p>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {categories.slice(0, 10).map((category) => (
                  <li key={category.slug}>
                    <Link href={`/kategori/${category.slug}`} onClick={close} className="block rounded-full bg-paper px-3 py-1.5 text-sm hover:bg-brand-tint">{category.name}</Link>
                  </li>
                ))}
              </ul>
            </>
          )}
          {!typing && categories.length === 0 && <p className="px-1 text-sm text-muted">Ürün adı ya da stok kodu yazarak ara.</p>}

          {typing && result && (
            <>
              {result.categories.length > 0 && (
                <ul className="mb-2 flex flex-wrap gap-1.5">
                  {result.categories.map((category) => (
                    <li key={category.slug}>
                      <Link href={`/kategori/${category.slug}`} onClick={close} className="block rounded-full bg-paper px-3 py-1.5 text-sm font-medium hover:bg-brand-tint">{category.name}</Link>
                    </li>
                  ))}
                </ul>
              )}
              {result.products.length === 0 ? (
                <p className="p-2 text-[15px] text-muted">Bu kelimeyle ürün bulamadık. Daha kısa bir kelime dene.</p>
              ) : (
                <ul>
                  {result.products.map((product) => (
                    <li key={product.id}>
                      <Link href={`/urun/${product.slug}`} onClick={() => { memory.remember(query); close(); }} className="grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-3 rounded-xl p-1.5 hover:bg-paper">
                        <span className="block size-12 overflow-hidden rounded-lg">
                          <ProductVisual images={product.imagePath ? [{ path: product.imagePath, colorName: null }] : []} colorName={null} kind={product.artKind} colorHex={product.colorHex} thumbnail scene className="block size-full" />
                        </span>
                        <span className="truncate text-[15px]">{product.name}</span>
                        <span className="price text-sm font-semibold">{formatTry(product.priceKurus)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {result.total > result.products.length && (
                <Link href={`/arama?q=${encodeURIComponent(query.trim())}`} onClick={() => { memory.remember(query); close(); }} className="price mt-1 block rounded-xl p-2 text-center text-sm font-medium hover:bg-paper">
                  {result.total} ürünün hepsini gör
                </Link>
              )}
            </>
          )}
        </div>
      )}
    </form>
  );
}
