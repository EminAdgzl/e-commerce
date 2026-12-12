import { ArrowDownRight, ArrowUpRight, Download, FileSpreadsheet, FileText, History, Info, Search, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { PRODUCTION_GROUPS, productionGroup, type ProductionGroup } from '../../server/domain.ts';
import type { ProductionPlan, ProductionRow } from '../../server/reports.ts';
import { FilterPanel, FilterRow } from './FilterPanel.tsx';
import { GroupFilter } from './GroupFilter.tsx';
import {
  coverageGaps,
  coverageText,
  expectedSales,
  formatCount,
  formatDecimal,
  formatRange,
  historyRunning,
  HORIZONS,
  openQty,
  productionNeed,
  trendOf,
  type Horizon,
} from './reportView.ts';
import { GROUP_LABEL, MARKETPLACE_NAME } from './view.ts';
import { ListNote } from './Workflow.tsx';

const BASIS_OPTIONS = [7, 14, 30, 60, 90];
const POLL_HISTORY_MS = 30_000;
const stockDate = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

type SaveState = { status: 'saving' | 'error'; message?: string };

export function ProductionPage() {
  const [horizon, setHorizon] = useState<Horizon>(3);
  const [basis, setBasis] = useState(14);
  const [plan, setPlan] = useState<ProductionPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [onlyNeeded, setOnlyNeeded] = useState(true);
  const [withProcessing, setWithProcessing] = useState(true);
  const [category, setCategory] = useState<ProductionGroup | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<Record<string, SaveState>>({});
  const [tick, setTick] = useState(0);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ ok: boolean; text: string; details: string[] } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  /** Excel'den stok: dosya tarayıcıda okunur, satırlar denetlenir, hepsi geçerliyse tek seferde kaydedilir. */
  const importStock = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImporting(true);
    setImportResult(null);
    try {
      const { parseStockFile } = await import('./export/stock.ts');
      const parsed = await parseStockFile(await file.arrayBuffer());
      if (parsed.problems.length > 0) {
        setImportResult({
          ok: false,
          text: `Dosyada ${parsed.problems.length} hatalı satır var, hiçbir stok değiştirilmedi. Düzeltip tekrar yükleyin.`,
          details: parsed.problems.slice(0, 8).map((p) => (p.row ? `${p.row}. satır${p.sku ? ` (${p.sku})` : ''}: ${p.error}` : p.error)),
        });
        return;
      }
      if (parsed.items.length === 0) {
        setImportResult({ ok: false, text: 'Dosyada stok yazılmış satır bulunamadı. "Eldeki stok" sütununu doldurun.', details: [] });
        return;
      }
      const response = await fetch('/api/stock/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: parsed.items }),
      });
      const body = await response.json();
      if (!response.ok) {
        const details = Array.isArray(body.errors) ? body.errors.slice(0, 8).map((e: { sku: string; error: string }) => `${e.sku}: ${e.error}`) : [];
        setImportResult({ ok: false, text: body.error ?? 'Stoklar kaydedilemedi, hiçbir stok değiştirilmedi.', details });
        return;
      }
      setImportResult({
        ok: true,
        text: `${body.saved} ürünün stoku güncellendi.${parsed.empty > 0 ? ` Stoğu boş bırakılan ${parsed.empty} satıra dokunulmadı.` : ''}`,
        details: [],
      });
      setTick((t) => t + 1);
    } catch (e) {
      console.error(e);
      setImportResult({ ok: false, text: 'Dosya okunamadı. Excel (.xlsx) dosyası seçtiğinizden emin olun.', details: [] });
    } finally {
      setImporting(false);
    }
  };

  const downloadTemplate = async () => {
    if (!plan) return;
    try {
      const { downloadStockTemplate } = await import('./export/stock.ts');
      await downloadStockTemplate(plan);
    } catch (e) {
      console.error(e);
      setError('Stok şablonu oluşturulamadı. Sayfayı yenileyip tekrar deneyin.');
    }
  };
  const [exporting, setExporting] = useState<'excel' | 'pdf' | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/reports/production?basis=${basis}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
        setPlan(body as ProductionPlan);
        setError(null);
      })
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setError(`Üretim planı alınamadı: ${e.message}`);
      });
    return () => controller.abort();
  }, [basis, tick]);

  const pending = plan ? historyRunning(plan.coverage) : [];
  useEffect(() => {
    if (pending.length === 0) return;
    const timer = setTimeout(() => setTick((t) => t + 1), POLL_HISTORY_MS);
    return () => clearTimeout(timer);
  }, [pending.length, plan]);

  // Seçili gruptaki ürünler; özet, tablo ve dışa aktarma bunu kullanır.
  const inGroup = useMemo(() => (plan?.rows ?? []).filter((r) => category === null || productionGroup(r.sku) === category), [plan, category]);
  const groupCounts = useMemo(() => {
    const need = (list: ProductionRow[]) => `${formatCount(list.reduce((s, r) => s + productionNeed(r, horizon, withProcessing), 0))} adet`;
    const all = plan?.rows ?? [];
    return Object.fromEntries([['ALL', need(all)], ...PRODUCTION_GROUPS.map((g) => [g, need(all.filter((r) => productionGroup(r.sku) === g))])]);
  }, [plan, horizon, withProcessing]);

  const rows = useMemo(() => {
    if (!plan) return [];
    const wanted = query.trim().toLocaleLowerCase('tr');
    return inGroup
      .filter((r) => !wanted || `${r.sku} ${r.productName}`.toLocaleLowerCase('tr').includes(wanted))
      .filter((r) => !onlyNeeded || productionNeed(r, horizon, withProcessing) > 0)
      .sort((a, b) => productionNeed(b, horizon, withProcessing) - productionNeed(a, horizon, withProcessing) || b.avgDaily - a.avgDaily || a.sku.localeCompare(b.sku, 'tr'));
  }, [plan, inGroup, query, onlyNeeded, horizon, withProcessing]);

  const totals = useMemo(() => {
    const all = inGroup;
    return {
      need: all.reduce((s, r) => s + productionNeed(r, horizon, withProcessing), 0),
      products: all.filter((r) => productionNeed(r, horizon, withProcessing) > 0).length,
      open: all.reduce((s, r) => s + openQty(r, withProcessing), 0),
      approval: all.reduce((s, r) => s + r.approvalQty, 0),
      processing: all.reduce((s, r) => s + r.processingQty, 0),
      withStock: all.filter((r) => r.stock !== null).length,
    };
  }, [inGroup, horizon, withProcessing]);

  const saveStock = async (row: ProductionRow) => {
    const draft = drafts[row.sku];
    if (draft === undefined) return;
    const trimmed = draft.trim();
    const quantity = trimmed === '' ? null : Number(trimmed);
    if (quantity === row.stock) {
      setDrafts(({ [row.sku]: _, ...rest }) => rest);
      return;
    }
    if (quantity !== null && (!Number.isInteger(quantity) || quantity < 0 || quantity > 1_000_000)) {
      setSaving((s) => ({ ...s, [row.sku]: { status: 'error', message: 'Stok 0 ya da daha büyük tam sayı olmalı' } }));
      return;
    }
    setSaving((s) => ({ ...s, [row.sku]: { status: 'saving' } }));
    try {
      const response = await fetch('/api/stock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sku: row.sku, quantity }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
      setPlan((p) =>
        p && { ...p, rows: p.rows.map((r) => (r.sku === row.sku ? { ...r, stock: quantity, stockUpdatedAt: quantity === null ? null : Date.now() } : r)) },
      );
      setDrafts(({ [row.sku]: _, ...rest }) => rest);
      setSaving(({ [row.sku]: _, ...rest }) => rest);
    } catch (e) {
      setSaving((s) => ({ ...s, [row.sku]: { status: 'error', message: `Kaydedilemedi: ${(e as Error).message}` } }));
    }
  };

  const onStockKey = (event: KeyboardEvent<HTMLInputElement>, row: ProductionRow) => {
    if (event.key === 'Enter') event.currentTarget.blur();
    if (event.key === 'Escape') {
      setDrafts(({ [row.sku]: _, ...rest }) => rest);
      event.currentTarget.blur();
    }
  };

  const exportFile = async (kind: 'excel' | 'pdf') => {
    if (!plan) return;
    setExporting(kind);
    try {
      const { downloadProductionExcel, downloadProductionPdf } = await import('./export/reports.ts');
      // Yalnızca seçili gruptaki ürünler aktarılır; atölye kendi listesini alır.
      const scoped = { ...plan, rows: inGroup };
      const label = category ? GROUP_LABEL[category] : null;
      if (kind === 'excel') await downloadProductionExcel(scoped, withProcessing, label);
      else await downloadProductionPdf(scoped, horizon, withProcessing, label);
    } catch (e) {
      console.error(e);
      setError(`${kind === 'excel' ? 'Excel' : 'PDF'} dosyası oluşturulamadı. Sayfayı yenileyip tekrar deneyin.`);
    } finally {
      setExporting(null);
    }
  };

  const gaps = plan ? coverageGaps(plan.coverage, plan.basisFrom) : [];
  const horizonLabel = HORIZONS.find((h) => h.days === horizon)!.label.toLocaleLowerCase('tr');

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Üretim planı</h1>
          <p className="page-sub">Açık siparişlere ve satış hızına göre üretilmesi gereken adetler</p>
        </div>
        <div className="actions">
          <button type="button" className="btn" disabled={!plan || exporting !== null} onClick={() => void exportFile('excel')}>
            <FileSpreadsheet size={18} aria-hidden="true" />
            {exporting === 'excel' ? 'Hazırlanıyor' : 'Excel indir'}
          </button>
          <button type="button" className="btn" disabled={!plan || exporting !== null} onClick={() => void exportFile('pdf')}>
            <FileText size={18} aria-hidden="true" />
            {exporting === 'pdf' ? 'Hazırlanıyor' : 'Üretim listesi (PDF)'}
          </button>
        </div>
      </header>

      <FilterPanel label="Plan ayarları">
        <FilterRow label="Plan süresi">
          <div className="seg seg-large" role="group" aria-label="Plan süresi">
            {HORIZONS.map((h) => (
              <button key={h.days} type="button" aria-pressed={horizon === h.days} onClick={() => setHorizon(h.days)}>
                {h.label}
                <small>{h.days === 1 ? '1 gün' : `${h.days} gün`}</small>
              </button>
            ))}
          </div>
        </FilterRow>
        <FilterRow label="Hesap">
          <label className="inline-field">
            Ortalama satış
            <select value={basis} onChange={(e) => setBasis(Number(e.target.value))}>
              {BASIS_OPTIONS.map((d) => (
                <option key={d} value={d}>Son {d} günden</option>
              ))}
            </select>
          </label>
          <label className="check check-box">
            <input type="checkbox" checked={withProcessing} onChange={(e) => setWithProcessing(e.target.checked)} />
            <span>
              İşlemdeki siparişleri de üret
              <small>Ürünü zaten ayrılmışsa işareti kaldırın</small>
            </span>
          </label>
        </FilterRow>
        <FilterRow label="Üretim grubu">
          <GroupFilter value={category} onChange={setCategory} counts={groupCounts} large />
        </FilterRow>
      </FilterPanel>

      {error && <p className="banner banner-error" role="alert">{error}</p>}
      {pending.length > 0 && (
        <p className="banner banner-info">
          <History size={18} aria-hidden="true" />
          <span>Eski siparişler arka planda çekiliyor: {pending.map((m) => MARKETPLACE_NAME[m]).join(', ')}. Ortalamalar bitince kendiliğinden güncellenir.</span>
        </p>
      )}
      {gaps.length > 0 && (
        <ListNote icon={<Info size={18} aria-hidden="true" />} text={`${gaps.length} mağazada seçilen dönemin tamamı panelde yok; ortalama düşük çıkabilir.`} items={gaps.map(coverageText)} />
      )}

      {!plan && !error && <p className="loading-note">Plan hazırlanıyor…</p>}

      {plan && (
        <>
          <section className="kpis kpis-3" aria-label="Özet">
            <div className="kpi kpi-hero">
              <p className="kpi-label">
                Üretilecek toplam ({horizonLabel}){category && `, ${GROUP_LABEL[category]}`}
              </p>
              <p className="kpi-value">{formatCount(totals.need)} adet</p>
              <p className="kpi-foot">{formatCount(totals.products)} farklı ürün</p>
            </div>
            <div className="kpi">
              <p className="kpi-label">Açık sipariş</p>
              <p className="kpi-value">{formatCount(totals.open)} adet</p>
              <p className="kpi-foot">
                Onay bekliyor {formatCount(totals.approval)}, işlemde {formatCount(totals.processing)}
                {!withProcessing && ' (plana katılmadı)'}
              </p>
            </div>
            <div className="kpi">
              <p className="kpi-label">Stok girilen ürün</p>
              <p className="kpi-value">{formatCount(totals.withStock)}</p>
              <p className="kpi-foot">Girilmeyen ürünün stoku 0 sayılır</p>
            </div>
          </section>

          <p className="formula">
            <strong>Üretilecek</strong> = {withProcessing ? 'açık sipariş' : 'onay bekleyen sipariş'} + günlük ortalama satış × {horizon} gün − eldeki stok. Ortalama {formatRange(plan.basisFrom, plan.basisTo)} satışlarından hesaplanır; iptal ve iadeler sayılmaz.
          </p>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">{category ? `${GROUP_LABEL[category]} ürünleri` : 'Ürünler'}</h2>
              <div className="card-tools">
                <label className="search search-sm">
                  <Search size={18} aria-hidden="true" />
                  <span className="visually-hidden">Ürün ara</span>
                  <input type="search" placeholder="Stok kodu ya da ürün ara" value={query} onChange={(e) => setQuery(e.target.value)} />
                </label>
                <label className="check">
                  <input type="checkbox" checked={onlyNeeded} onChange={(e) => setOnlyNeeded(e.target.checked)} />
                  Yalnızca üretilecekler
                </label>
                <button type="button" className="btn" onClick={() => void downloadTemplate()} title="Ürünler ve kayıtlı stoklarla Excel şablonu">
                  <Download size={18} aria-hidden="true" />
                  Stok şablonu
                </button>
                <button type="button" className="btn" disabled={importing} onClick={() => fileInput.current?.click()}>
                  <Upload size={18} aria-hidden="true" />
                  {importing ? 'Yükleniyor' : "Excel'den stok yükle"}
                </button>
                <input ref={fileInput} type="file" accept=".xlsx" hidden onChange={(e) => void importStock(e)} />
              </div>
            </div>
            {importResult && (
              <div className={`banner ${importResult.ok ? 'banner-success' : 'banner-error'}`} role="status">
                <span>
                  {importResult.text}
                  {importResult.details.length > 0 && (
                    <ul className="import-details">
                      {importResult.details.map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  )}
                </span>
              </div>
            )}
            {rows.length === 0 ? (
              <p className="empty-note">{query ? 'Aramaya uyan ürün yok.' : 'Bu süre için üretilecek ürün yok.'}</p>
            ) : (
              <div className="table-wrap">
                <table className="rank-table plan-table">
                  <thead>
                    <tr>
                      <th scope="col">Ürün</th>
                      <th scope="col" className="num">Günlük ortalama</th>
                      <th scope="col" className="num">Açık sipariş</th>
                      <th scope="col" className="num">Beklenen satış<br /><small>{horizon} gün</small></th>
                      <th scope="col" className="num col-stock">Eldeki stok</th>
                      <th scope="col" className="num col-need">Üretilecek</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const need = productionNeed(row, horizon, withProcessing);
                      const trend = trendOf(row);
                      const state = saving[row.sku];
                      const draft = drafts[row.sku];
                      return (
                        <tr key={row.sku}>
                          <td>
                            <span className="sku">{row.sku === 'KODSUZ' ? 'Stok kodu yok' : row.sku}</span>
                            <span className="product product-flat">{row.productName}</span>
                          </td>
                          <td className="num">
                            {formatDecimal(row.avgDaily)}
                            {trend !== 'flat' && (
                              <small className={`trend trend-${trend}`}>
                                {trend === 'up' ? <ArrowUpRight size={14} aria-hidden="true" /> : <ArrowDownRight size={14} aria-hidden="true" />}
                                son 7 gün {formatDecimal(row.recentAvgDaily)}
                              </small>
                            )}
                          </td>
                          <td className="num">
                            {formatCount(openQty(row, withProcessing))}
                            {openQty(row) > 0 && <small className="muted-line">onay {row.approvalQty}, işlemde {row.processingQty}</small>}
                          </td>
                          <td className="num">{formatDecimal(expectedSales(row, horizon))}</td>
                          <td className="num col-stock">
                            <input
                              className="stock-input"
                              type="number"
                              inputMode="numeric"
                              min={0}
                              step={1}
                              placeholder="0"
                              aria-label={`${row.sku} eldeki stok`}
                              value={draft ?? (row.stock === null ? '' : String(row.stock))}
                              onChange={(e) => setDrafts((d) => ({ ...d, [row.sku]: e.target.value }))}
                              onBlur={() => void saveStock(row)}
                              onKeyDown={(e) => onStockKey(e, row)}
                              disabled={state?.status === 'saving'}
                            />
                            {state?.status === 'error' ? (
                              <small className="note-danger">{state.message}</small>
                            ) : row.stockUpdatedAt !== null ? (
                              <small className="muted-line">{stockDate.format(row.stockUpdatedAt)}</small>
                            ) : null}
                          </td>
                          <td className="num col-need">
                            <span className={`need ${need > 0 ? 'need-yes' : 'need-no'}`}>{formatCount(need)}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
