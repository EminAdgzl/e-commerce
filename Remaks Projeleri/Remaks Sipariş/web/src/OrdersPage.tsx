import { ChevronDown, ChevronRight, ClipboardList, Download, FileSpreadsheet, FileText, Link2, Scissors, Search, SlidersHorizontal, Tag, TriangleAlert, Truck } from 'lucide-react';
import { OrderNo } from './CopyButton.tsx';
import { Fragment, useEffect, useMemo, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import type { BoardGroup, BoardLine } from '../../server/board.ts';
import { MARKETPLACES, PRODUCTION_GROUPS, type Marketplace, type Urgency } from '../../server/domain.ts';
import { Logo, type BoardResponse } from './App.tsx';
import { CargoPanel } from './CargoPanel.tsx';
import { LabelPanel } from './LabelPanel.tsx';
import { SplitPanel } from './SplitPanel.tsx';
import { buildExcelBlob, exportFileName, saveBlob, storesFileLabel, type ExportInput } from './export/excel.ts';
import { FilterPanel, FilterRow } from './FilterPanel.tsx';
import { GroupFilter } from './GroupFilter.tsx';
import { MarketplaceBar } from './MarketplaceBar.tsx';
import {
  applyFilters,
  countOrders,
  describeFilters,
  formatDeadline,
  formatOverdue,
  formatTime,
  groupOrderCount,
  groupTotal,
  INITIAL_FILTERS,
  MARKETPLACE_NAME,
  marketplaceOrderTotals,
  matchesLineDetail,
  storeLabel,
  orderTotals,
  restrictToMarketplaces,
  SEARCH_FIELDS,
  STATUS_FILTER_LABEL,
  STATUS_LABEL,
  statusTotals,
  URGENCY_LABEL,
  urgencyOrderTotals,
  urgencySetOrders,
  DUE_NOW,
  sameUrgencies,
  type Filters,
  type SearchField,
  type StatusFilter,
} from './view.ts';

const URGENCIES: Urgency[] = ['GECIKMIS', 'BUGUN', 'YARIN', 'SONRA', 'TERMIN_YOK'];

interface Props {
  board: BoardResponse | null;
  filters: Filters;
  setFilters: Dispatch<SetStateAction<Filters>>;
  onReload: () => Promise<void>;
  onOpenConnections: () => void;
  /** Üstteki hızlı aramadan her seçimde artar; iş ekranı açıksa bulunan sipariş görünsün diye listeye dönülür. */
  searchRequest: number;
}

export function OrdersPage({ board, filters, setFilters, onReload, onOpenConnections, searchRequest }: Props) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [exporting, setExporting] = useState<'excel' | 'pdf' | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  /** İndirmeye katılmayacak pazaryerleri; varsayılan hepsi dahil. */
  const [excluded, setExcluded] = useState<ReadonlySet<Marketplace>>(new Set());
  const exportBox = useRef<HTMLDivElement>(null);
  /** Stok özeti ya da Trendyol kargo değiştirme listesi; filtreler ikisinde de geçerli. */
  const [view, setView] = useState<'stok' | 'kargo' | 'bol' | 'etiket'>('stok');
  // İş ekranlarında (kargo, bölme, etiket) filtre kutusu kapalı durur; iş en üstte başlar.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const actionView = view !== 'stok';
  const showFilters = !actionView || filtersOpen;

  useEffect(() => {
    if (searchRequest > 0) setView('stok');
  }, [searchRequest]);

  useEffect(() => {
    if (!exportOpen) return;
    const onClick = (event: MouseEvent) => {
      if (!exportBox.current?.contains(event.target as Node)) setExportOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExportOpen(false);
    };
    addEventListener('mousedown', onClick);
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('mousedown', onClick);
      removeEventListener('keydown', onKey);
    };
  }, [exportOpen]);

  const groups = board?.groups ?? [];
  const visible = useMemo(() => applyFilters(groups, filters), [groups, filters]);
  const urgency = useMemo(() => urgencyOrderTotals(groups, filters), [groups, filters]);
  const dueNow = useMemo(() => urgencySetOrders(groups, filters, DUE_NOW), [groups, filters]);
  const status = useMemo(() => statusTotals(groups, filters), [groups, filters]);
  const orders = useMemo(() => orderTotals(groups, filters), [groups, filters]);
  // Grup düğmelerindeki sipariş sayısı; seçili gruptan etkilenmez.
  const groupCounts = useMemo(() => {
    const count = (group: Filters['group']) => countOrders(applyFilters(groups, { ...filters, group }).flatMap((g) => g.lines));
    return Object.fromEntries([['ALL', `${count(null)} sipariş`], ...PRODUCTION_GROUPS.map((g) => [g, `${count(g)} sipariş`])]);
  }, [groups, filters]);
  // Pazaryeri düğmelerindeki sayı: o mağazanın toplanacak siparişleri, diğer filtrelerden bağımsız.
  const marketOrders = useMemo(() => marketplaceOrderTotals(groups), [groups]);
  const searchField = SEARCH_FIELDS.find((f) => f.key === filters.searchField) ?? SEARCH_FIELDS[0]!;
  const allSkus = useMemo(() => groups.map((g) => g.sku).filter((sku) => sku !== 'KODSUZ'), [groups]);
  const now = board?.generatedAt ?? 0;
  // Yalnızca o an adedi olan pazaryerleri sütun olur; tablo boş sütunlarla kalabalıklaşmaz.
  const columns: Marketplace[] = filters.marketplace
    ? [filters.marketplace]
    : MARKETPLACES.filter((m) => visible.some((g) => g.qtyByMarketplace[m]));
  const showMarkets = !filters.marketplace;
  const compact = columns.length > 4;
  // Kopan bağlantı her sayfanın üstünde ayrıca yazar (ConnectionAlerts); tek seferlik hata gösterilmez, panel yeniden dener.
  // Burada yalnızca çekilen ama okunamayan kalemler kalır.
  const problems = (board?.health ?? []).filter((h) => {
    if (!h.configured || h.failCount > 0) return false;
    if (filters.marketplace && h.marketplace !== filters.marketplace) return false;
    return h.skipped > 0;
  });
  const filtered =
    filters.urgency.length > 0 || filters.status !== 'hepsi' || filters.group !== null || filters.query !== '';

  const statusTabs: StatusFilter[] = ['hepsi', 'onay', 'islemde', 'odeme'];
  if (status.tanimsiz > 0) statusTabs.push('tanimsiz');

  const toggle = (sku: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(sku)) next.delete(sku);
      else next.add(sku);
      return next;
    });

  // İndirilebilecek pazaryerleri: ekrandaki (filtrelenmiş) listede kalemi olanlar.
  const exportable = useMemo(() => {
    const lines = visible.flatMap((g) => g.lines);
    return MARKETPLACES.map((m) => ({ marketplace: m, orders: countOrders(lines.filter((l) => l.marketplace === m)) })).filter((x) => x.orders > 0);
  }, [visible]);
  const chosen = exportable.filter((x) => !excluded.has(x.marketplace)).map((x) => x.marketplace);

  const exportInput = (): ExportInput => {
    const subset = chosen.length < exportable.length;
    const names = chosen.map((m) => MARKETPLACE_NAME[m]);
    return {
      groups: subset ? restrictToMarketplaces(visible, new Set(chosen)) : visible,
      marketplaces: subset ? chosen : columns,
      title: `Remaks sipariş listesi${filters.marketplace ? `: ${MARKETPLACE_NAME[filters.marketplace]}` : subset && names.length <= 3 ? `: ${names.join(', ')}` : ''}`,
      filterText: `${describeFilters(filters)}${subset ? `. İndirilen pazaryerleri: ${names.join(', ')}` : ''}`,
      now: board?.generatedAt ?? Date.now(),
    };
  };

  const toggleExport = (m: Marketplace) =>
    setExcluded((current) => {
      const next = new Set(current);
      if (next.has(m)) next.delete(m);
      else next.add(m);
      return next;
    });

  const exportFile = async (kind: 'excel' | 'pdf') => {
    if (chosen.length === 0) return;
    setExporting(kind);
    setExportError(null);
    setExportOpen(false);
    try {
      const input = exportInput();
      if (kind === 'excel') {
        saveBlob(await buildExcelBlob(input), exportFileName('xlsx', input.now, storesFileLabel(chosen)));
      } else {
        const { downloadPdf } = await import('./export/pdf.ts');
        await downloadPdf(input, exportFileName('pdf', input.now, storesFileLabel(chosen)));
      }
    } catch (error) {
      console.error(error);
      setExportError(`${kind === 'excel' ? 'Excel' : 'PDF'} dosyası oluşturulamadı. Sayfayı yenileyip tekrar deneyin.`);
    } finally {
      setExporting(null);
    }
  };

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{view === 'kargo' ? 'Kargo değiştir' : view === 'bol' ? 'Paket böl' : view === 'etiket' ? 'Kargo etiketi' : 'Siparişler'}</h1>
          <p className="page-sub">
            {filters.marketplace ? MARKETPLACE_NAME[filters.marketplace] : 'Tüm pazaryerleri'}
            {board && `, saat ${formatTime(board.generatedAt)} itibarıyla açık siparişler`}
          </p>
        </div>
        <div className="actions export-menu" ref={exportBox}>
          <div className="view-switch" role="group" aria-label="Siparişler görünümü">
            <button type="button" aria-pressed={view === 'stok'} onClick={() => setView('stok')}>
              <ClipboardList size={17} aria-hidden="true" /> Stok özeti
            </button>
            <button type="button" aria-pressed={view === 'kargo'} onClick={() => setView('kargo')} title="Trendyol ve Hepsiburada paketlerinin kargo firmasını seçerek ya da toplu değiştir">
              <Truck size={17} aria-hidden="true" /> Kargo değiştir
            </button>
            <button type="button" aria-pressed={view === 'bol'} onClick={() => setView('bol')} title="Trendyol, Hepsiburada, n11 ve İdefix paketlerini birden çok pakete böl">
              <Scissors size={17} aria-hidden="true" /> Paket böl
            </button>
            <button type="button" aria-pressed={view === 'etiket'} onClick={() => setView('etiket')} title="Trendyol ve Hepsiburada paketlerinin kargo etiketlerini seçerek ya da toplu yazdır">
              <Tag size={17} aria-hidden="true" /> Etiket yazdır
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={visible.length === 0 || exporting !== null}
            aria-expanded={exportOpen}
            onClick={() => setExportOpen((v) => !v)}
          >
            <Download size={18} aria-hidden="true" />
            {exporting ? 'Hazırlanıyor' : 'İndir'}
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          {exportOpen && (
            <div className="export-pop" role="dialog" aria-label="Dosya indir">
              <div className="export-pop-head">
                <strong>Hangi pazaryerleri?</strong>
                <span className="export-pop-links">
                  <button type="button" className="link-btn" onClick={() => setExcluded(new Set())}>
                    Tümü
                  </button>
                  <button type="button" className="link-btn" onClick={() => setExcluded(new Set(exportable.map((x) => x.marketplace)))}>
                    Hiçbiri
                  </button>
                </span>
              </div>
              <ul className="export-list">
                {exportable.map(({ marketplace, orders: count }) => (
                  <li key={marketplace}>
                    <label className="export-item">
                      <input type="checkbox" checked={!excluded.has(marketplace)} onChange={() => toggleExport(marketplace)} />
                      <Logo code={marketplace} name="" size={24} />
                      <span>{MARKETPLACE_NAME[marketplace]}</span>
                      <small>{count} sipariş</small>
                    </label>
                  </li>
                ))}
              </ul>
              <p className="export-pop-note">Ekrandaki filtreler de uygulanır.</p>
              <div className="export-pop-actions">
                <button type="button" className="btn" disabled={chosen.length === 0} onClick={() => void exportFile('excel')}>
                  <FileSpreadsheet size={18} aria-hidden="true" /> Excel indir
                </button>
                <button type="button" className="btn" disabled={chosen.length === 0} onClick={() => void exportFile('pdf')}>
                  <FileText size={18} aria-hidden="true" /> PDF indir
                </button>
              </div>
            </div>
          )}
        </div>
      </header>

      {exportError && <p className="banner banner-error" role="alert">{exportError}</p>}
      {problems.map((h) => (
        <p key={h.marketplace} className="banner banner-error" role="alert">
          <TriangleAlert size={18} aria-hidden="true" />
          <span>
            <strong>{MARKETPLACE_NAME[h.marketplace]}:</strong>{' '}
            {h.skipped} kalem eksik bilgi nedeniyle okunamadı ve sayılmıyor.
          </span>
        </p>
      ))}

      {actionView && (
        <div className={`filter-summary ${filtered || filters.marketplace ? 'is-active' : ''}`}>
          <SlidersHorizontal size={18} aria-hidden="true" />
          <span>
            <strong>Filtre:</strong> {filtered || filters.marketplace ? describeFilters(filters) : 'yok, bütün açık siparişler'}
          </span>
          <button type="button" className="link-btn" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((v) => !v)}>
            {filtersOpen ? 'Filtreleri gizle' : 'Filtreleri göster'}
          </button>
          {(filtered || filters.marketplace) && (
            <button type="button" className="link-btn" onClick={() => setFilters(INITIAL_FILTERS)}>
              Temizle
            </button>
          )}
        </div>
      )}

      {showFilters && (
        <>
      <FilterPanel label="Sipariş filtreleri">
        <FilterRow label="Pazaryeri">
          <MarketplaceBar
            health={board?.health ?? []}
            orders={marketOrders}
            selected={filters.marketplace}
            onSelect={(marketplace) => setFilters((f) => ({ ...f, marketplace }))}
            onOpenConnections={onOpenConnections}
          />
        </FilterRow>
        <FilterRow label="Üretim grubu">
          <GroupFilter value={filters.group} onChange={(group) => setFilters((f) => ({ ...f, group }))} counts={groupCounts} />
        </FilterRow>
        <FilterRow label="Son tarih">
          <div className="chips" role="group" aria-label="Son tarih">
            <button
              type="button"
              className="chip"
              aria-pressed={filters.urgency.length === 0}
              onClick={() => setFilters((f) => ({ ...f, urgency: [] }))}
            >
              Tüm tarihler
            </button>
            <button
              type="button"
              className={`chip ${dueNow > 0 ? 'chip-gecikmis' : ''}`}
              aria-pressed={sameUrgencies(filters.urgency, DUE_NOW)}
              title="Gecikmiş ve bugün çıkması gereken siparişleri birlikte gösterir; İndir ile ikisi tek dosyada iner"
              onClick={() => setFilters((f) => ({ ...f, urgency: sameUrgencies(f.urgency, DUE_NOW) ? [] : DUE_NOW }))}
            >
              Gecikmiş + bugün <b>{dueNow}</b> sipariş
            </button>
            {URGENCIES.map((u) => (
              <button
                key={u}
                type="button"
                className={`chip ${urgency[u] > 0 ? `chip-${u.toLowerCase()}` : ''}`}
                aria-pressed={filters.urgency.includes(u)}
                onClick={() =>
                  setFilters((f) => ({ ...f, urgency: f.urgency.includes(u) ? f.urgency.filter((x) => x !== u) : [...f.urgency, u] }))
                }
              >
                {URGENCY_LABEL[u]} <b>{urgency[u]}</b> sipariş
              </button>
            ))}
          </div>
        </FilterRow>
        <FilterRow label="Ara">
          <div className="search search-field">
            <select
              aria-label="Arama alanı"
              value={filters.searchField}
              onChange={(e) => setFilters((f) => ({ ...f, searchField: e.target.value as SearchField }))}
            >
              {SEARCH_FIELDS.map((f) => (
                <option key={f.key} value={f.key}>{f.label}</option>
              ))}
            </select>
            <label className="search-input">
              <span className="visually-hidden">{searchField.placeholder}</span>
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                placeholder={searchField.placeholder}
                value={filters.query}
                onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value }))}
              />
            </label>
          </div>
          {filtered && (
            <button type="button" className="link-btn" onClick={() => setFilters((f) => ({ ...INITIAL_FILTERS, marketplace: f.marketplace }))}>
              Filtreleri temizle
            </button>
          )}
        </FilterRow>
      </FilterPanel>

      <div className="tabs" role="group" aria-label="Sipariş statüsü">
        {statusTabs.map((key) => (
          <button
            key={key}
            type="button"
            className={`tab tab-${key}`}
            aria-pressed={filters.status === key}
            onClick={() => setFilters((f) => ({ ...f, status: key }))}
          >
            <span className="tab-label">{STATUS_FILTER_LABEL[key]}</span>
            <span className="tab-count">{orders[key]} sipariş</span>
            <span className="tab-units">{status[key]} adet</span>
          </button>
        ))}
      </div>
        </>
      )}

      {view === 'kargo' && board && <CargoPanel groups={visible} allGroups={groups} onReload={onReload} />}
      {view === 'bol' && board && <SplitPanel groups={visible} allGroups={groups} onReload={onReload} />}
      {view === 'etiket' && board && <LabelPanel groups={visible} allGroups={groups} />}

      {view === 'stok' && board && (
        <p className="hint">
          Ürünler en çok adetliden en aza sıralıdır. Bugün grubuna, yarın saat {String(board.cutoffHour).padStart(2, '0')}:00 öncesi biten siparişler de dahildir.
        </p>
      )}
      {view === 'stok' && filters.status === 'odeme' && (
        <p className="hint">Beklemede: ödeme veya ön kontrol bekleyen ya da alıcının iptal istediği siparişler. Toplama adetlerine girmez, işlem yapmayın.</p>
      )}
      {board?.truncated && <p className="banner banner-error">Çok fazla açık kalem var, ilk 20.000 kalem gösteriliyor. Toplamlar eksik olabilir.</p>}

      {view !== 'stok' ? null : board && visible.length === 0 ? (
        <Empty
          board={board}
          filtered={filtered}
          marketplace={filters.marketplace}
          onClear={() => setFilters((f) => ({ ...INITIAL_FILTERS, marketplace: f.marketplace }))}
          onOpenConnections={onOpenConnections}
        />
      ) : (
        <div className="table-wrap">
          <table
            className={`orders ${compact ? 'orders-compact' : ''}`}
            style={{ minWidth: 700 + (showMarkets ? columns.length * (compact ? 60 : 96) : 0) }}
          >
            <thead>
              <tr>
                <th scope="col" className="col-sku">Stok kodu ve ürün</th>
                {showMarkets &&
                  columns.map((m) => (
                    <th key={m} scope="col" className="col-market" title={MARKETPLACE_NAME[m]}>
                      <Logo code={m} name="" size={compact ? 28 : 24} />
                      {compact ? (
                        <span className="market-store" aria-label={MARKETPLACE_NAME[m]}>{storeLabel(m)}</span>
                      ) : (
                        <span className={compact ? 'visually-hidden' : undefined}>{MARKETPLACE_NAME[m]}</span>
                      )}
                    </th>
                  ))}
                <th scope="col" className="col-num">Onay bekliyor</th>
                <th scope="col" className="col-num">İşlemde</th>
                <th scope="col" className="col-num">Toplam adet</th>
                <th scope="col" className="col-num">Sipariş sayısı</th>
                <th scope="col" className="col-deadline">En yakın son tarih</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((group) => (
                <GroupRows
                  key={group.sku}
                  group={group}
                  columns={showMarkets ? columns : []}
                  now={now}
                  open={expanded.has(group.sku) !== matchesLineDetail(group, filters.query, filters.searchField)}
                  onToggle={() => toggle(group.sku)}
                  allSkus={allSkus}
                  onSaved={onReload}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {board && board.counts.offList.lines > 0 && (
        <p className="hint">
          Son 24 saatte {board.counts.offList.lines} Hepsiburada kalemi açık listeden çıktı. Kargoya verilmiş ya da iptal edilmiş olabilirler ve sayılmıyorlar.
        </p>
      )}
    </>
  );
}

function GroupRows({
  group,
  columns,
  now,
  open,
  onToggle,
  allSkus,
  onSaved,
}: {
  group: BoardGroup;
  columns: Marketplace[];
  now: number;
  open: boolean;
  onToggle: () => void;
  allSkus: string[];
  onSaved: () => Promise<void>;
}) {
  const active = group.approvalQty + group.processingQty > 0;
  const columnCount = columns.length + 6;
  return (
    <Fragment>
      <tr className={`row ${open ? 'row-open' : ''}`} onClick={onToggle}>
        <td className="col-sku">
          <button type="button" className="row-toggle" aria-expanded={open}>
            <ChevronRight size={18} aria-hidden="true" className="chevron" />
            {/* Kod ve gerçek ad tek metin gibi akar; dar sütunda birlikte alt satıra geçer. */}
            <span className="sku-line">
              <span className="sku">{group.sku === 'KODSUZ' ? 'Stok kodu yok' : group.sku}</span>
              {group.displayName && <> <span className="sku-name">({group.displayName})</span></>}
            </span>
          </button>
          <span className="product">{group.productName}</span>
          {group.needsMapping && <span className="tag tag-warn">Stok kodu eşleşmesi gerekiyor</span>}
        </td>
        {columns.map((m) => (
          <td key={m} className="col-market">
            {group.qtyByMarketplace[m] ?? <span className="none">-</span>}
          </td>
        ))}
        <td className="col-num">
          {group.approvalQty > 0 ? <span className="qty qty-approval">{group.approvalQty}</span> : <span className="none">-</span>}
        </td>
        <td className="col-num">
          {group.processingQty > 0 ? <span className="qty qty-processing">{group.processingQty}</span> : <span className="none">-</span>}
        </td>
        <td className="col-num total">{groupTotal(group)}</td>
        <td className="col-num">{groupOrderCount(group)}</td>
        <td className="col-deadline">
          <Deadline active={active} urgency={group.worstUrgency} deadline={group.nearestDeadline} now={now} />
        </td>
      </tr>
      {open && (
        <tr className="detail-row">
          <td colSpan={columnCount}>
            <Detail group={group} now={now} allSkus={allSkus} onSaved={onSaved} />
          </td>
        </tr>
      )}
    </Fragment>
  );
}

function Deadline({ active, urgency, deadline, now }: { active: boolean; urgency: Urgency; deadline: number | null; now: number }) {
  if (!active) return <span className="none-text">Toplanmıyor</span>;
  if (urgency === 'GECIKMIS' && deadline !== null) {
    return (
      <span className="deadline">
        <span className="tag tag-danger">Gecikti</span>
        <span>{formatDeadline(deadline, now)}</span>
        <small>{formatOverdue(deadline, now)}</small>
      </span>
    );
  }
  if (urgency === 'BUGUN') {
    return (
      <span className="deadline">
        <span className="tag tag-today">Bugün çıkmalı</span>
        <span>{formatDeadline(deadline, now)}</span>
      </span>
    );
  }
  return <span className="deadline"><span>{formatDeadline(deadline, now)}</span></span>;
}

function Detail({ group, now, allSkus, onSaved }: { group: BoardGroup; now: number; allSkus: string[]; onSaved: () => Promise<void> }) {
  const [showMap, setShowMap] = useState(group.needsMapping);
  return (
    <div className="detail">
      {MARKETPLACES.map((m) => {
        const lines = group.lines.filter((l) => l.marketplace === m);
        if (lines.length === 0) return null;
        const quantity = lines.reduce((sum, l) => sum + l.quantity, 0);
        return (
          <section key={m} className="detail-market">
            <h3>
              <Logo code={m} name="" size={24} />
              {MARKETPLACE_NAME[m]}
              <span className="detail-qty">{quantity} adet</span>
            </h3>
            <table className="lines">
              <thead>
                <tr>
                  <th scope="col">Sipariş no</th>
                  <th scope="col">Müşteri</th>
                  <th scope="col">Kargo</th>
                  <th scope="col">Pazaryeri stok kodu</th>
                  <th scope="col" className="num">Adet</th>
                  <th scope="col">Statü</th>
                  <th scope="col">Son tarih</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => <LineRow key={`${line.packageId}|${line.lineId}`} line={line} now={now} />)}
              </tbody>
            </table>
          </section>
        );
      })}
      {showMap ? (
        <MapForm group={group} allSkus={allSkus} onSaved={onSaved} />
      ) : (
        <button type="button" className="btn btn-quiet" onClick={() => setShowMap(true)}>
          <Link2 size={18} aria-hidden="true" /> Stok kodunu başka bir kodla birleştir
        </button>
      )}
    </div>
  );
}

function LineRow({ line, now }: { line: BoardLine; now: number }) {
  const active = line.panelStatus === 'ONAY_BEKLIYOR' || line.panelStatus === 'ISLEMDE';
  return (
    <tr>
      <td>
        <OrderNo value={line.orderNumber} />
      </td>
      <td>{line.customerName || <span className="none">-</span>}</td>
      <td>
        {line.cargoCompany || <span className="none">-</span>}
        {line.cargoCode && <small className="cargo-code" title="Kargo kodu">{line.cargoCode}</small>}
      </td>
      <td className="code">{line.rawStockCode || 'Girilmemiş'}</td>
      <td className="num">{line.quantity}</td>
      <td>
        <span className={`tag status-${line.panelStatus.toLowerCase()}`}>{STATUS_LABEL[line.panelStatus]}</span>
        {line.panelStatus === 'BILINMIYOR' && <small className="raw"> {line.rawStatus}</small>}
      </td>
      <td>
        <span className={active && line.urgency === 'GECIKMIS' ? 'text-danger' : undefined}>{formatDeadline(line.deadlineAt, now)}</span>
        {line.extensionDeadlineAt !== null && (
          <small className="note-danger">Süre uzatma için son: {formatDeadline(line.extensionDeadlineAt, now)}. Uzatılmazsa sipariş iptal olur.</small>
        )}
        {line.stale && <small className="note-danger">Bu kalem 2 günden uzun süredir pazaryeri yanıtında görülmedi.</small>}
      </td>
    </tr>
  );
}

function MapForm({ group, allSkus, onSaved }: { group: BoardGroup; allSkus: string[]; onSaved: () => Promise<void> }) {
  const codes = useMemo(() => {
    const seen = new Map<string, { marketplace: Marketplace; rawStockCode: string }>();
    for (const line of group.lines) {
      if (line.rawStockCode) seen.set(`${line.marketplace}|${line.rawStockCode}`, { marketplace: line.marketplace, rawStockCode: line.rawStockCode });
    }
    return [...seen.values()];
  }, [group.lines]);
  const hasMissingCode = group.lines.some((line) => !line.rawStockCode);
  const [master, setMaster] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const safeId = group.sku.replace(/[^\w-]/g, '_');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage(null);
    setSaving(true);
    try {
      for (const code of codes) {
        const response = await fetch('/api/sku-map', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...code, masterSku: master }),
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as { error?: string };
          setMessage(body.error ?? 'Eşleme kaydedilemedi.');
          return;
        }
      }
      setMaster('');
      await onSaved();
    } catch {
      setMessage('Eşleme kaydedilemedi. Sunucu penceresinin açık olduğunu kontrol edin.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="map">
      {hasMissingCode && (
        <p className="map-note">Stok kodu girilmemiş kalemler birleştirilemez. Kodu önce pazaryeri panelinden ürüne girin.</p>
      )}
      {codes.length > 0 && (
        <form onSubmit={(e) => void submit(e)}>
          <div className="field">
            <label htmlFor={`map-${safeId}`}>Bu ürünü hangi stok kodunda toplayalım?</label>
            <input id={`map-${safeId}`} list={`skus-${safeId}`} value={master} onChange={(e) => setMaster(e.target.value)} maxLength={120} required />
            <datalist id={`skus-${safeId}`}>
              {allSkus.filter((sku) => sku !== group.sku).map((sku) => <option key={sku} value={sku} />)}
            </datalist>
          </div>
          <button type="submit" className="btn" disabled={saving}>{saving ? 'Kaydediliyor' : 'Birleştir'}</button>
          {message && <span className="field-error" role="alert">{message}</span>}
        </form>
      )}
    </div>
  );
}

function Empty({
  board,
  filtered,
  marketplace,
  onClear,
  onOpenConnections,
}: {
  board: BoardResponse;
  filtered: boolean;
  marketplace: Marketplace | null;
  onClear: () => void;
  onOpenConnections: () => void;
}) {
  const connected = marketplace
    ? board.health.find((h) => h.marketplace === marketplace)?.configured
    : board.health.some((h) => h.configured);
  if (!connected) {
    return (
      <div className="empty">
        <h2>{marketplace ? `${MARKETPLACE_NAME[marketplace]} henüz bağlı değil` : 'Henüz bağlı pazaryeri yok'}</h2>
        <p>Siparişlerin gelmesi için API bilgilerini girin.</p>
        <button type="button" className="btn btn-primary" onClick={onOpenConnections}>API bilgilerini gir</button>
      </div>
    );
  }
  if (filtered) {
    return (
      <div className="empty">
        <h2>Bu filtrelere uyan sipariş yok</h2>
        <button type="button" className="btn" onClick={onClear}>Filtreleri temizle</button>
      </div>
    );
  }
  return (
    <div className="empty">
      <h2>Açık sipariş yok</h2>
      <p>Toplanacak kalem görünmüyor. Yeni siparişler otomatik olarak buraya düşer.</p>
    </div>
  );
}
