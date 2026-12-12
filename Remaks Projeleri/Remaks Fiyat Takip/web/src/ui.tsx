import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { BRAND_LABEL, brandOf, formatTl, MARKETPLACE_LABEL, marketplaceOf, storeLabel, type Store } from '../../server/domain.ts';
import type { Flag } from '../../server/catalog.ts';
import { highlightRanges } from './search.ts';

export { formatTl, storeLabel, marketplaceOf, brandOf };

// ---------- Para girişi ----------

/** "1.234,56" / "1234.56" / "1234" → kuruş. Boş ya da geçersizse null. */
export function parseTl(input: string): number | null {
  const s = input.trim().replace(/\s|₺|TL/gi, '');
  if (!s) return null;
  let normalized: string;
  if (s.includes(',')) normalized = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) normalized = s.replace(/\./g, '');
  else normalized = s;
  const n = Number(normalized);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

const tlPlain = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Kuruşu giriş kutusuna yazılacak metne çevirir (1.234,50). */
export const tlInput = (k: number | null | undefined) => (k == null ? '' : tlPlain.format(k / 100));

export const pct = (v: number | null | undefined, digits = 1) =>
  v == null ? '—' : `${v > 0 ? '+' : ''}${(v * 100).toLocaleString('tr-TR', { maximumFractionDigits: digits, minimumFractionDigits: 0 })}%`;

const dt = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
export const when = (ms: number | null | undefined) => (ms ? dt.format(ms) : '—');
export function ago(ms: number | null | undefined): string {
  if (!ms) return 'hiç';
  const min = Math.round((Date.now() - ms) / 60_000);
  if (min < 1) return 'az önce';
  if (min < 60) return `${min} dk önce`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} sa önce`;
  return `${Math.round(h / 24)} gün önce`;
}

// ---------- Mağaza logosu ----------

export function StoreLogo({ store, showName = true, short = false }: { store: Store; showName?: boolean; short?: boolean }) {
  const brand = brandOf(store);
  return (
    <span className="store-logo" title={storeLabel(store)}>
      <img src={`/logos/${store}.png`} alt="" width={24} height={24} loading="lazy" />
      {showName && <span className="nowrap">{short ? BRAND_LABEL[brand] : MARKETPLACE_LABEL[marketplaceOf(store)]}</span>}
      {showName && !short && brand !== 'remaks' && <span className="badge tone-gold">{BRAND_LABEL[brand]}</span>}
    </span>
  );
}

export const brandLetter = (store: Store) => BRAND_LABEL[brandOf(store)][0]!;
export const BRAND_LABEL_OF = (store: Store) => BRAND_LABEL[brandOf(store)];
export const marketplaceLabel = (store: Store) => MARKETPLACE_LABEL[marketplaceOf(store)];

// ---------- Bayraklar ----------

export const FLAG_META: Record<Flag, { label: string; tone: string; hint: string }> = {
  'buybox-kayip': { label: 'Buybox kaybı', tone: 'tone-bad', hint: 'En az bir pazaryerinde buybox başka satıcıda' },
  'fiyat-farki': { label: 'Fiyat farkı', tone: 'tone-warn', hint: 'Pazaryerleri arasında %10 üstü fiyat farkı' },
  'stok-farki': { label: 'Stok farkı', tone: 'tone-info', hint: 'Mağazalardaki ilanlarda stok adedi farklı' },
  'taban-alti': { label: 'Taban altı', tone: 'tone-bad', hint: 'Bir ilanın fiyatı taban fiyatın altında' },
  'tavan-ustu': { label: 'Tavan üstü', tone: 'tone-warn', hint: 'Bir ilanın fiyatı tavan fiyatın üstünde' },
  zarar: { label: 'Zarar', tone: 'tone-bad', hint: 'Komisyon sonrası tutar maliyetin altında' },
  'stok-yok': { label: 'Stok yok', tone: 'tone-neutral', hint: 'Hiçbir mağazada stok yok' },
  'tek-pazaryeri': { label: 'Tek pazaryeri', tone: 'tone-info', hint: 'Ürün yalnızca bir pazaryerinde satılıyor' },
  kilitli: { label: 'Kilitli', tone: 'tone-warn', hint: 'Pazaryeri ilanı kilitlemiş' },
};

export function FlagBadge({ flag }: { flag: Flag }) {
  const m = FLAG_META[flag];
  return (
    <span className={`badge ${m.tone}`} title={m.hint}>
      {m.label}
    </span>
  );
}

// ---------- Pencere ----------

export function Modal({ title, onClose, children, footer, wide = false }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const root = ref.current;
    (root?.querySelector<HTMLElement>('[data-autofocus]') ?? root?.querySelector<HTMLElement>('input, select, button:not(.icon-btn)'))?.focus();
    // Üst üste açık pencerelerde Esc yalnız en üsttekini kapatır (onay penceresi altındakini kapatmasın).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const open = document.querySelectorAll('.modal');
      if (open[open.length - 1] === ref.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="modal-layer" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="modal-title" ref={ref}>
        <div className="modal-head">
          <h2 id="modal-title">{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Kapat">
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Confirm({ title, message, confirmLabel, danger = false, onConfirm, onClose }: { title: string; message: ReactNode; confirmLabel: string; danger?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Vazgeç
          </button>
          <button type="button" className={danger ? 'btn btn-danger' : 'btn btn-primary'} data-autofocus onClick={onConfirm}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <div>{message}</div>
    </Modal>
  );
}

export function Notice({ tone, children }: { tone: 'warn' | 'bad' | 'info' | 'good'; children: ReactNode }) {
  const Icon = tone === 'bad' ? XCircle : tone === 'warn' ? AlertTriangle : tone === 'good' ? CheckCircle2 : Info;
  return (
    <div className={`notice tone-${tone}`} role={tone === 'bad' ? 'alert' : undefined}>
      <Icon size={18} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export const Spinner = ({ size = 18 }: { size?: number }) => <Loader2 size={size} className="spin" aria-hidden="true" />;

// ---------- Bildirimler ----------

interface Toast {
  id: number;
  text: string;
  error: boolean;
}
const ToastContext = createContext<(text: string, error?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, error = false) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, error }]);
    // Hata bildirimi kapatılana kadar durur; bilgi 5 saniyede kaybolur.
    if (!error) setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast${t.error ? ' is-error' : ''}`} role={t.error ? 'alert' : 'status'}>
            {t.error ? <XCircle size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
            <span>{t.text}</span>
            <button type="button" aria-label="Bildirimi kapat" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ---------- Küçük fiyat grafiği ----------

export function Sparkline({ points, label }: { points: Array<{ at: number; value: number | null }>; label: string }) {
  const data = points.filter((p): p is { at: number; value: number } => p.value !== null).sort((a, b) => a.at - b.at);
  if (data.length < 2) return <p className="hint">Grafik için yeterli kayıt yok.</p>;
  const w = 320;
  const h = 46;
  const xs = data.map((d) => d.at);
  const ys = data.map((d) => d.value);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const sx = (x: number) => (x1 === x0 ? w : ((x - x0) / (x1 - x0)) * (w - 8) + 4);
  const sy = (y: number) => (y1 === y0 ? h / 2 : h - 6 - ((y - y0) / (y1 - y0)) * (h - 12));
  // Fiyat basamak gibi değişir; çizgi yatay-dikey ilerler.
  let d = `M${sx(data[0]!.at)},${sy(data[0]!.value)}`;
  for (let i = 1; i < data.length; i++) d += ` H${sx(data[i]!.at)} V${sy(data[i]!.value)}`;
  d += ` H${w - 4}`;
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label={`${label}: ${formatTl(y0)} ile ${formatTl(y1)} arası`}>
      <path d={d} fill="none" stroke="var(--color-primary)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Tablo sayfalama: 25/50/100 satır; tercih tarayıcıda hatırlanır. */
export function usePageSize(key: string, initial = 50): [number, (n: number) => void] {
  const [size, setSize] = useState(() => {
    try {
      const v = Number(localStorage.getItem(key));
      return [25, 50, 100].includes(v) ? v : initial;
    } catch {
      return initial;
    }
  });
  return [
    size,
    (n: number) => {
      setSize(n);
      try {
        localStorage.setItem(key, String(n));
      } catch {
        // Tarayıcı saklamaya izin vermiyorsa tercih yalnızca bu oturumda geçerli.
      }
    },
  ];
}

export function Pager({ page, pages, total, size, onPage, onSize }: { page: number; pages: number; total: number; size: number; onPage: (p: number) => void; onSize: (n: number) => void }) {
  return (
    <div className="pager">
      <span className="muted small">
        {total.toLocaleString('tr-TR')} kayıt · sayfa {page + 1} / {Math.max(pages, 1)}
      </span>
      <div className="row">
        <label className="row small muted">
          Sayfada
          <select className="select input-sm" style={{ width: 84 }} value={size} onChange={(e) => onSize(Number(e.target.value))}>
            {[25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => onPage(page - 1)}>
          Önceki
        </button>
        <button type="button" className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>
          Sonraki
        </button>
      </div>
    </div>
  );
}

/** Aranan kelimeleri metinde işaretler (konumlar Türkçe harf katlamasından sonra da aynıdır). */
export function Highlight({ text, terms }: { text: string; terms: string[] }) {
  const ranges = highlightRanges(text, terms);
  if (!ranges.length) return <>{text}</>;
  const chars = [...text];
  const out: ReactNode[] = [];
  let at = 0;
  for (const [a, b] of ranges) {
    if (a > at) out.push(chars.slice(at, a).join(''));
    out.push(<mark key={a}>{chars.slice(a, b).join('')}</mark>);
    at = b;
  }
  if (at < chars.length) out.push(chars.slice(at).join(''));
  return <>{out}</>;
}
