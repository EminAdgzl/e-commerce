import { Bot, ChevronDown, ChevronRight, ClipboardList, RefreshCw, User } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Store } from '../../server/domain.ts';
import { api } from './api.ts';
import { AUTO_USER, jobBadge, StoreIcons } from './DashboardPage.tsx';
import { BRAND_LABEL_OF, formatTl, marketplaceLabel, Notice, pct, Spinner, StoreLogo, useToast, when } from './ui.tsx';
import type { UploadRow } from '../../server/listing/service.ts';

interface Job {
  id: number;
  created_at: number;
  created_by: string;
  note: string;
  status: string;
  finished_at: number | null;
  total: number;
  ok: number;
  verified: number;
  failed: number;
  pending: number;
  unknown: number;
  stock_items: number | null;
  stores: string | null;
}

interface Item {
  id: number;
  store: Store;
  kind: 'fiyat' | 'stok';
  oldQty: number | null;
  newQty: number | null;
  key: string;
  stockCode: string;
  title: string;
  oldSale: number | null;
  newSale: number;
  newList: number | null;
  status: string;
  message: string;
  sentAt: number | null;
  updatedAt: number;
}

export const ITEM_STATUS: Record<string, { label: string; tone: string; help: string }> = {
  gonderilmedi: { label: 'Sırada', tone: 'tone-neutral', help: 'Birkaç saniye içinde gönderilecek' },
  iletildi: { label: 'İletildi', tone: 'tone-info', help: 'Pazaryeri işliyor; sonuç bekleniyor' },
  basarili: { label: 'Kabul edildi', tone: 'tone-good', help: 'Pazaryeri kabul etti; değişikliğin görünmesi bekleniyor' },
  dogrulandi: { label: 'Doğrulandı', tone: 'tone-good', help: 'Yeni değer pazaryerinde görüldü' },
  hata: { label: 'Reddedildi', tone: 'tone-bad', help: 'Pazaryeri kabul etmedi' },
  yansimadi: { label: 'Yansımadı', tone: 'tone-warn', help: 'Kabul edildi ama fiyat görünmedi' },
  belirsiz: { label: 'Belirsiz', tone: 'tone-warn', help: 'Sonuç alınamadı; satıcı panelinden kontrol edin' },
};

type Filter = 'hepsi' | 'elle' | 'oto' | 'sorunlu';
const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'hepsi', label: 'Hepsi' },
  { id: 'elle', label: 'Elle' },
  { id: 'oto', label: 'Otomatik' },
  { id: 'sorunlu', label: 'Sorunlu' },
];
const problem = (j: Job) => j.failed + j.unknown > 0;

const dayFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'Europe/Istanbul' });
const timeFmt = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
const dayKey = (ms: number) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
function dayLabel(ms: number): string {
  const today = dayKey(Date.now());
  const yesterday = dayKey(Date.now() - 86_400_000);
  const k = dayKey(ms);
  return k === today ? 'Bugün' : k === yesterday ? 'Dün' : dayFmt.format(ms);
}

export function JobsPage({ params }: { params: URLSearchParams }) {
  const toast = useToast();
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<number | null>(params.get('is') ? Number(params.get('is')) : null);
  const [filter, setFilter] = useState<Filter>(params.get('f') === 'sorunlu' ? 'sorunlu' : 'hepsi');
  const [items, setItems] = useState<Item[] | null>(null);
  const [checking, setChecking] = useState(false);
  const openRef = useRef<HTMLTableRowElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ jobs: Job[] }>('/api/jobs');
      setJobs(r.jobs);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (params.get('is')) setOpenId(Number(params.get('is')));
    if (params.get('f') === 'sorunlu') setFilter('sorunlu');
  }, [params]);

  useEffect(() => {
    setItems(null);
    if (openId === null) return;
    let alive = true;
    api<{ items: Item[] }>(`/api/jobs/items?id=${openId}`).then((r) => alive && setItems(r.items)).catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, [openId, jobs]);
  useEffect(() => {
    if (items && openRef.current) openRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [items]);

  // Bekleyen iş varken liste kendiliğinden yenilenir.
  const active = jobs?.some((j) => j.status === 'gonderiliyor' || j.status === 'bekliyor' || j.ok > j.verified);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void load(), 10_000);
    return () => clearInterval(t);
  }, [active, load]);

  const shown = useMemo(
    () => (jobs ?? []).filter((j) => (filter === 'oto' ? j.created_by === AUTO_USER : filter === 'elle' ? j.created_by !== AUTO_USER : filter === 'sorunlu' ? problem(j) : true)),
    [jobs, filter],
  );
  const counts = useMemo(
    () => ({
      hepsi: jobs?.length ?? 0,
      elle: jobs?.filter((j) => j.created_by !== AUTO_USER).length ?? 0,
      oto: jobs?.filter((j) => j.created_by === AUTO_USER).length ?? 0,
      sorunlu: jobs?.filter(problem).length ?? 0,
    }),
    [jobs],
  );

  let lastDay = '';
  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Güncellemeler</h1>
          <p className="page-sub">Gönderilen her fiyat, pazaryerinin cevabı ve sonraki çekimde doğrulanması.</p>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          disabled={checking}
          onClick={async () => {
            setChecking(true);
            try {
              await api('/api/jobs/check', {});
              await load();
              toast('Sonuçlar pazaryerlerine soruldu');
            } catch (e) {
              toast((e as Error).message, true);
            } finally {
              setChecking(false);
            }
          }}
        >
          {checking ? <Spinner size={16} /> : <RefreshCw size={16} aria-hidden="true" />} Sonuçları şimdi sor
        </button>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      <ProductUploads />
      {!jobs && !error && <div className="skeleton" style={{ height: 260 }} />}
      {jobs && jobs.length === 0 && (
        <div className="card empty">
          <ClipboardList size={40} aria-hidden="true" />
          <strong>Henüz fiyat gönderilmedi</strong>
          <span>Fiyatlar ya da Rekabet sayfasından değişiklik yapıp gönderdiğinizde burada görünür.</span>
        </div>
      )}
      {jobs && jobs.length > 0 && (
        <>
          <div className="seg-tabs" role="tablist" aria-label="Süzgeç" style={{ marginBottom: 12 }}>
            {FILTERS.map((f) => (
              <button key={f.id} type="button" role="tab" className="seg-tab" aria-selected={filter === f.id} onClick={() => setFilter(f.id)}>
                {f.label}
                <span className={`seg-count${f.id === 'sorunlu' && counts.sorunlu ? ' tone-bad' : ''}`}>{counts[f.id]}</span>
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <div className="card empty">
              <strong>Bu süzgece uyan gönderim yok</strong>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data data-compact jobs-table">
                <thead>
                  <tr>
                    <th style={{ width: 36 }}>
                      <span className="visually-hidden">Aç</span>
                    </th>
                    <th>Saat</th>
                    <th>Gönderen</th>
                    <th>Mağaza</th>
                    <th className="right">İlan</th>
                    <th>Sonuç</th>
                    <th>Durum</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((j) => {
                    const open = openId === j.id;
                    const d = dayKey(j.created_at);
                    const header = d !== lastDay;
                    lastDay = d;
                    const isAuto = j.created_by === AUTO_USER;
                    return (
                      <Fragment key={j.id}>
                        {header && (
                          <tr className="day-row">
                            <td colSpan={7}>{dayLabel(j.created_at)}</td>
                          </tr>
                        )}
                        <tr className={`clickable${open ? ' is-selected' : ''}`} onClick={() => setOpenId(open ? null : j.id)} ref={open ? openRef : undefined}>
                          <td>
                            <button type="button" className="icon-btn icon-btn-sm" aria-expanded={open} aria-label={`Gönderim #${j.id} ayrıntısı`} onClick={(e) => (e.stopPropagation(), setOpenId(open ? null : j.id))}>
                              {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            </button>
                          </td>
                          <td className="num nowrap">
                            <strong>{timeFmt.format(j.created_at)}</strong> <span className="muted small">#{j.id}</span>
                          </td>
                          <td>
                            <span className="who">
                              <span className={`who-icon${isAuto ? ' is-auto' : ''}`} aria-hidden="true">
                                {isAuto ? <Bot size={14} /> : <User size={14} />}
                              </span>
                              <span className="clamp-1">
                                {j.created_by}
                                {j.note && j.note !== 'Rekabet kuralı' && <span className="muted"> · {j.note}</span>}
                                {(j.stock_items ?? 0) > 0 && (
                                  <span className="badge tone-info job-kind">{j.stock_items === j.total ? 'Stok' : 'Fiyat + stok'}</span>
                                )}
                              </span>
                            </span>
                          </td>
                          <td>
                            <StoreIcons stores={j.stores} />
                          </td>
                          <td className="right num">{j.total}</td>
                          <td style={{ minWidth: 200 }}>
                            <ResultBar job={j} />
                          </td>
                          <td>
                            <span className={`badge ${jobBadge(j.status, j.failed + j.unknown).tone}`}>{jobBadge(j.status, j.failed + j.unknown).label}</span>
                          </td>
                        </tr>
                        {open && (
                          <tr className="sub-row">
                            <td colSpan={7}>
                              {!items ? (
                                <div className="card-pad">
                                  <Spinner />
                                </div>
                              ) : items.length === 0 ? (
                                <p className="card-pad muted">Kalem bulunamadı.</p>
                              ) : (
                                <ul className="job-items">
                                  {items.map((i) => {
                                    const s = ITEM_STATUS[i.status] ?? { label: i.status, tone: 'tone-neutral', help: '' };
                                    return (
                                      <li key={i.id} className="job-item">
                                        <img src={`/logos/${i.store}.png`} alt={`${marketplaceLabel(i.store)} ${BRAND_LABEL_OF(i.store)}`} width={20} height={20} title={`${marketplaceLabel(i.store)} ${BRAND_LABEL_OF(i.store)}`} />
                                        <span className="job-item-title">
                                          <span className="clamp-1" title={i.title}>
                                            {i.title || '—'}
                                          </span>
                                          <span className="product-sku">{i.stockCode}</span>
                                        </span>
                                        {i.kind === 'stok' ? (
                                          <span className="job-item-price num">
                                            <span className="badge tone-info">Stok</span>
                                            <span className="muted">{i.oldQty ?? '—'}</span>
                                            <span className="arrow">→</span>
                                            <strong className={i.newQty === 0 ? 'qty-zero' : ''}>{i.newQty ?? '—'} adet</strong>
                                          </span>
                                        ) : (
                                          <span className="job-item-price num">
                                            <span className="muted">{formatTl(i.oldSale)}</span>
                                            <span className="arrow">→</span>
                                            <strong>{formatTl(i.newSale)}</strong>
                                            {i.oldSale ? <span className={i.newSale < i.oldSale ? 'delta down' : 'delta up'}>{pct((i.newSale - i.oldSale) / i.oldSale)}</span> : null}
                                          </span>
                                        )}
                                        <span className="job-item-status">
                                          <span className={`badge ${s.tone}`} title={s.help}>
                                            {s.label}
                                          </span>
                                          <span className="hint clamp-1" title={i.message || s.help}>
                                            {i.message || s.help}
                                          </span>
                                        </span>
                                        <span className="hint nowrap">{when(i.updatedAt)}</span>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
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
          <p className="hint" style={{ marginTop: 8 }}>
            Son 50 gönderim gösteriliyor.
          </p>
        </>
      )}
    </>
  );
}

/** Kalemlerin sonucu tek çubukta: doğrulandı, kabul, bekliyor, belirsiz, ret. */
function ResultBar({ job: j }: { job: Job }) {
  const parts = [
    { n: j.verified, cls: 'ok', label: 'doğrulandı' },
    { n: j.ok - j.verified, cls: 'accepted', label: 'kabul' },
    { n: j.pending, cls: 'pending', label: 'bekliyor' },
    { n: j.unknown, cls: 'unknown', label: 'belirsiz' },
    { n: j.failed, cls: 'failed', label: 'reddedildi/yansımadı' },
  ].filter((p) => p.n > 0);
  const total = Math.max(j.total, 1);
  return (
    <div className="result">
      <div className="result-bar" aria-hidden="true">
        {parts.map((p) => (
          <span key={p.cls} className={`rb-${p.cls}`} style={{ width: `${(p.n / total) * 100}%` }} />
        ))}
      </div>
      <span className="result-text small">{parts.map((p) => `${p.n} ${p.label}`).join(' · ') || '—'}</span>
    </div>
  );
}

const UPLOAD_LABEL: Record<string, { label: string; tone: string }> = {
  gonderilmedi: { label: 'Sırada', tone: 'tone-neutral' },
  iletildi: { label: 'Pazaryeri işliyor', tone: 'tone-info' },
  basarili: { label: 'Kabul edildi', tone: 'tone-good' },
  hata: { label: 'Reddedildi', tone: 'tone-bad' },
  belirsiz: { label: 'Belirsiz', tone: 'tone-warn' },
};

/** "Ürünü gönder" ile başka pazaryerinde açılan ürünler ve pazaryerinin cevabı. Hiç gönderim yoksa görünmez. */
function ProductUploads() {
  const [rows, setRows] = useState<UploadRow[] | null>(null);
  const [all, setAll] = useState(false);
  const load = useCallback(async () => {
    try {
      setRows((await api<{ uploads: UploadRow[] }>('/api/listing/uploads')).uploads);
    } catch {
      setRows([]);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const open = rows?.some((r) => r.status === 'gonderilmedi' || r.status === 'iletildi');
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => void load(), 10_000);
    return () => clearInterval(t);
  }, [open, load]);
  if (!rows?.length) return null;
  const shown = all ? rows : rows.slice(0, 8);
  return (
    <section className="card uploads-card" aria-labelledby="uploads-title">
      <div className="card-head">
        <h2 id="uploads-title" className="card-title">
          Ürün gönderimleri
        </h2>
        {open && <Spinner size={16} />}
      </div>
      <div className="table-wrap">
        <table className="data data-compact">
          <thead>
            <tr>
              <th>Zaman</th>
              <th>Gönderen</th>
              <th>Ürün</th>
              <th>Mağaza</th>
              <th>Durum</th>
              <th>Pazaryerinin cevabı</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const st = UPLOAD_LABEL[r.status] ?? { label: r.status, tone: 'tone-neutral' };
              return (
                <tr key={r.id}>
                  <td className="nowrap">{when(r.createdAt)}</td>
                  <td>{r.createdBy}</td>
                  <td>
                    <div className="clamp-1">{r.title}</div>
                    <div className="product-sku">{r.stockCode}</div>
                  </td>
                  <td>
                    <StoreLogo store={r.store as Store} />
                  </td>
                  <td>
                    <span className={`badge ${st.tone}`}>{st.label}</span>
                  </td>
                  <td className="small uploads-msg">{r.message || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > 8 && (
        <div className="card-pad">
          <button type="button" className="link-btn" onClick={() => setAll(!all)}>
            {all ? 'Daha az göster' : `Tümünü göster (${rows.length})`}
          </button>
        </div>
      )}
    </section>
  );
}
