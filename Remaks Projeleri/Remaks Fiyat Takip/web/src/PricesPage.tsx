import { ArrowDownUp, Bot, Boxes, Download, FileSpreadsheet, LayoutGrid, Link2, PackageSearch, Search, Send, Table2, Trash2, Wand2, X } from 'lucide-react';
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { Flag } from '../../server/catalog.ts';
import { baseSku, GROUP_LABEL, hasBuybox, MARKETPLACES, PRODUCT_GROUPS, STORES, type Marketplace, type ProductGroup } from '../../server/domain.ts';
import { api, download, type CatalogRow, type ListingView, type PriceRequest, type Session } from './api.ts';
import { BulkModal } from './BulkModal.tsx';
import { PreviewModal } from './PreviewModal.tsx';
import { ProductCard, pendingId, uniqueCodes, type CardActions, type DragPayload, type Pending } from './ProductCard.tsx';
import { ProductDrawer } from './ProductDrawer.tsx';
import { ProductTable } from './ProductTable.tsx';
import { RuleModal, type AutoStatus } from './RuleModal.tsx';
import { createSearch } from './search.ts';
import { SendProductModal } from './SendProductModal.tsx';
import { StockModal } from './StockModal.tsx';
import { Confirm, FLAG_META, marketplaceOf, Modal, Notice, Pager, storeLabel, usePageSize, useToast } from './ui.tsx';

type Sort = 'alaka' | 'sku' | 'spread' | 'stok' | 'buybox' | 'min';
type View = 'kart' | 'tablo';
const VIEW_KEY = 'fiyat.gorunum';
const readView = (): View => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'tablo' ? 'tablo' : 'kart';
  } catch {
    return 'kart';
  }
};

/** Ürün kartının aranan metinleri: bütün mağazalardaki ilan adları, stok kodları ve barkodlar. */
const describeRow = (r: CatalogRow) => ({
  texts: [...new Set([r.title, ...r.listings.map((l) => l.title)].filter(Boolean))],
  codes: [r.sku, ...r.listings.flatMap((l) => [l.stockCode, l.barcode, l.key])],
});
const FLAGS = Object.keys(FLAG_META) as Flag[];

export function PricesPage({ session, params, onJob }: { session: Session; params: URLSearchParams; onJob: (id: number) => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<CatalogRow[] | null>(null);
  const [rules, setRules] = useState<Record<string, number>>({});
  const [auto, setAuto] = useState<AutoStatus | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [group, setGroup] = useState<ProductGroup | null>(null);
  const [mp, setMp] = useState<Marketplace | null>((params.get('mp') as Marketplace) || null);
  const [flag, setFlag] = useState<Flag | null>((params.get('f') as Flag) || null);
  const [onlySelling, setOnlySelling] = useState(false);
  const [sort, setSort] = useState<Sort>('alaka');
  const [view, setViewState] = useState<View>(readView);
  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* tarayıcı saklamaya izin vermiyorsa yalnız bu oturumda kalır */
    }
  };
  const deferredQuery = useDeferredValue(query);
  const [page, setPage] = useState(0);
  const [size, setSize] = usePageSize('fiyat.sayfa', 25);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(params.get('sku'));
  const [bulk, setBulk] = useState(false);
  const [preview, setPreview] = useState<PriceRequest[] | null>(null);
  // Çiplerde yazılan, henüz gönderilmemiş fiyat ve stoklar (mağaza+ilan → değişiklik). Sayfa ve filtre değişse de kalır.
  const [pending, setPending] = useState<Map<string, Pending>>(new Map());
  const [stockFor, setStockFor] = useState<CatalogRow[] | null>(null);
  const [dragging, setDragging] = useState<DragPayload | null>(null);
  const [merge, setMerge] = useState<{ payload: DragPayload; targetSku: string } | null>(null);
  const [sendFor, setSendFor] = useState<{ listing: ListingView; row: CatalogRow } | null>(null);
  const [linkFor, setLinkFor] = useState<{ listing: ListingView | null; row: CatalogRow } | null>(null);
  const [ruleFor, setRuleFor] = useState<{ listings: ListingView[]; defaults: { minPrice: number | null; maxPrice: number | null } } | null>(null);

  const load = useCallback(() => {
    api<{ rows: CatalogRow[]; rules: Record<string, number>; auto: AutoStatus }>('/api/catalog')
      .then((r) => {
        setRows(r.rows);
        setRules(r.rules);
        setAuto(r.auto);
        setError('');
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  useEffect(() => {
    setFlag((params.get('f') as Flag) || null);
    setMp((params.get('mp') as Marketplace) || null);
    if (params.get('sku')) setOpen(params.get('sku'));
  }, [params]);

  // Tablo sütunları: ürünü olan mağazalar; pazaryeri filtresi varken yalnız o pazaryerinin mağazaları.
  const tableStores = useMemo(
    () => STORES.filter((s) => (!mp || marketplaceOf(s) === mp) && rows?.some((r) => r.listings.some((l) => l.store === s))),
    [rows, mp],
  );
  const usedMarketplaces = useMemo(() => MARKETPLACES.filter((m) => rows?.some((r) => r.listings.some((l) => marketplaceOf(l.store) === m))), [rows]);
  const listingIndex = useMemo(() => new Map((rows ?? []).flatMap((r) => r.listings.map((l) => [pendingId(l), l] as const))), [rows]);

  const search = useMemo(() => createSearch(rows ?? [], describeRow), [rows]);
  const found = useMemo(() => search(deferredQuery), [search, deferredQuery]);
  const filtered = useMemo(() => {
    let list = found.items.filter((r) => {
      if (group && r.group !== group) return false;
      if (mp && !r.listings.some((l) => marketplaceOf(l.store) === mp)) return false;
      if (flag && !r.flags.includes(flag)) return false;
      if (onlySelling && !r.listings.some((l) => l.onSale)) return false;
      return true;
    });
    // Arama varken "En alakalı" sırası aramanın puan sırasıdır; arama yokken stok koduna göre.
    if (sort === 'sku' || (sort === 'alaka' && !found.terms.length)) list = [...list].sort((a, b) => a.sku.localeCompare(b.sku, 'tr'));
    if (sort === 'spread') list = [...list].sort((a, b) => (b.spread ?? -1) - (a.spread ?? -1));
    if (sort === 'stok') list = [...list].sort((a, b) => (b.maxQty ?? 0) - (b.minQty ?? 0) - ((a.maxQty ?? 0) - (a.minQty ?? 0)) || a.sku.localeCompare(b.sku, 'tr'));
    if (sort === 'buybox') list = [...list].sort((a, b) => b.buyboxLost - a.buyboxLost || a.sku.localeCompare(b.sku));
    if (sort === 'min') list = [...list].sort((a, b) => (a.minSale ?? Infinity) - (b.minSale ?? Infinity));
    return list;
  }, [found, group, mp, flag, onlySelling, sort]);

  useEffect(() => setPage(0), [query, group, mp, flag, onlySelling, sort, size]);
  const pages = Math.ceil(filtered.length / size);
  const visible = filtered.slice(page * size, page * size + size);
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const r of rows ?? []) {
      for (const f of r.flags) c.set(f, (c.get(f) ?? 0) + 1);
      c.set(`g:${r.group}`, (c.get(`g:${r.group}`) ?? 0) + 1);
    }
    return c;
  }, [rows]);
  const selectedRows = useMemo(() => (rows ?? []).filter((r) => selected.has(r.sku)), [rows, selected]);
  const openRow = rows?.find((r) => r.sku === open) ?? null;
  const activeFilters = [group, mp, flag, onlySelling || null, query.trim() || null].filter(Boolean).length;
  const allVisibleSelected = visible.length > 0 && visible.every((r) => selected.has(r.sku));

  const saveMany = async (items: Array<{ store: string; stockCode: string }>, masterSku: string, message: string) => {
    try {
      await api('/api/sku-map/toplu', { items: items.map((i) => ({ ...i, masterSku })) });
      toast(message);
      load();
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  // Sürüklerken tekerlek çalışmıyor (Windows sürükle-bırak); imleç üst ya da alt kenara gelince sayfa kendisi kayar.
  useEffect(() => {
    if (!dragging) return;
    let y = -1;
    let seenAt = 0;
    const onOver = (e: globalThis.DragEvent) => {
      y = e.clientY;
      seenAt = performance.now();
    };
    const tick = () => {
      const top = 150;
      const bottom = window.innerHeight - 110;
      // İmleç pencereden çıkınca dragover gelmez; eski konumla durmadan kaymasın.
      if (y >= 0 && performance.now() - seenAt < 400) {
        if (y < top) window.scrollBy(0, -Math.ceil(((top - y) / top) * 20));
        else if (y > bottom) window.scrollBy(0, Math.ceil(((y - bottom) / (window.innerHeight - bottom)) * 20));
      }
    };
    document.addEventListener('dragover', onOver);
    const timer = window.setInterval(tick, 16);
    return () => {
      document.removeEventListener('dragover', onOver);
      window.clearInterval(timer);
    };
  }, [dragging]);

  const saveMap = async (store: string, stockCode: string, masterSku: string, message: string) => {
    try {
      await api('/api/sku-map', { store, stockCode, masterSku });
      toast(message);
      load();
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const actions: CardActions = useMemo(
    () => ({
      onToggle: (sku) =>
        setSelected((s) => {
          const next = new Set(s);
          if (next.has(sku)) next.delete(sku);
          else next.add(sku);
          return next;
        }),
      onOpen: setOpen,
      onPending: (l, price) => setPending((p) => withPending(p, pendingId(l), { sale: price ?? undefined })),
      onPendingQty: (l, qty) => setPending((p) => withPending(p, pendingId(l), { qty: qty ?? undefined })),
      onStock: (row) => setStockFor([row]),
      onRule: (l, row) => setRuleFor({ listings: [l], defaults: { minPrice: row.minPrice, maxPrice: row.maxPrice } }),
      onLink: (listing, row) => setLinkFor({ listing, row }),
      onLinkAll: (row) => setLinkFor({ listing: null, row }),
      onUnlink: (l, row) =>
        // Ana koda otomatik bağlı ekli kod: kendisine eşlenir (ayrı ürün). Elle bağlı: eşleme silinir.
        baseSku(l.stockCode) === row.sku
          ? void saveMap(l.store, l.stockCode, l.stockCode, `${l.stockCode} ayrı ürün olarak gösterilecek`)
          : void saveMap(l.store, l.stockCode, '', `${storeLabel(l.store)} ilanı kendi stok koduna döndü`),
      onSendProduct: session.user?.canUpdate ? (listing, row) => setSendFor({ listing, row }) : undefined,
      onDropListing: (payload, targetSku) => setMerge({ payload, targetSku }),
      dragging,
      setDragging,
    }),
    // saveMap kararlı; yalnızca sürükleme durumu değişince kartlar yenilenir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dragging],
  );

  const pendingRequests: PriceRequest[] = [];
  let pendingPrices = 0;
  let pendingStocks = 0;
  for (const [id, change] of pending) {
    const l = listingIndex.get(id);
    if (!l) continue;
    if (change.sale !== undefined) pendingPrices++;
    if (change.qty !== undefined) pendingStocks++;
    pendingRequests.push({ store: l.store, key: l.key, newSale: change.sale ?? null, newList: null, newQty: change.qty ?? null });
  }
  const pendingLabel = [pendingPrices ? `${pendingPrices} fiyat` : '', pendingStocks ? `${pendingStocks} stok` : ''].filter(Boolean).join(' + ');

  const ruleTargets = selectedRows.flatMap((r) => r.listings.filter((l) => hasBuybox(l.store) && l.canWrite));
  const mergeRow = merge ? rows?.find((r) => r.sku === merge.targetSku) : null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Fiyatlar</h1>
          <p className="page-sub">Her ürün bir kart, her mağaza ilanı bir kutu. Fiyata tıklayıp yazın, Enter'a basın; kutuyu sürükleyip başka ürüne bırakarak ilanları birleştirin.</p>
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={() => download('/api/catalog/export.xlsx', 'fiyatlar.xlsx').catch((e: Error) => toast(e.message, true))}>
            <Download size={18} aria-hidden="true" /> Excel
          </button>
          <button type="button" className="btn" onClick={() => download('/api/products/template.xlsx', 'maliyet.xlsx').catch((e: Error) => toast(e.message, true))}>
            <FileSpreadsheet size={18} aria-hidden="true" /> Maliyet şablonu
          </button>
        </div>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}

      <div className="prices-layout">
        <aside className="card side-panel" aria-label="Filtreler">
          <div className="side-section">
            <label className="search-box">
              <span className="visually-hidden">Ara</span>
              <Search size={18} aria-hidden="true" />
              <input
                className="input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
                placeholder="Ürün adı, stok kodu ya da barkod"
                aria-describedby="search-help"
              />
            </label>
            <p id="search-help" className="hint" style={{ marginTop: 6 }}>
              Örnek: <code>3 raflı beyaz</code>, <code>rmk-ktp</code>, barkodun bir kısmı. Bütün kelimeler eşleşmeli.
            </p>
          </div>
          <div className="side-section">
            <div className="side-title">Durum</div>
            <FilterOption label="Tümü" count={rows?.length ?? 0} active={flag === null} onClick={() => setFlag(null)} />
            {FLAGS.filter((f) => counts.get(f)).map((f) => (
              <FilterOption key={f} label={f === 'tek-pazaryeri' ? 'Tek pazaryerinde (eşleşmemiş)' : FLAG_META[f].label} count={counts.get(f) ?? 0} active={flag === f} onClick={() => setFlag(flag === f ? null : f)} />
            ))}
            <label className="check" style={{ marginTop: 6 }}>
              <input type="checkbox" checked={onlySelling} onChange={(e) => setOnlySelling(e.target.checked)} />
              Yalnızca satışta olanlar
            </label>
          </div>
          <div className="side-section">
            <div className="side-title">Pazaryeri</div>
            <FilterOption label="Hepsi" active={mp === null} onClick={() => setMp(null)} />
            {usedMarketplaces.map((m) => (
              <FilterOption key={m} label={session.marketplaces[m].label} active={mp === m} onClick={() => setMp(mp === m ? null : m)} logo={`/logos/${m}.png`} />
            ))}
          </div>
          <div className="side-section">
            <div className="side-title">Üretim grubu</div>
            <FilterOption label="Hepsi" active={group === null} onClick={() => setGroup(null)} />
            {PRODUCT_GROUPS.filter((g) => counts.get(`g:${g}`)).map((g) => (
              <FilterOption key={g} label={GROUP_LABEL[g]} count={counts.get(`g:${g}`) ?? 0} active={group === g} onClick={() => setGroup(group === g ? null : g)} />
            ))}
          </div>
          {activeFilters > 0 && (
            <div className="side-section">
              <button type="button" className="btn btn-sm" style={{ width: '100%' }} onClick={() => (setGroup(null), setMp(null), setFlag(null), setOnlySelling(false), setQuery(''))}>
                <X size={16} aria-hidden="true" /> Filtreleri temizle ({activeFilters})
              </button>
            </div>
          )}
        </aside>

        <section aria-label="Ürünler">
          <div className="row" style={{ marginBottom: 10 }}>
            <label className="check">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={() =>
                  setSelected((s) => {
                    const next = new Set(s);
                    for (const r of visible) allVisibleSelected ? next.delete(r.sku) : next.add(r.sku);
                    return next;
                  })
                }
              />
              <span className="muted">
                <strong style={{ color: 'var(--color-text)' }}>{filtered.length.toLocaleString('tr-TR')}</strong> ürün
                {found.terms.length > 0 && <> · "{query.trim()}" araması</>}
              </span>
            </label>
            <span className="spacer" />
            <div className="seg-tabs view-toggle" role="group" aria-label="Görünüm">
              <button type="button" className="seg-tab" aria-pressed={view === 'kart'} onClick={() => setView('kart')} title="Her ürün bir kart, ilanlar kutu kutu">
                <LayoutGrid size={16} aria-hidden="true" /> Kart
              </button>
              <button type="button" className="seg-tab" aria-pressed={view === 'tablo'} onClick={() => setView('tablo')} title="Her ürün bir satır, her mağaza bir sütun">
                <Table2 size={16} aria-hidden="true" /> Tablo
              </button>
            </div>
            <label className="row small muted">
              <ArrowDownUp size={16} aria-hidden="true" /> Sırala
              <select className="select input-sm" style={{ width: 210 }} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="alaka">{query.trim() ? 'En alakalı' : 'Varsayılan (stok kodu)'}</option>
                <option value="sku">Stok kodu</option>
                <option value="spread">En büyük fiyat farkı</option>
                <option value="stok">En büyük stok farkı</option>
                <option value="buybox">En çok buybox kaybı</option>
                <option value="min">En düşük fiyat</option>
              </select>
            </label>
          </div>

          {found.partial && filtered.length > 0 && (
            <Notice tone="info">
              Bütün kelimeleri içeren ürün yok; bir kelimesi eksik kalan en yakın sonuçlar gösteriliyor.
            </Notice>
          )}
          {!rows && !error ? (
            <div className="stack">
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="skeleton" style={{ height: 160 }} />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="card empty">
              <PackageSearch size={40} aria-hidden="true" />
              <strong>{!rows?.length ? 'Henüz ürün çekilmedi' : found.terms.length ? `"${query.trim()}" için ürün bulunamadı` : 'Bu filtreye uyan ürün yok'}</strong>
              <span>
                {!rows?.length
                  ? 'API bağlantılarını girin; ürünler birkaç dakika içinde gelir.'
                  : found.terms.length && activeFilters > 1
                    ? 'Sol taraftaki filtreler de sonucu daraltıyor olabilir; filtreleri temizleyip tekrar deneyin.'
                    : 'Daha az kelimeyle ya da stok kodunun bir kısmıyla deneyin.'}
              </span>
            </div>
          ) : (
            <>
              {view === 'tablo' ? (
                <ProductTable rows={visible} stores={tableStores} selected={selected} pending={pending} actions={actions} terms={found.terms} />
              ) : (
                <div className={`pcard-list${dragging ? ' is-dragging' : ''}`}>
                  {visible.map((r) => (
                    <ProductCard key={r.sku} row={r} selected={selected.has(r.sku)} pending={pending} actions={actions} terms={found.terms} />
                  ))}
                </div>
              )}
              <Pager page={page} pages={pages} total={filtered.length} size={size} onPage={setPage} onSize={setSize} />
            </>
          )}

          {(selected.size > 0 || pending.size > 0) && (
            <div className="bulk-bar" role="region" aria-label="Seçim ve bekleyen değişiklikler">
              {pending.size > 0 && (
                <>
                  <span>
                    <strong>{pendingLabel || pending.size}</strong> değişikliği bekliyor
                  </span>
                  <button type="button" className="btn btn-sm btn-ghost" style={{ color: '#fff' }} onClick={() => setPending(new Map())}>
                    <Trash2 size={15} aria-hidden="true" /> Sil
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => setPreview(pendingRequests)} disabled={!pendingRequests.length}>
                    <Send size={18} aria-hidden="true" /> Önizle ve gönder
                  </button>
                </>
              )}
              {pending.size > 0 && selected.size > 0 && <span className="bar-sep" aria-hidden="true" />}
              {selected.size > 0 && (
                <>
                  <span>
                    <strong>{selected.size}</strong> ürün seçili
                  </span>
                  <button type="button" className="btn btn-sm btn-ghost" style={{ color: '#fff' }} onClick={() => setSelected(new Set())}>
                    Seçimi kaldır
                  </button>
                  <span className="spacer" />
                  <button type="button" className="btn btn-sm" disabled={!ruleTargets.length} onClick={() => setRuleFor({ listings: ruleTargets, defaults: { minPrice: null, maxPrice: null } })}>
                    <Bot size={16} aria-hidden="true" /> Rekabet kuralı ({ruleTargets.length} ilan)
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setBulk(true)}>
                    <Wand2 size={16} aria-hidden="true" /> Toplu fiyat
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setStockFor(selectedRows)}>
                    <Boxes size={16} aria-hidden="true" /> Toplu stok
                  </button>
                </>
              )}
            </div>
          )}
        </section>
      </div>

      {openRow && <ProductDrawer session={session} row={openRow} onClose={() => setOpen(null)} onChanged={load} onPreview={(reqs) => setPreview(reqs)} />}
      {bulk && (
        <BulkModal
          session={session}
          rows={selectedRows}
          rules={rules}
          onClose={() => setBulk(false)}
          onPreview={(reqs) => {
            setBulk(false);
            setPreview(reqs);
          }}
        />
      )}
      {stockFor && (
        <StockModal
          session={session}
          rows={stockFor}
          onClose={() => setStockFor(null)}
          onPreview={(reqs) => {
            setStockFor(null);
            setPreview(reqs);
          }}
        />
      )}
      {preview && (
        <PreviewModal
          session={session}
          requests={preview}
          onClose={() => setPreview(null)}
          onSubmitted={(jobId) => {
            setPreview(null);
            setPending(new Map());
            setSelected(new Set());
            setOpen(null);
            onJob(jobId);
          }}
        />
      )}
      {ruleFor && (
        <RuleModal
          session={session}
          listings={ruleFor.listings}
          defaults={ruleFor.defaults}
          auto={auto}
          onClose={() => setRuleFor(null)}
          onSaved={() => {
            setRuleFor(null);
            load();
          }}
        />
      )}
      {merge && mergeRow && (
        <Confirm
          title="İlanları birleştir"
          message={
            merge.payload.all ? (
              <>
                <strong>{rows?.find((r) => r.sku === merge.payload.fromSku)?.title || merge.payload.fromSku}</strong> (<code>{merge.payload.fromSku}</code>) ürününün{' '}
                <strong>{merge.payload.all.length} ilanı</strong>, <strong>{mergeRow.title || mergeRow.sku}</strong> (<code>{mergeRow.sku}</code>) ürününün kartına taşınsın mı? Pazaryerinde hiçbir şey
                değişmez; yalnızca panelde aynı ürün sayılır. Geri almak için ilanların menüsündeki "Ayır" kullanılır.
              </>
            ) : (
            <>
              <strong>{storeLabel(merge.payload.store as ListingView['store'])}</strong> mağazasındaki <code>{merge.payload.stockCode}</code> kodlu ilan,{' '}
              <strong>{mergeRow.title || mergeRow.sku}</strong> (<code>{mergeRow.sku}</code>) ürününün kartına taşınsın mı? Pazaryerinde hiçbir şey değişmez; yalnızca panelde aynı ürün sayılır. Kutunun
              menüsündeki "Ayır" ile geri alınır.
            </>
            )
          }
          confirmLabel="Birleştir"
          onClose={() => setMerge(null)}
          onConfirm={() => {
            const m = merge;
            setMerge(null);
            if (m.payload.all) void saveMany(m.payload.all, m.targetSku, `${m.payload.all.length} ilan ürüne bağlandı`);
            else void saveMap(m.payload.store, m.payload.stockCode, m.targetSku, 'İlan ürüne bağlandı');
          }}
        />
      )}
      {sendFor && <SendProductModal listing={sendFor.listing} row={sendFor.row} onClose={() => setSendFor(null)} />}
      {linkFor && rows && (
        <LinkModal
          listing={linkFor.listing}
          row={linkFor.row}
          rows={rows}
          onClose={() => setLinkFor(null)}
          onPick={(target) => {
            const { listing: l, row } = linkFor;
            setLinkFor(null);
            if (l) {
              void saveMap(l.store, l.stockCode, target, 'İlan ürüne bağlandı');
              return;
            }
            const all = uniqueCodes(row);
            void saveMany(all, target, `${all.length} ilan ürüne bağlandı`);
          }}
        />
      )}
    </>
  );
}

function FilterOption({ label, count, active, onClick, logo }: { label: string; count?: number; active: boolean; onClick: () => void; logo?: string }) {
  return (
    <button type="button" className="filter-option" aria-pressed={active} onClick={onClick}>
      <span className="store-logo">
        {logo && <img src={logo} alt="" width={22} height={22} />}
        {label}
      </span>
      {count !== undefined && <span className="count">{count.toLocaleString('tr-TR')}</span>}
    </button>
  );
}

/** Sürükle-bırakın klavye ile de yapılabilen karşılığı: hedef ürünü arayıp seçmek. */
function LinkModal({ listing, row, rows, onClose, onPick }: { listing: ListingView | null; row: CatalogRow; rows: CatalogRow[]; onClose: () => void; onPick: (sku: string) => void }) {
  const fromSku = row.sku;
  const [q, setQ] = useState('');
  const search = useMemo(() => createSearch(rows.filter((r) => r.sku !== fromSku), describeRow), [rows, fromSku]);
  const matches = useMemo(() => (q.trim().length < 2 ? [] : search(q).items.slice(0, 12)), [q, search]);
  return (
    <Modal title={listing ? 'İlanı başka ürüne bağla' : 'Bütün ilanları başka ürüne bağla'} onClose={onClose}>
      {listing ? (
        <p>
          {storeLabel(listing.store)} · <code>{listing.stockCode}</code> hangi ürünün kartında görünsün?
        </p>
      ) : (
        <p>
          <strong>{row.title || row.sku}</strong> (<code>{row.sku}</code>) ürününün <strong>{row.listings.length} ilanı</strong> hangi ürünün kartına taşınsın? Pazaryerinde hiçbir şey değişmez.
        </p>
      )}
      <label className="search-box">
        <span className="visually-hidden">Ürün ara</span>
        <Search size={18} aria-hidden="true" />
        <input className="input" data-autofocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Stok kodu ya da ürün adı (en az 2 harf)" />
      </label>
      <div className="stack" style={{ gap: 6 }}>
        {matches.map((r) => (
          <button key={r.sku} type="button" className="filter-option" onClick={() => onPick(r.sku)} style={{ border: '1px solid var(--color-border-soft)' }}>
            <span style={{ display: 'grid', textAlign: 'left' }}>
              <strong>{r.title || r.sku}</strong>
              <span className="product-sku">{r.sku}</span>
            </span>
            <Link2 size={16} aria-hidden="true" />
          </button>
        ))}
        {q.trim().length >= 2 && !matches.length && <p className="hint">Eşleşen ürün yok.</p>}
      </div>
    </Modal>
  );
}

/** Bekleyen değişikliği günceller; fiyatı da stoğu da kalmayan ilan listeden çıkar. */
function withPending(map: Map<string, Pending>, id: string, patch: Pending): Map<string, Pending> {
  const next = new Map(map);
  const cur = { ...(next.get(id) ?? {}) };
  if ('sale' in patch) cur.sale = patch.sale;
  if ('qty' in patch) cur.qty = patch.qty;
  if (cur.sale === undefined && cur.qty === undefined) next.delete(id);
  else next.set(id, cur);
  return next;
}
