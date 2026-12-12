import type { BaseMarketplace, Marketplace, ProductionGroup, Store } from '../../server/domain.ts';
import type { Coverage, Granularity, ProductionRow, SeriesPoint } from '../../server/reports.ts';
import { addDays, dayKeyOf, dayStartMs } from '../../server/reports.ts';
import { MARKETPLACE_NAME } from './view.ts';

export { addDays, dayKeyOf };

/* Dönem seçimi */

export type PresetKey = 'bugun' | 'dun' | 'hafta' | 'ay30' | 'buay' | 'gecenay' | 'ay90' | 'ozel';

export const PRESETS: { key: PresetKey; label: string }[] = [
  { key: 'bugun', label: 'Bugün' },
  { key: 'dun', label: 'Dün' },
  { key: 'hafta', label: 'Son 7 gün' },
  { key: 'ay30', label: 'Son 30 gün' },
  { key: 'buay', label: 'Bu ay' },
  { key: 'gecenay', label: 'Geçen ay' },
  { key: 'ay90', label: 'Son 3 ay' },
  { key: 'ozel', label: 'Tarih seç' },
];

export function presetRange(key: Exclude<PresetKey, 'ozel'>, today: string): { from: string; to: string } {
  switch (key) {
    case 'bugun':
      return { from: today, to: today };
    case 'dun':
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case 'hafta':
      return { from: addDays(today, -6), to: today };
    case 'ay30':
      return { from: addDays(today, -29), to: today };
    case 'buay':
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case 'gecenay': {
      const lastOfPrev = addDays(`${today.slice(0, 7)}-01`, -1);
      return { from: `${lastOfPrev.slice(0, 7)}-01`, to: lastOfPrev };
    }
    case 'ay90':
      return { from: addDays(today, -89), to: today };
  }
}

export interface ReportFilters {
  preset: PresetKey;
  from: string;
  to: string;
  market: BaseMarketplace | null;
  store: Store | null;
  category: ProductionGroup | null;
}

export const GRANULARITY_LABEL: Record<Granularity, string> = { day: 'Günlük', week: 'Haftalık', month: 'Aylık' };

/* Biçimlendirme */

const TZ = 'Europe/Istanbul';
const moneyFormat = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 });
const compactFormat = new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 });
const numberFormat = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const decimalFormat = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1, minimumFractionDigits: 0 });
const percentFormat = new Intl.NumberFormat('tr-TR', { style: 'percent', maximumFractionDigits: 0 });
const shortDate = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, day: 'numeric', month: 'short' });
const longDate = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' });
const dayMonth = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, day: 'numeric', month: 'long' });
const monthYear = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, month: 'long', year: 'numeric' });
const weekdayLong = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });

export const formatMoney = (kurus: number) => moneyFormat.format(Math.round(kurus / 100));
export const formatMoneyCompact = (kurus: number) => `₺${compactFormat.format(kurus / 100)}`;
/** Eksen: 10.000'in altı tam yazılır; "1,5 B" gibi kısaltma yalnızca büyük değerlerde. */
export const formatAxisCount = (n: number) => (n < 10_000 ? numberFormat.format(n) : compactFormat.format(n));
export const formatAxisMoney = (kurus: number) => (kurus < 1_000_000 ? moneyFormat.format(kurus / 100) : formatMoneyCompact(kurus));
export const formatCount = (n: number) => numberFormat.format(n);
export const formatDecimal = (n: number) => decimalFormat.format(n);
export const formatShare = (part: number, whole: number) => (whole > 0 ? percentFormat.format(part / whole) : '%0');

const noon = (day: string) => dayStartMs(day) + 12 * 3_600_000;

export const formatDay = (day: string) => shortDate.format(noon(day));
export const formatDayLong = (day: string) => longDate.format(noon(day));
export const formatWeekdayDay = (day: string) => weekdayLong.format(noon(day));

/** "3 – 9 Kasım 2026" ya da "28 Ekim – 3 Kasım 2026"; tek gün ise yalnızca o gün. */
export function formatRange(from: string, to: string): string {
  if (from === to) return formatDayLong(from);
  if (from.slice(0, 4) !== to.slice(0, 4)) return `${formatDayLong(from)} – ${formatDayLong(to)}`;
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))} – ${formatDayLong(to)}`;
  return `${dayMonth.format(noon(from))} – ${formatDayLong(to)}`;
}

/** Grafikte çubuğun altındaki kısa ad. */
export function bucketLabel(point: SeriesPoint, granularity: Granularity): string {
  if (granularity === 'month') {
    const label = monthYear.format(noon(point.start));
    return label.charAt(0).toLocaleUpperCase('tr') + label.slice(1, 3);
  }
  return formatDay(point.start);
}

/** İpucundaki uzun ad. */
export function bucketTitle(point: SeriesPoint, granularity: Granularity): string {
  if (granularity === 'day') return formatWeekdayDay(point.start);
  if (granularity === 'month') {
    const label = monthYear.format(noon(point.start));
    return label.charAt(0).toLocaleUpperCase('tr') + label.slice(1);
  }
  return formatRange(point.start, point.end);
}

export const WEEKDAY_LABELS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
export const WEEKDAY_NAMES = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];

/* Değişim */

export interface Change {
  direction: 'up' | 'down' | 'flat' | 'new' | 'none';
  text: string;
}

/** Önceki döneme göre değişim. Önceki dönem 0 ise yüzde verilmez. */
export function change(current: number, previous: number): Change {
  if (previous === 0) return current === 0 ? { direction: 'none', text: 'Değişim yok' } : { direction: 'new', text: 'Önceki dönemde yoktu' };
  const ratio = (current - previous) / previous;
  if (Math.abs(ratio) < 0.005) return { direction: 'flat', text: 'Aynı' };
  return { direction: ratio > 0 ? 'up' : 'down', text: percentFormat.format(Math.abs(ratio)) };
}

/* Kapsam */

/** Seçilen aralığın başından sonra başlayan veriler: rapor bu mağazalar için eksik olabilir. */
export function coverageGaps(coverage: Coverage[], from: string): Coverage[] {
  const start = dayStartMs(from);
  // Geçmişi henüz çekilmekte olanlar ayrı bildirilir; çekim bitince bu listeden çıkarlar.
  return coverage.filter((c) => c.history !== 'running' && c.history !== 'none' && (c.since === null || c.since > start));
}

export const coverageText = (c: Coverage) =>
  c.since === null ? `${MARKETPLACE_NAME[c.marketplace]} (henüz veri yok)` : `${MARKETPLACE_NAME[c.marketplace]} (${dayMonth.format(c.since)} öncesi yok)`;

export const historyRunning = (coverage: Coverage[]): Marketplace[] =>
  coverage.filter((c) => c.history === 'running' || c.history === 'none').map((c) => c.marketplace);

/* Üretim */

export type Horizon = 1 | 3 | 7;
export const HORIZONS: { days: Horizon; label: string }[] = [
  { days: 1, label: 'Günlük' },
  { days: 3, label: '3 günlük' },
  { days: 7, label: 'Haftalık' },
];

/** İşlemdeki sipariş toplanmaya başlamıştır; ürünü zaten üretilmişse plandan çıkarılabilir. */
export const openQty = (row: ProductionRow, withProcessing = true) => row.approvalQty + (withProcessing ? row.processingQty : 0);

/** Beklenen satış yuvarlanır: yavaş satan her ürün için her gün bir adet üretilmesin. */
export const expectedSales = (row: ProductionRow, days: number) => row.avgDaily * days;

/** Üretilecek = açık sipariş + beklenen satış − eldeki stok; en az 0. */
export function productionNeed(row: ProductionRow, days: number, withProcessing = true): number {
  return Math.max(0, openQty(row, withProcessing) + Math.round(expectedSales(row, days)) - (row.stock ?? 0));
}

/** Son 7 gün dayanak ortalamasından %20'den fazla saparsa hızlanıyor ya da yavaşlıyor sayılır. */
export function trendOf(row: ProductionRow): 'up' | 'down' | 'flat' {
  if (row.avgDaily === 0) return row.recentAvgDaily > 0 ? 'up' : 'flat';
  const ratio = row.recentAvgDaily / row.avgDaily;
  if (ratio > 1.2) return 'up';
  return ratio < 0.8 ? 'down' : 'flat';
}

/** Eksen için 0'dan başlayan yuvarlak aralıklar. */
export function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? 10 * power;
  const ticks: number[] = [];
  for (let v = 0; v < max + step * 0.0001; v += step) ticks.push(v);
  if (ticks.at(-1)! < max) ticks.push(ticks.at(-1)! + step);
  return ticks;
}
