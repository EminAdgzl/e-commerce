import { Bot, ChevronDown, ChevronRight, ExternalLink, ImageOff, Pencil, Play, Search, Send, Trash2, Trophy } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import type { Opportunity } from '../../server/catalog.ts';
import type { Store } from '../../server/domain.ts';
import { api, type CompetitionRow, type PriceRequest, type Session } from './api.ts';
import { PreviewModal } from './PreviewModal.tsx';
import { RuleModal, type AutoStatus } from './RuleModal.tsx';
import { createSearch } from './search.ts';
import { ago, BRAND_LABEL_OF, Confirm, formatTl, Highlight, marketplaceLabel, Notice, Pager, pct, Spinner, usePageSize, useToast, when } from './ui.tsx';

type Tab = 'kural' | Opportunity;
const TABS: Array<{ id: Tab; label: string; tone: string; help: string }> = [
  { id: 'kayip', label: 'Buybox kaybı', tone: 'tone-bad', help: 'Buybox başka satıcıda. Kural kurun ya da hedef fiyatı seçip gönderin.' },
  { id: 'artis-firsati', label: 'Artırma fırsatı', tone: 'tone-good', help: 'Buybox sizde ve en yakın rakip belirgin pahalı: fiyat rakibin altına kadar çıkarılabilir.' },
  { id: 'kural', label: 'Kurallı', tone: 'tone-info', help: 'Rekabet kuralı olan ilanlar: hedef fiyat, kaç TL değişeceği ve son otomatik işlem.' },
  { id: 'kazanildi', label: 'Buybox sizde', tone: 'tone-neutral', help: 'Birden çok satıcı var ve buybox sizde.' },
  { id: 'tek-satici', label: 'Tek satıcı', tone: 'tone-neutral', help: 'Bu üründe başka satıcı yok; kural varsa fiyat tavana çıkar.' },
];
type Sort = 'alaka' | 'fark' | 'degisim' | 'sku';

const id = (r: { store: string; key: string }) => `${r.store}\u0000${r.key}`;
const isTab = (v: string | null): v is Tab => TABS.some((t) => t.id === v);

export function CompetitionPage({ session, params, onJob }: { session: Session; params: URLSearchParams; onJob: (id: number) => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<CompetitionRow[] | null>(null);
  const [auto, setAuto] = useState<AutoStatus | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>(isTab(params.get('tab')) ? (params.get('tab') as Tab) : 'kayip');
  const [store, setStore] = useState<Store | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('alaka');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [size, setSize] = usePageSize('rekabet.sayfa', 50);
  const [preview, setPreview] = useState<PriceRequest[] | null>(null);
  const [ruleFor, setRuleFor] = useState<CompetitionRow[] | null>(null);
  const [confirmAuto, setConfirmAuto] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const admin = session.user?.isAdmin === true;
  const canUpdate = session.user?.canUpdate === true;

  const load = useCallback(
    () =>
      api<{ rows: CompetitionRow[]; auto: AutoStatus }>('/api/competition')
        .then((r) => {
          setRows(r.rows);
          setAuto(r.auto);
        })
        .catch((e: Error) => setError(e.message)),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (isTab(params.get('tab'))) setTab(params.get('tab') as Tab);
  }, [params]);

  const stores = useMemo(() => [...new Set((rows ?? []).map((r) => r.store))], [rows]);
  const perStore = useMemo(
    () =>
      stores.map((s) => {
        const list = (rows ?? []).filter((r) => r.store === s && r.kind !== 'tek-satici');
        return { store: s, total: list.length, won: list.filter((r) => r.rank === 1).length };
      }),
    [rows, stores],
  );
  const lastCheck = useMemo(() => Math.max(0, ...(rows ?? []).map((r) => r.checkedAt)), [rows]);
  const inTab = (r: CompetitionRow, t: Tab) => (t === 'kural' ? r.rule !== null : r.kind === t);
  const search = useMemo(() => createSearch(rows ?? [], (r) => ({ texts: [r.title], codes: [r.sku, r.key, r.listing.stockCode, r.listing.barcode] })), [rows]);
  const found = useMemo(() => search(query), [search, query]);
  const list = useMemo(() => {
    const out = found.items.filter((r) => inTab(r, tab) && (!store || r.store === store));
    const delta = (r: CompetitionRow) => (r.suggestion !== null && r.ourPrice !== null ? Math.abs(r.suggestion - r.ourPrice) : -1);
    // "Alakalı": arama varken arama puanı sırası, yoksa buybox farkı.
    if (sort === 'fark' || (sort === 'alaka' && !found.terms.length)) out.sort((a, b) => Math.abs(b.gapPct ?? 0) - Math.abs(a.gapPct ?? 0));
    if (sort === 'degisim') out.sort((a, b) => delta(b) - delta(a));
    if (sort === 'sku') out.sort((a, b) => a.sku.localeCompare(b.sku, 'tr'));
    return out;
  }, [found, tab, store, sort]);
  useEffect(() => {
    setPage(0);
    setSelected(new Set());
  }, [tab, store, size, query, sort]);
  const visible = list.slice(page * size, page * size + size);
  const chosen = list.filter((r) => selected.has(id(r)));
  const sendable = (r: CompetitionRow) => canUpdate && r.suggestion !== null && r.suggestion !== r.ourPrice && r.canWrite && !r.writeBlock;
  const chosenSendable = chosen.filter(sendable);
  // Sekme sayıları aramayı da hesaba katar: aranan ilan hangi sekmedeyse orada görünür.
  const count = (t: Tab) => found.items.filter((r) => inTab(r, t) && (!store || r.store === store)).length;
  const toggle = (key: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  async function toggleAuto(on: boolean) {
    setBusy(true);
    try {
      const r = await api<{ auto: AutoStatus; sent: number }>('/api/competition/auto', { enabled: on });
      setAuto(r.auto);
      toast(on ? `Otomatik fiyatlandırma açıldı${r.sent ? `; ${r.sent} fiyat gönderildi` : ''}` : 'Otomatik fiyatlandırma kapatıldı');
      void load();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  async function runNow() {
    setBusy(true);
    try {
      const r = await api<{ sent: number }>('/api/competition/run', {});
      toast(r.sent ? `${r.sent} fiyat gönderildi` : 'Kurallar çalıştı; gönderilecek fiyat yok');
      void load();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Rekabet</h1>
          <p className="page-sub">Trendyol ve Hepsiburada buybox bilgisi 15 dakikada bir sorulur{lastCheck ? ` · son sorgu ${ago(lastCheck)}` : ''}.</p>
        </div>
        <section className={`auto-pill${auto?.enabled ? ' is-on' : ''}`} aria-label="Otomatik fiyatlandırma">
          <Bot size={20} aria-hidden="true" className="auto-pill-icon" />
          <div className="auto-pill-text">
            <strong>Otomatik fiyatlandırma</strong>
            <span>
              {auto ? `${auto.active} ilanda kural` : '—'}
              {auto?.updatedBy ? ` · ${auto.enabled ? 'açan' : 'kapatan'} ${auto.updatedBy}, ${when(auto.updatedAt)}` : ''}
            </span>
          </div>
          {admin ? (
            <button type="button" role="switch" aria-checked={auto?.enabled ?? false} className="switch" disabled={busy || !auto} onClick={() => setConfirmAuto(!auto?.enabled)} aria-label="Otomatik fiyatlandırmayı aç/kapat">
              <span className="switch-knob" />
            </button>
          ) : (
            <span className={`badge ${auto?.enabled ? 'tone-good' : 'tone-neutral'}`}>{auto?.enabled ? 'Açık' : 'Kapalı'}</span>
          )}
          {canUpdate && (
            <button type="button" className="btn btn-sm" disabled={busy || !auto?.active} onClick={runNow} title="Kuralları şimdi çalıştır">
              {busy ? <Spinner size={16} /> : <Play size={16} aria-hidden="true" />} Çalıştır
            </button>
          )}
        </section>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}

      <div className="card toolbar">
        <div className="seg-tabs" role="tablist" aria-label="Liste">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" className="seg-tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label}
              <span className={`seg-count ${count(t.id) && t.id !== 'kazanildi' && t.id !== 'tek-satici' ? t.tone : ''}`}>{count(t.id).toLocaleString('tr-TR')}</span>
            </button>
          ))}
        </div>
        <div className="toolbar-row">
          <div className="store-pills" role="group" aria-label="Mağaza">
            <button type="button" className="store-pill" aria-pressed={store === null} onClick={() => setStore(null)}>
              Hepsi
            </button>
            {perStore.map((s) => (
              <button key={s.store} type="button" className="store-pill" aria-pressed={store === s.store} onClick={() => setStore(store === s.store ? null : s.store)} title={`${s.won} / ${s.total} rekabetli ilanda buybox sizde`}>
                <img src={`/logos/${s.store}.png`} alt="" width={18} height={18} />
                {marketplaceLabel(s.store)}
                {BRAND_LABEL_OF(s.store) !== 'Remaks' && <span className="store-pill-brand">{BRAND_LABEL_OF(s.store)}</span>}
                <span className={`store-pill-rate${s.total && s.won / s.total < 0.5 ? ' is-low' : ''}`}>{s.total ? `%${Math.round((s.won / s.total) * 100)}` : '—'}</span>
              </button>
            ))}
          </div>
          <span className="spacer" />
          <label className="search-box toolbar-search">
            <span className="visually-hidden">Ara</span>
            <Search size={16} aria-hidden="true" />
            <input className="input input-sm" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ürün adı, stok kodu, barkod" onKeyDown={(e) => e.key === 'Escape' && setQuery('')} />
          </label>
          <label className="row small muted" style={{ gap: 6 }}>
            Sırala
            <select className="select input-sm" style={{ width: 170 }} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="alaka">{query.trim() ? 'En alakalı' : 'Buybox farkı'}</option>
              <option value="fark">Buybox farkı</option>
              <option value="degisim">Değişim tutarı</option>
              <option value="sku">Stok kodu</option>
            </select>
          </label>
        </div>
      </div>
      <p className="hint tab-help">
        {TABS.find((t) => t.id === tab)!.help}
        <span className="ladder-legend" aria-hidden="true">
          <i className="lg-zone" /> taban–tavan <i className="lg-us" /> siz <i className="lg-bb" /> buybox <i className="lg-target" /> hedef
        </span>
      </p>

      {!rows ? (
        <div className="skeleton" style={{ height: 300 }} />
      ) : list.length === 0 ? (
        <div className="card empty">
          <Trophy size={40} aria-hidden="true" />
          <strong>{query ? `"${query.trim()}" bu listede yok` : 'Bu listede ilan yok'}</strong>
          {query && <span>Başka sekmede olabilir; sekmelerdeki sayılar bu aramanın sonuçlarını gösterir.</span>}
          {tab === 'kural' && !query && <span>Buybox kaybı listesinde ilanları seçip "Kural ata" deyin.</span>}
          {perStore.length === 0 && <span>Buybox bilgisi henüz yok. Trendyol ya da Hepsiburada bağlıysa ilk sorgu çekimden sonra yapılır.</span>}
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="data data-compact">
              <thead>
                <tr>
                  <th className="sel stick-0">
                    <input
                      type="checkbox"
                      aria-label="Bu sayfadakilerin hepsini seç"
                      checked={visible.length > 0 && visible.every((r) => selected.has(id(r)))}
                      onChange={(e) =>
                        setSelected((s) => {
                          const next = new Set(s);
                          for (const r of visible) e.target.checked ? next.add(id(r)) : next.delete(id(r));
                          return next;
                        })
                      }
                    />
                  </th>
                  <th className="stick-1">Ürün</th>
                  <th>Durum</th>
                  <th className="right">Fiyatınız</th>
                  <th className="right">Buybox</th>
                  <th>Fiyat konumu</th>
                  <th className="right">Hedef</th>
                  <th>Kural</th>
                  <th className="right">
                    <span className="visually-hidden">İşlem</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const k = id(r);
                  const open = expanded === k;
                  const target = r.suggestion;
                  const delta = target !== null && r.ourPrice !== null ? target - r.ourPrice : null;
                  const floor = r.rule?.minPrice ?? r.productMin;
                  const ceil = r.rule?.maxPrice ?? r.productMax;
                  const pos = position(r);
                  return (
                    <Fragment key={k}>
                      <tr className={selected.has(k) ? 'is-selected' : ''}>
                        <td className="sel stick-0">
                          <input type="checkbox" aria-label={`${r.sku} seç`} checked={selected.has(k)} onChange={() => toggle(k)} />
                        </td>
                        <td className="stick-1">
                          <div className="comp-product">
                            {r.competitors.length > 0 ? (
                              <button type="button" className="icon-btn icon-btn-sm" aria-expanded={open} aria-label={`${r.competitors.length} satıcıyı göster`} onClick={() => setExpanded(open ? null : k)}>
                                {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                              </button>
                            ) : (
                              <span className="icon-btn-sm" aria-hidden="true" />
                            )}
                            <span className="thumb thumb-sm" style={r.imageUrl ? { backgroundImage: `url("${r.imageUrl}")` } : undefined}>
                              {!r.imageUrl && <ImageOff size={14} aria-hidden="true" />}
                            </span>
                            <div className="comp-product-text">
                              <a href={`#/fiyatlar?sku=${encodeURIComponent(r.sku)}`} className="comp-title" title={r.title}>
                                <Highlight text={r.title || r.sku} terms={found.terms} />
                              </a>
                              <span className="comp-sub">
                                <img src={`/logos/${r.store}.png`} alt="" width={16} height={16} />
                                {marketplaceLabel(r.store)}
                                {BRAND_LABEL_OF(r.store) !== 'Remaks' && <span className="badge tone-gold chip-brand">{BRAND_LABEL_OF(r.store)}</span>}
                                <span className="product-sku">{r.sku}</span>
                              </span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className={`badge ${pos.tone}`}>{pos.label}</span>
                          {pos.note && <div className="hint nowrap">{pos.note}</div>}
                        </td>
                        <td className="right num">
                          <strong className="price-lg">{formatTl(r.ourPrice)}</strong>
                        </td>
                        <td className="right num">
                          {formatTl(r.buyboxPrice)}
                          {r.nextPrice !== null && r.rank === 1 && <div className="hint">2. {formatTl(r.nextPrice)}</div>}
                        </td>
                        <td>
                          <PriceLadder floor={floor} ceil={ceil} ours={r.ourPrice} buybox={r.buyboxPrice} target={target} />
                        </td>
                        <td className="right num">
                          {target !== null ? (
                            <>
                              <strong>{formatTl(target)}</strong>
                              {delta !== null && delta !== 0 && <div className={delta < 0 ? 'delta down' : 'delta up'}>{delta < 0 ? `↓ ${formatTl(-delta)}` : `↑ ${formatTl(delta)}`}</div>}
                              {r.rule?.result.clamped && <div className="hint">{r.rule.result.clamped === 'taban' ? 'tabanda durur' : 'tavanda durur'}</div>}
                            </>
                          ) : (
                            <span className="muted" title={r.suggestionNote}>
                              —
                            </span>
                          )}
                        </td>
                        <td className="comp-rule">
                          {r.rule ? (
                            <>
                              <span className={`badge ${r.rule.enabled ? 'tone-info' : 'tone-neutral'}`}>
                                <Bot size={12} aria-hidden="true" /> {r.rule.target === 'alti' ? `${formatTl(r.rule.step)} altı` : r.rule.target === 'ustu' ? `${formatTl(r.rule.step)} üstü` : 'eşitle'}
                                {!r.rule.enabled && ' · kapalı'}
                              </span>
                              <div className="hint clamp-1" title={r.rule.lastResult || r.suggestionNote}>
                                {r.rule.lastRunAt ? `${ago(r.rule.lastRunAt)}: ` : ''}
                                {r.rule.lastResult || r.suggestionNote}
                              </div>
                            </>
                          ) : (
                            <div className="hint clamp-2" title={r.writeBlock ?? r.suggestionNote}>
                              {r.writeBlock ?? (r.suggestionNote || 'Kural yok')}
                            </div>
                          )}
                        </td>
                        <td className="right">
                          <div className="row-actions">
                            {canUpdate && r.canWrite && (
                              <button type="button" className="icon-btn icon-btn-sm" title={r.rule ? 'Kuralı düzenle' : 'Kural kur'} aria-label={r.rule ? 'Kuralı düzenle' : 'Kural kur'} onClick={() => setRuleFor([r])}>
                                {r.rule ? <Pencil size={16} /> : <Bot size={16} />}
                              </button>
                            )}
                            {sendable(r) && (
                              <button type="button" className="icon-btn icon-btn-sm is-primary" title={`Hedefi gönder: ${formatTl(target)}`} aria-label="Hedef fiyatı gönder" onClick={() => setPreview([{ store: r.store, key: r.key, newSale: target!, newList: null }])}>
                                <Send size={16} />
                              </button>
                            )}
                            {r.productUrl && (
                              <a className="icon-btn icon-btn-sm" href={r.productUrl} target="_blank" rel="noreferrer noopener" title="Pazaryerinde aç" aria-label="Pazaryerinde aç">
                                <ExternalLink size={16} />
                              </a>
                            )}
                          </div>
                        </td>
                      </tr>
                      {open && (
                        <tr className="sub-row">
                          <td colSpan={9}>
                            <ol className="rivals">
                              {r.competitors.map((c) => (
                                <li key={`${c.rank}${c.merchant}`} className={c.isUs ? 'is-us' : ''}>
                                  <span className="rival-rank">{c.rank}</span>
                                  <span className="rival-name">{c.isUs ? `${c.merchant || 'Mağazanız'} (siz)` : c.merchant}</span>
                                  <strong className="num">{formatTl(c.price)}</strong>
                                  {c.rating != null && <span className="muted small">★ {c.rating}</span>}
                                  {c.dispatchDays != null && <span className="muted small">{c.dispatchDays} gün kargo</span>}
                                </li>
                              ))}
                            </ol>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pager page={page} pages={Math.ceil(list.length / size)} total={list.length} size={size} onPage={setPage} onSize={setSize} />
        </>
      )}

      {chosen.length > 0 && (
        <div className="bulk-bar">
          <span>
            <strong>{chosen.length}</strong> ilan seçili
          </span>
          <button type="button" className="btn btn-sm btn-ghost" style={{ color: '#fff' }} onClick={() => setSelected(new Set())}>
            Seçimi kaldır
          </button>
          <span className="spacer" />
          {canUpdate && chosen.some((r) => r.rule) && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={async () => {
                await api('/api/competition/rules/delete', { items: chosen.map((r) => ({ store: r.store, key: r.key })) }).catch((e: Error) => toast(e.message, true));
                setSelected(new Set());
                void load();
              }}
            >
              <Trash2 size={15} aria-hidden="true" /> Kuralı kaldır
            </button>
          )}
          {canUpdate && (
            <button type="button" className="btn btn-sm" onClick={() => setRuleFor(chosen.filter((r) => r.canWrite))}>
              <Bot size={16} aria-hidden="true" /> Kural ata
            </button>
          )}
          <button type="button" className="btn btn-primary" disabled={!chosenSendable.length} onClick={() => setPreview(chosenSendable.map((r) => ({ store: r.store, key: r.key, newSale: r.suggestion!, newList: null })))}>
            <Send size={18} aria-hidden="true" /> Hedefleri gönder ({chosenSendable.length})
          </button>
        </div>
      )}

      {ruleFor && ruleFor.length > 0 && (
        <RuleModal
          session={session}
          listings={ruleFor.map((r) => r.listing)}
          defaults={{ minPrice: ruleFor.length === 1 ? ruleFor[0]!.productMin : null, maxPrice: ruleFor.length === 1 ? ruleFor[0]!.productMax : null }}
          auto={auto}
          onClose={() => setRuleFor(null)}
          onSaved={() => {
            setRuleFor(null);
            setSelected(new Set());
            void load();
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
            setSelected(new Set());
            onJob(jobId);
          }}
        />
      )}
      {confirmAuto !== null && (
        <Confirm
          title={confirmAuto ? 'Otomatik fiyatlandırma açılsın mı?' : 'Otomatik fiyatlandırma kapatılsın mı?'}
          message={
            confirmAuto ? (
              <>
                Kurallı <strong>{auto?.active ?? 0}</strong> ilanın fiyatı her buybox sorgusunda (15 dakikada bir) taban ile tavan arasında rakibe göre kendiliğinden gönderilecek. Açar açmaz kurallar bir
                kez çalışır. %50'den büyük değişiklikler gönderilmez. Bütün gönderimler Güncellemeler sayfasında "Otomatik rekabet" adıyla görünür.
              </>
            ) : (
              'Kurallar hedef fiyatı hesaplamaya devam eder ama hiçbir fiyat gönderilmez.'
            )
          }
          confirmLabel={confirmAuto ? 'Aç' : 'Kapat'}
          danger={!confirmAuto}
          onClose={() => setConfirmAuto(null)}
          onConfirm={() => {
            const on = confirmAuto;
            setConfirmAuto(null);
            void toggleAuto(on);
          }}
        />
      )}
    </>
  );
}

/** Buybox'taki yerimiz; fiyatımız buybox'tan düşükse sıra kaybı fiyat dışı sebeptendir. */
function position(r: CompetitionRow): { label: string; tone: string; note: string } {
  if (r.rank === 1) {
    if (r.sellerCount === 1 || r.listing.buybox?.hasMultiple === false) return { label: 'Tek satıcı', tone: 'tone-neutral', note: '' };
    return { label: 'Buybox sizde', tone: 'tone-good', note: r.nextPrice !== null && r.ourPrice !== null ? `rakip ${formatTl(r.nextPrice - r.ourPrice)} pahalı` : '' };
  }
  if (r.gap !== null && r.gap > 0) return { label: `${r.rank}. sıra`, tone: 'tone-bad', note: `${formatTl(r.gap)} pahalı (${pct(r.gapPct, 0)})` };
  if (r.gap !== null) return { label: `${r.rank}. sıra`, tone: 'tone-warn', note: r.gap === 0 ? 'fiyat eşit; kargo/puan' : `${formatTl(-r.gap)} ucuz; kargo/puan` };
  return { label: `${r.rank ?? '?'}. sıra`, tone: 'tone-warn', note: '' };
}

/**
 * Fiyat konumu: taban–tavan aralığı (yeşil bant), buybox (altın), bizim fiyat (siyah) ve hedef (mavi halka) tek çizgide.
 * Kaç TL ineceği ya da çıkacağı ok ile görünür.
 */
export function PriceLadder({ floor, ceil, ours, buybox, target }: { floor: number | null; ceil: number | null; ours: number | null; buybox: number | null; target: number | null }) {
  const values = [floor, ceil, ours, buybox, target].filter((v): v is number => v !== null && v > 0);
  if (values.length < 2) return <span className="muted">—</span>;
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const pad = Math.max((hi - lo) * 0.12, hi * 0.01);
  lo -= pad;
  hi += pad;
  const at = (v: number) => `${(((v - lo) / (hi - lo)) * 100).toFixed(1)}%`;
  const label = [
    ours !== null && `Fiyatınız ${formatTl(ours)}`,
    buybox !== null && `buybox ${formatTl(buybox)}`,
    target !== null && `hedef ${formatTl(target)}`,
    floor !== null && `taban ${formatTl(floor)}`,
    ceil !== null && `tavan ${formatTl(ceil)}`,
  ]
    .filter(Boolean)
    .join(', ');
  const move = ours !== null && target !== null && target !== ours ? { left: at(Math.min(ours, target)), right: `calc(100% - ${at(Math.max(ours, target))})` } : null;
  return (
    <div className="ladder" role="img" aria-label={label} title={label}>
      <div className="ladder-track">
        {(floor !== null || ceil !== null) && <span className="ladder-zone" style={{ left: floor !== null ? at(floor) : 0, right: ceil !== null ? `calc(100% - ${at(ceil)})` : 0 }} />}
        {move && <span className={`ladder-move${target! < ours! ? ' down' : ' up'}`} style={move} />}
        {buybox !== null && <span className="ladder-mark bb" style={{ left: at(buybox) }} />}
        {ours !== null && <span className="ladder-mark us" style={{ left: at(ours) }} />}
        {target !== null && target !== ours && <span className="ladder-mark target" style={{ left: at(target) }} />}
      </div>
      <div className="ladder-ends num">
        <span>{floor !== null ? `taban ${formatTl(floor)}` : 'taban yok'}</span>
        <span>{ceil !== null ? `tavan ${formatTl(ceil)}` : ''}</span>
      </div>
    </div>
  );
}
