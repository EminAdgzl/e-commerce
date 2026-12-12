import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode, ButtonHTMLAttributes } from "react";
import { X, Loader2, CheckCircle2, AlertTriangle, ImageOff } from "lucide-react";
import { parseNum, fmtNum } from "./api.ts";

export function cx(...a: (string | false | null | undefined)[]) { return a.filter(Boolean).join(" "); }

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "success";
  size?: "sm" | "md";
  loading?: boolean;
  icon?: ReactNode;
};
export function Button({ variant = "secondary", size = "md", loading, icon, className, children, disabled, ...p }: BtnProps) {
  const v = {
    primary: "bg-ink text-white hover:bg-ink-2 border-ink",
    success: "bg-brand text-white hover:bg-green-700 border-brand",
    secondary: "bg-white text-ink border-line-2 hover:bg-slate-50",
    ghost: "bg-transparent text-ink-2 border-transparent hover:bg-slate-100",
    danger: "bg-white text-bad border-red-200 hover:bg-bad-soft",
  }[variant];
  const s = size === "sm" ? "h-8 px-2.5 text-[14px] gap-1.5" : "h-9 px-3.5 gap-2";
  return (
    <button {...p} disabled={disabled || loading}
      className={cx("inline-flex items-center justify-center rounded-lg border font-medium cursor-pointer transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap", v, s, className)}>
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function Badge({ tone = "slate", children, title }: { tone?: "slate" | "green" | "red" | "amber" | "blue" | "violet" | "gold"; children: ReactNode; title?: string }) {
  const t = {
    slate: "bg-slate-100 text-slate-700", green: "bg-brand-soft text-green-800", red: "bg-bad-soft text-red-700",
    amber: "bg-warn-soft text-amber-800", blue: "bg-accent-soft text-blue-800", violet: "bg-violet-100 text-violet-800", gold: "bg-gold-soft text-amber-900 ring-1 ring-gold/40",
  }[tone];
  return <span title={title} className={cx("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[13px] font-medium whitespace-nowrap", t)}>{children}</span>;
}

export function Card({ title, actions, children, className, pad = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx("bg-panel rounded-2xl border border-line shadow-[0_1px_3px_rgba(15,23,42,0.05)]", className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-line">
          <h2 className="font-semibold text-[16px] text-ink">{title}</h2>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
      )}
      <div className={pad ? "p-4" : ""}>{children}</div>
    </section>
  );
}

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/45 backdrop-blur-[2px] p-4 pt-[7vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" className={cx("bg-white rounded-2xl shadow-2xl w-full max-h-[86vh] flex flex-col", wide ? "max-w-4xl" : "max-w-xl")}>
        <header className="flex items-center justify-between px-5 py-3.5 border-b border-line">
          <h3 className="font-semibold text-[17px]">{title}</h3>
          <button aria-label="Kapat" onClick={onClose} className="p-1 rounded-md hover:bg-slate-100 cursor-pointer"><X className="size-5" /></button>
        </header>
        <div className="p-5 overflow-auto scroll-thin">{children}</div>
        {footer && <footer className="px-5 py-3 border-t border-line flex justify-end gap-2">{footer}</footer>}
      </div>
    </div>
  );
}

// ---- toast ----
type Toast = { id: number; tone: "ok" | "err"; text: string };
const ToastCtx = createContext<(tone: "ok" | "err", text: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((tone: "ok" | "err", text: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, tone, text }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === "err" ? 6000 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx("flex items-start gap-2 rounded-lg px-3.5 py-2.5 shadow-lg text-[14px] max-w-sm border",
            t.tone === "ok" ? "bg-white border-green-200 text-ink" : "bg-white border-red-200 text-ink")}>
            {t.tone === "ok" ? <CheckCircle2 className="size-4 text-brand mt-0.5 shrink-0" /> : <AlertTriangle className="size-4 text-bad mt-0.5 shrink-0" />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Türkçe ondalık (virgül) destekli sayı girişi. Odaktan çıkınca değeri bildirir. */
export function NumInput({ value, onChange, className, placeholder, disabled, suffix, cell, digits = 4, ariaLabel, live }:
  { value: number | null | undefined; onChange: (v: number | null) => void; className?: string; placeholder?: string; disabled?: boolean; suffix?: string; cell?: boolean; digits?: number; ariaLabel?: string; live?: boolean }) {
  const [txt, setTxt] = useState(fmtNum(value, digits));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setTxt(fmtNum(value, digits)); }, [value, digits]);
  return (
    <div className="relative">
      <input
        aria-label={ariaLabel}
        inputMode="decimal" disabled={disabled} placeholder={placeholder}
        className={cx(cell ? "cell-input" : "field", "num text-right", suffix && "pr-7", className)}
        value={txt}
        onFocus={(e) => { focused.current = true; e.target.select(); }}
        onChange={(e) => { setTxt(e.target.value); if (live) onChange(parseNum(e.target.value)); }}
        onBlur={() => { focused.current = false; const n = parseNum(txt); onChange(n); setTxt(fmtNum(n, digits)); }}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      />
      {suffix && <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted text-[13px] pointer-events-none select-none">{suffix}</span>}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[13px] font-medium text-ink-2 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[13px] text-muted mt-1">{hint}</span>}
    </label>
  );
}

export function Spinner({ label = "Yükleniyor…" }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 text-muted py-16"><Loader2 className="size-5 animate-spin" />{label}</div>;
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6 text-muted">
      {icon && <div className="mb-3 text-slate-400">{icon}</div>}
      <p className="font-medium text-ink-2">{title}</p>
      {children && <div className="mt-1 text-[14px] max-w-md">{children}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { id: T; label: ReactNode }[] }) {
  return (
    <div role="tablist" className="flex gap-1 border-b border-line">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={cx("px-3.5 py-2 text-[14px] font-medium border-b-2 -mb-px cursor-pointer transition-colors",
            value === t.id ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink-2")}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Stat({ label, value, tone, sub }: { label: string; value: ReactNode; tone?: "good" | "bad" | "warn"; sub?: ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-white px-3.5 py-3">
      <div className="text-[13px] text-muted">{label}</div>
      <div className={cx("num text-[19px] font-semibold mt-0.5", tone === "good" && "text-brand", tone === "bad" && "text-bad", tone === "warn" && "text-warn")}>{value}</div>
      {sub && <div className="text-[13px] text-muted mt-0.5">{sub}</div>}
    </div>
  );
}

export function SortTh<K extends string>({ k, label, sort, setSort, className }: { k: K; label: string; sort: { k: K; dir: 1 | -1 }; setSort: (s: { k: K; dir: 1 | -1 }) => void; className?: string }) {
  const active = sort.k === k;
  return (
    <th className={cx("cursor-pointer select-none hover:text-ink", className)} aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
      onClick={() => setSort({ k, dir: active ? (sort.dir === 1 ? -1 : 1) : 1 })}>
      {label}{active && <span className="ml-1">{sort.dir === 1 ? "▲" : "▼"}</span>}
    </th>
  );
}

/** Trendyol CDN görselini istenen boyutta ister (diğer adresler olduğu gibi). */
export function imgSrc(url: string, w: number, h: number): string {
  const m = url.match(/^https:\/\/cdn\.dsmcdn\.com\/(?:mnresize\/\d+\/\d+\/)?(.+)$/);
  return m ? `https://cdn.dsmcdn.com/mnresize/${w}/${h}/${m[1]}` : url;
}

export function ProductImage({ url, w, h, className, alt = "" }: { url: string | null | undefined; w: number; h: number; className?: string; alt?: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  if (!url || broken) {
    return <div className={cx("bg-slate-100 text-slate-300 flex items-center justify-center", className)}><ImageOff size={Math.min(w, h) / 3} /></div>;
  }
  return <img src={imgSrc(url, w * 2, h * 2)} alt={alt} loading="lazy" referrerPolicy="no-referrer"
    onError={() => setBroken(true)} className={cx("object-contain bg-white", className)} />;
}
