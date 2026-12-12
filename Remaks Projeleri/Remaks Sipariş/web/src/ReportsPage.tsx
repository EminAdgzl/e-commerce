import { ArrowDownRight, ArrowUpRight, ChevronRight, FileSpreadsheet, FileText, History, Info, ListChecks, Minus, Search } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { baseMarketplace, MARKETPLACES, storeOf, type BaseMarketplace, type Marketplace, type Store } from '../../server/domain.ts';
import type { Granularity, ProductRow, SalesReport } from '../../server/reports.ts';
import { Logo } from './App.tsx';
import { FilterPanel, FilterRow } from './FilterPanel.tsx';
import { GroupFilter } from './GroupFilter.tsx';
import { ColumnChart, ShareBar, type Column } from './charts.tsx';
import {
  bucketLabel,
  bucketTitle,
  change,
  coverageGaps,
  coverageText,
  dayKeyOf,
  formatCount,
  formatAxisCount,
  formatAxisMoney,
  formatMoney,
  formatMoneyCompact,
  formatRange,
  formatShare,
  GRANULARITY_LABEL,
  historyRunning,
  presetRange,
  PRESETS,
  WEEKDAY_LABELS,
  WEEKDAY_NAMES,
  type Change,
  type PresetKey,
  type ReportFilters,
} from './reportView.ts';
import { BASE_NAME, GROUP_LABEL, MARKETPLACE_NAME, STORE_LABEL } from './view.ts';
import { ListNote } from './Workflow.tsx';

type Metric = 'qty' | 'revenue';

const BASES: BaseMarketplace[] = [...new Set(MARKETPLACES.map(baseMarketplace))];
const STORES: Store[] = ['remaks', 'modaks', 'violet'];
const PAGE_ROWS = 25;
const POLL_HISTORY_MS = 30_000;

export function ChangeBadge({ value, compact = false }: { value: Change; compact?: boolean }) {
  if (value.direction === 'none') return <span className="delta delta-flat">{compact ? '–' : value.text}</span>;
  if (value.direction === 'new') return <span className="delta delta-new">{compact ? 'Yeni' : value.text}</span>;
  const Icon = value.direction === 'up' ? ArrowUpRight : value.direction === 'down' ? ArrowDownRight : Minus;
  const word = value.direction === 'up' ? 'artış' : value.direction === 'down' ? 'düşüş' : '';
  return (
    <span className={`delta delta-${value.direction}`}>
      <Icon size={16} aria-hidden="true" />
      {value.text}
      {!compact && word && <span className="visually-hidden"> {word}</span>}
    </span>
  );
}

function Kpi({ label, value, delta, foot }: { label: string; value: string; delta: Change; foot: string }) {
  return (
    <div className="kpi">
      <p className="kpi-label">{label}</p>
      <p className="kpi-value">{value}</p>
      <p className="kpi-meta">
        <ChangeBadge value={delta} />
        {delta.direction !== 'none' && delta.direction !== 'new' && <span className="kpi-vs">önceki döneme göre</span>}
      </p>
      <p className="kpi-foot">{foot}</p>
    </div>
  );
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { key: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" aria-pressed={value === o.key} onClick={() => onChange(o.key)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const metricValue = (metric: Metric, qty: number, revenueKurus: number) => (metric === 'qty' ? qty : revenueKurus);

export function ReportsPage() {
  const today = dayKeyOf(Date.now());
  const [filters, setFilters] = useState<ReportFilters>(() => ({ preset: 'ay30', ...presetRange('ay30', today), market: null, store: null, category: null }));
  const [group, setGroup] = useState<Granularity | null>(null);
  const [metric, setMetric] = useState<Metric>('qty');
  const [report, setReport] = useState<SalesReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [showTable, setShowTable] = useState(false);
  const [exporting, setExporting] = useState<'excel' | 'pdf' | 'audit' | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ from: filters.from, to: filters.to });
    if (filters.market) params.set('market', filters.market);
    if (filters.store) params.set('store', filters.store);
    if (filters.category) params.set('category', filters.category);
    if (group) params.set('group', group);
    setLoading(true);
    fetch(`/api/reports/sales?${params}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
        setReport(body as SalesReport);
        setError(null);
      })
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setError(`Rapor alınamadı: ${e.message}`);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [filters, group, tick]);

  const pending = report ? historyRunning(report.coverage) : [];
  // Eski siparişler çekilirken rapor kendiliğinden tamamlansın.
  useEffect(() => {
    if (pending.length === 0) return;
    const timer = setTimeout(() => setTick((t) => t + 1), POLL_HISTORY_MS);
    return () => clearTimeout(timer);
  }, [pending.length, report]);

  const choosePreset = (preset: PresetKey) => {
    setGroup(null);
    setFilters((f) => (preset === 'ozel' ? { ...f, preset } : { ...f, preset, ...presetRange(preset, today) }));
  };
  const setDate = (field: 'from' | 'to', value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    setGroup(null);
    setFilters((f) => {
      const next = { ...f, preset: 'ozel' as const, [field]: value };
      return next.from > next.to ? (field === 'from' ? { ...next, to: value } : { ...next, from: value }) : next;
    });
  };

  const exportFile = async (kind: 'excel' | 'pdf') => {
    if (!report) return;
    setExporting(kind);
    try {
      const { downloadReportExcel, downloadReportPdf } = await import('./export/reports.ts');
      const scope = scopeText(filters);
      if (kind === 'excel') await downloadReportExcel(report, scope);
      else await downloadReportPdf(report, scope);
    } catch (e) {
      console.error(e);
      setError(`${kind === 'excel' ? 'Excel' : 'PDF'} dosyası oluşturulamadı. Sayfayı yenileyip tekrar deneyin.`);
    } finally {
      setExporting(null);
    }
  };

  const exportAudit = async () => {
    setExporting('audit');
    try {
      const response = await fetch('/api/reports/sku-audit');
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
      const { downloadSkuAudit } = await import('./export/skuAudit.ts');
      await downloadSkuAudit(body);
    } catch (e) {
      console.error(e);
      setError('Stok kodu kontrol dosyası oluşturulamadı. Sayfayı yenileyip tekrar deneyin.');
    } finally {
      setExporting(null);
    }
  };

  const gaps = report ? coverageGaps(report.coverage, report.prevFrom) : [];

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Satış raporu</h1>
          {report && (
            <p className="page-sub">
              {formatRange(report.from, report.to)}, önceki {report.days === 1 ? 'günle' : `${report.days} günle`} ({formatRange(report.prevFrom, report.prevTo)}) karşılaştırılıyor
            </p>
          )}
        </div>
        <div className="actions">
          <button type="button" className="btn" disabled={!report || exporting !== null} onClick={() => void exportFile('excel')}>
            <FileSpreadsheet size={18} aria-hidden="true" />
            {exporting === 'excel' ? 'Hazırlanıyor' : 'Excel indir'}
          </button>
          <button type="button" className="btn" disabled={!report || exporting !== null} onClick={() => void exportFile('pdf')}>
            <FileText size={18} aria-hidden="true" />
            {exporting === 'pdf' ? 'Hazırlanıyor' : 'PDF indir'}
          </button>
          <button
            type="button"
            className="btn"
            disabled={exporting !== null}
            onClick={() => void exportAudit()}
            title="Aynı stok koduyla farklı ad, aynı adla farklı stok kodu ve eksik kodlar"
          >
            <ListChecks size={18} aria-hidden="true" />
            {exporting === 'audit' ? 'Hazırlanıyor' : 'Stok kodu kontrolü (Excel)'}
          </button>
        </div>
      </header>

      <FilterPanel label="Rapor filtreleri">
        <FilterRow label="Dönem">
          <Segmented label="Dönem" value={filters.preset} options={PRESETS} onChange={choosePreset} />
          {filters.preset === 'ozel' && (
            <div className="date-range">
              <label className="inline-field">
                Başlangıç
                <input type="date" value={filters.from} max={today} onChange={(e) => setDate('from', e.target.value)} />
              </label>
              <label className="inline-field">
                Bitiş
                <input type="date" value={filters.to} max={today} onChange={(e) => setDate('to', e.target.value)} />
              </label>
            </div>
          )}
        </FilterRow>
        <FilterRow label="Pazaryeri">
          <label className="inline-field">
            <span className="visually-hidden">Pazaryeri</span>
            <select value={filters.market ?? ''} onChange={(e) => setFilters((f) => ({ ...f, market: (e.target.value || null) as BaseMarketplace | null }))}>
              <option value="">Tüm pazaryerleri</option>
              {BASES.map((b) => (
                <option key={b} value={b}>{BASE_NAME[b]}</option>
              ))}
            </select>
          </label>
          <label className="inline-field">
            Mağaza
            <select value={filters.store ?? ''} onChange={(e) => setFilters((f) => ({ ...f, store: (e.target.value || null) as Store | null }))}>
              <option value="">Tümü</option>
              {STORES.map((s) => (
                <option key={s} value={s}>{STORE_LABEL[s]}</option>
              ))}
            </select>
          </label>
        </FilterRow>
        <FilterRow label="Üretim grubu">
          <GroupFilter value={filters.category} onChange={(category) => setFilters((f) => ({ ...f, category }))} />
        </FilterRow>
      </FilterPanel>

      {error && <p className="banner banner-error" role="alert">{error}</p>}
      {pending.length > 0 && (
        <p className="banner banner-info">
          <History size={18} aria-hidden="true" />
          <span>
            Eski siparişler arka planda çekiliyor: {pending.map((m) => MARKETPLACE_NAME[m]).join(', ')}. Rapor her 30 saniyede kendiliğinden güncellenir.
          </span>
        </p>
      )}
      {gaps.length > 0 && (
        <ListNote icon={<Info size={18} aria-hidden="true" />} text={`Seçilen dönemin başı ${gaps.length} mağaza için panelde yok; rakamlar eksik olabilir.`} items={gaps.map(coverageText)} />
      )}

      {!report && !error && <p className="loading-note">Rapor hazırlanıyor…</p>}

      {report && (
        <div className={`report ${loading ? 'is-loading' : ''}`} aria-busy={loading}>
          <section className="kpis" aria-label="Özet">
            <Kpi
              label="Net satış adedi"
              value={formatCount(report.totals.qty)}
              delta={change(report.totals.qty, report.previous.qty)}
              foot={`Brüt ${formatCount(report.totals.qty + report.totals.cancelQty + report.totals.returnQty)} − iptal ${formatCount(report.totals.cancelQty)} − iade ${formatCount(report.totals.returnQty)} adet`}
            />
            <Kpi
              label="Net ciro"
              value={formatMoney(report.totals.revenueKurus)}
              delta={change(report.totals.revenueKurus, report.previous.revenueKurus)}
              foot={report.totals.unpricedQty > 0 ? `Fiyatı gelmeyen ${formatCount(report.totals.unpricedQty)} adet ciroya eklenemedi` : 'KDV dahil, kargo hariç, indirimler düşülmüş'}
            />
            <Kpi
              label="Sipariş"
              value={formatCount(report.totals.orders)}
              delta={change(report.totals.orders, report.previous.orders)}
              foot={`${formatCount(report.totals.products)} farklı ürün satıldı`}
            />
            <Kpi
              label="Ortalama sipariş tutarı"
              value={report.totals.orders > 0 ? formatMoney(report.totals.revenueKurus / report.totals.orders) : '–'}
              delta={change(
                report.totals.orders > 0 ? report.totals.revenueKurus / report.totals.orders : 0,
                report.previous.orders > 0 ? report.previous.revenueKurus / report.previous.orders : 0,
              )}
              foot="Sipariş başına ciro"
            />
          </section>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">{GRANULARITY_LABEL[report.granularity]} satışlar</h2>
              <div className="card-tools">
                <Segmented label="Gösterilen değer" value={metric} options={[{ key: 'qty', label: 'Adet' }, { key: 'revenue', label: 'Ciro' }]} onChange={setMetric} />
                <Segmented
                  label="Gruplama"
                  value={report.granularity}
                  options={(['day', 'week', 'month'] as Granularity[])
                    .filter((g) => g !== 'day' || report.days <= 186)
                    .map((g) => ({ key: g, label: GRANULARITY_LABEL[g] }))}
                  onChange={setGroup}
                />
              </div>
            </div>
            <SeriesChart report={report} metric={metric} />
            <button type="button" className="link-btn" onClick={() => setShowTable((s) => !s)} aria-expanded={showTable}>
              {showTable ? 'Tabloyu gizle' : 'Tablo olarak göster'}
            </button>
            {showTable && <SeriesTable report={report} />}
          </section>

          <div className="two-col">
            <MarketsCard report={report} metric={metric} />
            <WeekdayCard report={report} metric={metric} />
          </div>

          <ProductsCard report={report} />
        </div>
      )}
    </>
  );
}

function scopeText(filters: ReportFilters): string {
  const parts = [
    `Pazaryeri: ${filters.market ? BASE_NAME[filters.market] : 'Tümü'}`,
    `Mağaza: ${filters.store ? STORE_LABEL[filters.store] : 'Tümü'}`,
    `Üretim grubu: ${filters.category ? GROUP_LABEL[filters.category] : 'Tümü'}`,
  ];
  return parts.join(', ');
}

function SeriesChart({ report, metric }: { report: SalesReport; metric: Metric }) {
  const columns: Column[] = report.series.map((point) => ({
    key: point.key,
    label: bucketLabel(point, report.granularity),
    value: metricValue(metric, point.qty, point.revenueKurus),
    tooltip: (
      <>
        <strong>{bucketTitle(point, report.granularity)}</strong>
        <span>{formatCount(point.qty)} adet</span>
        <span>{formatMoney(point.revenueKurus)}</span>
        <span>{formatCount(point.orders)} sipariş</span>
      </>
    ),
  }));
  return (
    <ColumnChart
      columns={columns}
      formatAxis={metric === 'qty' ? formatAxisCount : formatAxisMoney}
      formatValue={metric === 'qty' ? (v) => `${formatCount(v)} adet` : formatMoney}
      ariaLabel={`${GRANULARITY_LABEL[report.granularity]} satış ${metric === 'qty' ? 'adedi' : 'cirosu'} grafiği`}
    />
  );
}

function SeriesTable({ report }: { report: SalesReport }) {
  return (
    <div className="table-wrap series-table">
      <table className="plain">
        <thead>
          <tr>
            <th scope="col">Dönem</th>
            <th scope="col" className="num">Adet</th>
            <th scope="col" className="num">Ciro</th>
            <th scope="col" className="num">Sipariş</th>
          </tr>
        </thead>
        <tbody>
          {report.series.map((p) => (
            <tr key={p.key}>
              <td>{bucketTitle(p, report.granularity)}</td>
              <td className="num">{formatCount(p.qty)}</td>
              <td className="num">{formatMoney(p.revenueKurus)}</td>
              <td className="num">{formatCount(p.orders)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MarketsCard({ report, metric }: { report: SalesReport; metric: Metric }) {
  const total = metric === 'qty' ? report.totals.qty : report.totals.revenueKurus;
  // Satışı olmayan mağaza listeyi uzatmasın.
  const rows = report.markets.filter((m) => m.qty > 0 || m.prevQty > 0).sort((a, b) => metricValue(metric, b.qty, b.revenueKurus) - metricValue(metric, a.qty, a.revenueKurus));
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Pazaryerlerine göre</h2>
      </div>
      {rows.length === 0 ? (
        <p className="empty-note">Bu dönemde satış yok.</p>
      ) : (
        <ul className="market-rows">
          {rows.map((row) => {
            const value = metricValue(metric, row.qty, row.revenueKurus);
            return (
              <li key={row.marketplace}>
                <Logo code={row.marketplace} name="" size={32} />
                <div className="mr-main">
                  <div className="mr-line">
                    <span className="mr-name">{MARKETPLACE_NAME[row.marketplace]}</span>
                    <span className="mr-value">{metric === 'qty' ? `${formatCount(row.qty)} adet` : formatMoney(row.revenueKurus)}</span>
                  </div>
                  <ShareBar part={value} whole={total} label={`Pay ${formatShare(value, total)}`} />
                  <div className="mr-line mr-sub">
                    <span>
                      {formatShare(value, total)} pay, {metric === 'qty' ? formatMoney(row.revenueKurus) : `${formatCount(row.qty)} adet`}, {formatCount(row.orders)} sipariş
                    </span>
                    <ChangeBadge value={change(value, metricValue(metric, row.prevQty, row.prevRevenueKurus))} compact />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function WeekdayCard({ report, metric }: { report: SalesReport; metric: Metric }) {
  const columns: Column[] = report.weekdays.map((w) => {
    const total = metricValue(metric, w.qty, w.revenueKurus);
    const average = w.days > 0 ? total / w.days : 0;
    return {
      key: String(w.weekday),
      label: WEEKDAY_LABELS[w.weekday]!,
      value: average,
      tooltip: (
        <>
          <strong>{WEEKDAY_NAMES[w.weekday]}</strong>
          <span>Ortalama {metric === 'qty' ? `${formatCount(Math.round(average))} adet` : formatMoney(average)}</span>
          <span>
            {w.days} günde toplam {metric === 'qty' ? `${formatCount(w.qty)} adet` : formatMoney(w.revenueKurus)}
          </span>
        </>
      ),
    };
  });
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Haftanın günlerine göre</h2>
        <p className="card-note">Bir günün ortalama {metric === 'qty' ? 'satış adedi' : 'cirosu'}</p>
      </div>
      <ColumnChart
        columns={columns}
        height={230}
        formatAxis={metric === 'qty' ? formatAxisCount : formatAxisMoney}
        formatValue={metric === 'qty' ? (v) => formatCount(Math.round(v)) : formatMoneyCompact}
        ariaLabel="Haftanın günlerine göre ortalama satış grafiği"
      />
    </section>
  );
}

function ProductsCard({ report }: { report: SalesReport }) {
  const [sort, setSort] = useState<Metric>('qty');
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const rows = useMemo(() => {
    const wanted = query.trim().toLocaleLowerCase('tr');
    const list = report.products.filter((p) => p.qty > 0 || p.cancelQty > 0 || p.returnQty > 0);
    const filtered = wanted ? list.filter((p) => `${p.sku} ${p.productName}`.toLocaleLowerCase('tr').includes(wanted)) : list;
    return [...filtered].sort((a, b) => (sort === 'qty' ? b.qty - a.qty || b.revenueKurus - a.revenueKurus : b.revenueKurus - a.revenueKurus || b.qty - a.qty));
  }, [report, sort, query]);
  const ranks = useMemo(() => {
    const sorted = [...report.products].filter((p) => p.qty > 0).sort((a, b) => (sort === 'qty' ? b.qty - a.qty : b.revenueKurus - a.revenueKurus));
    return new Map(sorted.map((p, i) => [p.sku, i + 1]));
  }, [report, sort]);
  const visible = showAll ? rows : rows.slice(0, PAGE_ROWS);
  const total = sort === 'qty' ? report.totals.qty : report.totals.revenueKurus;

  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">En çok satan ürünler</h2>
        <div className="card-tools">
          <label className="search search-sm">
            <Search size={18} aria-hidden="true" />
            <span className="visually-hidden">Ürün ara</span>
            <input type="search" placeholder="Stok kodu ya da ürün ara" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <Segmented label="Sıralama" value={sort} options={[{ key: 'qty', label: 'Adede göre' }, { key: 'revenue', label: 'Ciroya göre' }]} onChange={setSort} />
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="empty-note">{query ? 'Aramaya uyan ürün yok.' : 'Bu dönemde satış yok.'}</p>
      ) : (
        <div className="table-wrap">
          <table className="rank-table">
            <thead>
              <tr>
                <th scope="col" className="col-rank">Sıra</th>
                <th scope="col">Ürün</th>
                <th scope="col" className="num">Adet</th>
                <th scope="col" className="num">Ciro</th>
                <th scope="col" className="col-share">Pay</th>
                <th scope="col" className="num">Önceki döneme göre</th>
                <th scope="col">Pazaryerleri</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => {
                const isOpen = open === p.sku;
                const value = sort === 'qty' ? p.qty : p.revenueKurus;
                return (
                  <Fragment key={p.sku}>
                    <tr className={`row ${isOpen ? 'row-open' : ''}`} onClick={() => setOpen(isOpen ? null : p.sku)}>
                      <td className="col-rank">{ranks.get(p.sku) ?? '–'}</td>
                      <td>
                        <button type="button" className="row-toggle" aria-expanded={isOpen} onClick={(e) => { e.stopPropagation(); setOpen(isOpen ? null : p.sku); }}>
                          <ChevronRight size={18} className="chevron" aria-hidden="true" />
                          <span className="sku">{p.sku === 'KODSUZ' ? 'Stok kodu yok' : p.sku}</span>
                        </button>
                        <span className="product">{p.productName}</span>
                      </td>
                      <td className="num strong">{formatCount(p.qty)}</td>
                      <td className="num">{formatMoney(p.revenueKurus)}{p.unpricedQty > 0 && <small className="muted-line">{formatCount(p.unpricedQty)} adedin fiyatı yok</small>}</td>
                      <td className="col-share">
                        <ShareBar part={value} whole={total} label={`Pay ${formatShare(value, total)}`} />
                        <small>{formatShare(value, total)}</small>
                      </td>
                      <td className="num"><ChangeBadge value={change(p.qty, p.prevQty)} compact /></td>
                      <td><MarketMini product={p} /></td>
                    </tr>
                    {isOpen && (
                      <tr className="detail-row">
                        <td colSpan={7}>
                          <ProductDetail product={p} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > PAGE_ROWS && (
        <button type="button" className="link-btn" onClick={() => setShowAll((s) => !s)}>
          {showAll ? `İlk ${PAGE_ROWS} ürünü göster` : `Tüm ${formatCount(rows.length)} ürünü göster`}
        </button>
      )}
    </section>
  );
}

function MarketMini({ product }: { product: ProductRow }) {
  const entries = (Object.entries(product.byMarketplace) as Array<[Marketplace, { qty: number }]>).sort((a, b) => b[1].qty - a[1].qty);
  const shown = entries.slice(0, 3);
  return (
    <span className="market-mini">
      {shown.map(([m, v]) => (
        <span key={m} title={MARKETPLACE_NAME[m]}>
          <Logo code={m} name={MARKETPLACE_NAME[m]} size={20} />
          {storeOf(m) !== 'remaks' && <small className="store-mark">{STORE_LABEL[storeOf(m)].charAt(0)}</small>}
          {formatCount(v.qty)}
        </span>
      ))}
      {entries.length > 3 && <span className="more">+{entries.length - 3}</span>}
    </span>
  );
}

function ProductDetail({ product }: { product: ProductRow }) {
  const entries = (Object.entries(product.byMarketplace) as Array<[Marketplace, { qty: number; revenueKurus: number; orders: number }]>).sort((a, b) => b[1].qty - a[1].qty);
  return (
    <div className="detail">
      <table className="lines">
        <thead>
          <tr>
            <th scope="col">Mağaza</th>
            <th scope="col" className="num">Adet</th>
            <th scope="col" className="num">Ciro</th>
            <th scope="col" className="num">Sipariş</th>
            <th scope="col" className="num">Ortalama fiyat</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([m, v]) => (
            <tr key={m}>
              <td><span className="inline-logo"><Logo code={m} name="" size={22} /> {MARKETPLACE_NAME[m]}</span></td>
              <td className="num">{formatCount(v.qty)}</td>
              <td className="num">{formatMoney(v.revenueKurus)}</td>
              <td className="num">{formatCount(v.orders)}</td>
              <td className="num">{v.qty > 0 ? formatMoney(v.revenueKurus / v.qty) : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="detail-note">
        Önceki dönemde {formatCount(product.prevQty)} adet, {formatMoney(product.prevRevenueKurus)}. Bu dönemde iptal {formatCount(product.cancelQty)}, iade {formatCount(product.returnQty)} adet.
      </p>
    </div>
  );
}
