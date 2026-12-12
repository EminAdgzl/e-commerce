import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState, type MouseEvent } from 'react';

/**
 * Metni panoya kopyalayan küçük simge düğmesi (sipariş numarası yanında). Tıklanınca kısa süre onay işareti
 * gösterir; satıra tıklamayı (seçme, açma) tetiklemez.
 */
export function CopyButton({ text, label = 'Kopyala' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const copy = async (event: MouseEvent) => {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Pano izni yoksa eski yöntem denenir.
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  };

  return (
    <button
      type="button"
      className={`copy-btn ${copied ? 'is-copied' : ''}`}
      onClick={(e) => void copy(e)}
      title={copied ? 'Kopyalandı' : `${label}: ${text}`}
      aria-label={copied ? 'Kopyalandı' : `${label}: ${text}`}
    >
      {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
    </button>
  );
}

/** Sipariş numarası ve yanında kopyala düğmesi. */
export function OrderNo({ value, className }: { value: string; className?: string }) {
  return (
    <span className={`order-no ${className ?? ''}`}>
      <span className="code">{value}</span>
      <CopyButton text={value} label="Sipariş numarasını kopyala" />
    </span>
  );
}
