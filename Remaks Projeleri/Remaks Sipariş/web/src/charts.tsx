import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { niceTicks } from './reportView.ts';

export interface Column {
  key: string;
  /** Eksendeki kısa ad. */
  label: string;
  value: number;
  /** İpucunda gösterilen satırlar; ilki başlıktır. */
  tooltip: ReactNode;
}

function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    observer.observe(element);
    setWidth(Math.floor(element.getBoundingClientRect().width));
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** Üstü 4px yuvarlak, tabanı düz sütun. */
function columnPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * Tek seriden oluşan sütun grafiği. Fareyle ya da ok tuşlarıyla bir sütun seçilince ipucu açılır.
 * En yüksek sütunun değeri üstüne yazılır; diğer değerler eksenden ve ipucundan okunur.
 */
export function ColumnChart({
  columns,
  formatAxis,
  formatValue,
  ariaLabel,
  height = 260,
}: {
  columns: Column[];
  formatAxis: (value: number) => string;
  formatValue: (value: number) => string;
  ariaLabel: string;
  height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const max = Math.max(0, ...columns.map((c) => c.value));
  const ticks = niceTicks(max);
  const top = ticks.at(-1)!;
  const tickLabels = ticks.map(formatAxis);
  const padLeft = Math.max(...tickLabels.map((t) => t.length)) * 7.5 + 14;
  const padTop = 22;
  const padBottom = 30;
  const plotWidth = Math.max(0, width - padLeft - 4);
  const plotHeight = height - padTop - padBottom;
  const band = columns.length > 0 ? plotWidth / columns.length : 0;
  const barWidth = Math.max(2, Math.min(24, band - 2, band * 0.72));
  // Etiketler üst üste binmesin: en uzun etiketin genişliği kadar yer ayrılır.
  const labelWidth = Math.max(...columns.map((c) => c.label.length), 1) * 7.5 + 12;
  const labelEvery = Math.max(1, Math.ceil(columns.length / Math.max(1, Math.floor(plotWidth / labelWidth))));
  const maxIndex = columns.findIndex((c) => c.value === max && max > 0);
  const y = (value: number) => padTop + plotHeight - (value / top) * plotHeight;

  const onKey = (event: KeyboardEvent) => {
    if (columns.length === 0) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const step = event.key === 'ArrowRight' ? 1 : -1;
      setActive((current) => Math.min(columns.length - 1, Math.max(0, (current ?? (step > 0 ? -1 : columns.length)) + step)));
    } else if (event.key === 'Escape') setActive(null);
  };

  const activeColumn = active === null ? null : columns[active];
  const tipLeft = active === null ? 0 : padLeft + band * active + band / 2;

  return (
    <div
      ref={ref}
      className="chart"
      tabIndex={0}
      role="group"
      aria-label={`${ariaLabel}. Sütunlar arasında sol ve sağ ok tuşlarıyla gezinin.`}
      onKeyDown={onKey}
      onBlur={() => setActive(null)}
      onMouseLeave={() => setActive(null)}
    >
      {width > 0 && (
        <svg width={width} height={height} aria-hidden="true">
          {ticks.map((tick, i) => (
            <g key={tick}>
              <line x1={padLeft} x2={width} y1={y(tick)} y2={y(tick)} className="chart-grid" />
              <text x={padLeft - 8} y={y(tick)} className="chart-axis" textAnchor="end" dominantBaseline="middle">
                {tickLabels[i]}
              </text>
            </g>
          ))}
          {columns.map((column, i) => {
            const x = padLeft + band * i + (band - barWidth) / 2;
            const barTop = y(column.value);
            return (
              <g key={column.key}>
                <path d={columnPath(x, barTop, barWidth, padTop + plotHeight - barTop)} className={`chart-bar ${active === i ? 'is-active' : ''}`} />
                {i % labelEvery === 0 && (
                  <text x={x + barWidth / 2} y={height - 10} className="chart-axis" textAnchor="middle">
                    {column.label}
                  </text>
                )}
                {i === maxIndex && active === null && (
                  <text x={x + barWidth / 2} y={barTop - 7} className="chart-peak" textAnchor="middle">
                    {formatValue(column.value)}
                  </text>
                )}
                <rect
                  x={padLeft + band * i}
                  y={padTop}
                  width={band}
                  height={plotHeight}
                  fill="transparent"
                  onMouseEnter={() => setActive(i)}
                />
              </g>
            );
          })}
        </svg>
      )}
      {activeColumn && (
        <div
          className="chart-tip"
          role="status"
          style={{ left: Math.min(Math.max(tipLeft, 110), Math.max(110, width - 110)), top: Math.max(0, y(activeColumn.value) - 12) }}
        >
          {activeColumn.tooltip}
        </div>
      )}
    </div>
  );
}

/** Bir bütün içindeki pay: ince, uçları yuvarlak çubuk. */
export function ShareBar({ part, whole, label }: { part: number; whole: number; label: string }) {
  const ratio = whole > 0 ? Math.min(1, part / whole) : 0;
  return (
    <span className="share-bar" role="img" aria-label={label}>
      <span style={{ width: `${ratio * 100}%` }} />
    </span>
  );
}
