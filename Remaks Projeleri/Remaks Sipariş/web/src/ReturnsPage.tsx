import { ArrowLeft, ExternalLink, ImageOff, LayoutGrid, Paperclip, Search, X } from 'lucide-react';
import { OrderNo } from './CopyButton.tsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ClaimReason, ClaimRules } from '../../server/claims.ts';
import { baseMarketplace, storeOf, storesOf, type BaseMarketplace, type Store } from '../../server/domain.ts';
import type { ClaimSource } from '../../server/sync.ts';
import { Logo } from './App.tsx';
import {
  CLAIM_STATUS_LABEL,
  CLAIM_TABS,
  CLAIM_TYPE_LABEL,
  claimMarketCounts,
  fileProblem,
  formatBytes,
  formatRemaining,
  groupClaims,
  searchClaimGroups,
  tabOfStatus,
  type ClaimGroup,
  type ClaimTab,
  type PanelClaim,
} from './claimsView.ts';
import { BASE_NAME, formatAgo, formatFull, MARKETPLACE_NAME, STORE_LABEL, storeLabel } from './view.ts';

type PanelSource = ClaimSource & { testEnvironment: boolean };
type StoreFilter = 'hepsi' | Store;

const POLL_MS = 60_000;
const PAGE_SIZE = 40;
const WIDE_SCREEN = '(min-width: 961px)';

const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 2 });

function useWideScreen(): boolean {
  const [wide, setWide] = useState(() => matchMedia(WIDE_SCREEN).matches);
  useEffect(() => {
    const media = matchMedia(WIDE_SCREEN);
    const onChange = () => setWide(media.matches);
    media.addEventListener('change', onChange);
    addEventListener('resize', onChange);
    return () => {
      media.removeEventListener('change', onChange);
      removeEventListener('resize', onChange);
    };
  }, []);
  return wide;
}

function StatusTag({ group, now }: { group: ClaimGroup; now: number }) {
  if (group.status === 'BEKLIYOR' && group.deadlineAt !== null) {
    const r = formatRemaining(group.deadlineAt, now);
    return <span className={`tag ${r.tone === 'danger' ? 'tag-danger' : r.tone === 'warn' ? 'tag-warn' : 'tag-muted'}`}>{r.text}</span>;
  }
  const tone = group.status === 'KABUL' ? 'tag-success' : group.status === 'BEKLIYOR' ? 'tag-warn' : 'tag-muted';
  return <span className={`tag ${tone}`}>{CLAIM_STATUS_LABEL[group.status]}</span>;
}

function ClaimItem({ group, now, selected, onSelect }: { group: ClaimGroup; now: number; selected: boolean; onSelect: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  const c = group.first;
  const remaining = group.status === 'BEKLIYOR' && group.deadlineAt !== null ? formatRemaining(group.deadlineAt, now) : null;
  return (
    <li>
      <button ref={ref} type="button" className="qitem" aria-current={selected ? 'true' : undefined} onClick={onSelect}>
        <Logo code={group.marketplace} name="" size={22} />
        <span className="qitem-main">
          <span className="qitem-text">{c.productName || c.stockCode || `Sipariş ${c.orderNumber}`}</span>
          <span className="qitem-meta">
            <span>{storeLabel(group.marketplace)}</span>
            {c.stockCode && <span className="qitem-code">{c.stockCode}</span>}
            {group.quantity > 1 && <span>{group.quantity} adet</span>}
          </span>
          <span className="citem-reason">{CLAIM_TYPE_LABEL[c.claimType] && c.claimType !== 'Return' ? `${CLAIM_TYPE_LABEL[c.claimType]}: ` : ''}{c.reason || c.customerNote}</span>
        </span>
        <span className={`qitem-time ${remaining?.tone === 'danger' ? 'text-danger' : ''}`}>
          {remaining ? remaining.text : group.status === 'BEKLIYOR' ? '' : CLAIM_STATUS_LABEL[group.status]}
        </span>
      </button>
    </li>
  );
}

/** Dosyayı sunucuya JSON içinde göndermek için base64'e çevirir. */
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('read'));
    reader.readAsDataURL(file);
  });
}

async function postJson(url: string, body: unknown): Promise<string | null> {
  try {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (response.ok) return null;
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    return data.error ?? 'İşlem yapılamadı.';
  } catch {
    return 'Panel sunucusuna ulaşılamadı. İşlem gönderilmedi.';
  }
}

function ActionPanel({ group, rules, onDone }: { group: ClaimGroup; rules: ClaimRules; onDone: (message: string) => Promise<void> }) {
  const waiting = group.items.filter((i) => i.status === 'BEKLIYOR' && !i.block);
  const [selectedIds, setSelectedIds] = useState<string[]>(() => waiting.map((i) => i.itemId));
  const [mode, setMode] = useState<'secim' | 'onay' | 'ret' | 'ret-onay'>('secim');
  const [reasons, setReasons] = useState<ClaimReason[] | null>(null);
  const [reasonId, setReasonId] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const name = MARKETPLACE_NAME[group.marketplace];
  const claimType = group.first.claimType;

  useEffect(() => {
    if (mode !== 'ret' || reasons) return;
    void fetch(`/api/claims/reasons?marketplace=${group.marketplace}`)
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data = (await r.json()) as { reasons: ClaimReason[] };
        setReasons(data.reasons.filter((x) => !x.claimTypes || x.claimTypes.includes(claimType)));
      })
      .catch(() => setProblem('Ret sebepleri pazaryerinden alınamadı. Birazdan tekrar deneyin.'));
  }, [mode, reasons, group.marketplace, claimType]);

  const reason = reasons?.find((r) => r.id === reasonId) ?? null;
  const fileProblems = rules.files ? files.map((f) => fileProblem(f, rules.files!)).filter((p): p is string => p !== null) : [];
  const tooMany = rules.files !== null && files.length > rules.files.maxCount;
  const descLength = description.trim().length;
  const descOk = descLength >= rules.descriptionMin && descLength <= rules.descriptionMax;
  const needsFile = Boolean(reason?.needsFile && rules.files);
  const rejectReady = reason !== null && descOk && fileProblems.length === 0 && !tooMany && (!needsFile || files.length > 0);
  const count = selectedIds.length;
  const unitWord = group.items.length > 1 ? `${count} adet` : 'İade';

  const send = async (action: 'onay' | 'ret') => {
    setSending(true);
    setProblem(null);
    let payload: Record<string, unknown> = { marketplace: group.marketplace, claimId: group.claimId, itemIds: selectedIds };
    if (action === 'ret') {
      try {
        const encoded = await Promise.all(files.map(async (f) => ({ name: f.name, data: await readBase64(f) })));
        payload = { ...payload, reasonId, description: description.trim(), files: encoded };
      } catch {
        setProblem('Dosyalar okunamadı. Tekrar seçin.');
        setSending(false);
        return;
      }
    }
    const error = await postJson(action === 'onay' ? '/api/claims/approve' : '/api/claims/reject', payload);
    setSending(false);
    if (error) {
      setProblem(error);
      setMode(action === 'onay' ? 'secim' : 'ret');
      return;
    }
    await onDone(action === 'onay' ? `${unitWord} onaylandı. ${name} para iadesini başlatacak.` : `Ret ${name}'a gönderildi. Sonucu pazaryeri inceleyip verecek.`);
  };

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    // FileList canlıdır: seçim kutusu hemen temizlendiği için dosyalar önce kopyalanır.
    const added = Array.from(list);
    setFiles((current) => [...current, ...added]);
  };

  return (
    <div className="caction">
      {waiting.length > 1 && (
        <fieldset className="citems" disabled={sending || mode === 'onay' || mode === 'ret-onay'}>
          <legend>İşlem yapılacak adetler</legend>
          {waiting.map((item, index) => (
            <label key={item.itemId}>
              <input
                type="checkbox"
                checked={selectedIds.includes(item.itemId)}
                onChange={(e) =>
                  setSelectedIds((ids) => (e.target.checked ? [...ids, item.itemId] : ids.filter((id) => id !== item.itemId)))
                }
              />
              {index + 1}. adet {item.stockCode && <code>{item.stockCode}</code>}
            </label>
          ))}
        </fieldset>
      )}

      {problem && <p className="field-error" role="alert">{problem}</p>}

      {mode === 'secim' && (
        <div className="caction-buttons">
          <button type="button" className="btn btn-primary" disabled={count === 0} onClick={() => setMode('onay')}>İadeyi onayla</button>
          <button type="button" className="btn btn-danger" disabled={count === 0} onClick={() => { setProblem(null); setMode('ret'); }}>Reddet</button>
        </div>
      )}

      {mode === 'onay' && (
        <div className="qconfirm" role="group" aria-label="Onay">
          <p>
            {unitWord} onaylanınca {name} müşteriye para iadesini başlatır. <strong>Bu işlem geri alınamaz.</strong>
          </p>
          <div>
            <button type="button" className="btn btn-primary" disabled={sending} onClick={() => void send('onay')}>
              {sending ? 'Gönderiliyor' : 'Evet, onayla'}
            </button>
            <button type="button" className="btn" disabled={sending} onClick={() => setMode('secim')}>Vazgeç</button>
          </div>
        </div>
      )}

      {(mode === 'ret' || mode === 'ret-onay') && (
        <div className="creject">
          <div className="field">
            <label htmlFor={`sebep-${group.key}`}>Ret sebebi</label>
            <select
              id={`sebep-${group.key}`}
              value={reasonId}
              disabled={!reasons || sending || mode === 'ret-onay'}
              onChange={(e) => setReasonId(e.target.value)}
            >
              <option value="">{reasons ? 'Sebep seçin' : 'Sebepler yükleniyor'}</option>
              {reasons?.map((r) => (
                <option key={r.id} value={r.id}>{r.label}</option>
              ))}
            </select>
            {needsFile && <small className="text-warn">Bu sebepte {name} fotoğraf, video ya da belge eklemenizi zorunlu tutuyor.</small>}
          </div>

          {rules.descriptionMax > 0 && (
            <div className="field">
              <label htmlFor={`aciklama-${group.key}`}>
                Açıklama {rules.descriptionMin > 0 ? '' : <span className="muted">(isteğe bağlı)</span>}
              </label>
              <textarea
                id={`aciklama-${group.key}`}
                rows={4}
                maxLength={rules.descriptionMax}
                value={description}
                disabled={sending || mode === 'ret-onay'}
                onChange={(e) => setDescription(e.target.value)}
              />
              <small>
                {descLength} / {rules.descriptionMax} karakter{rules.descriptionMin > 0 && `, en az ${rules.descriptionMin}`}
              </small>
            </div>
          )}

          {rules.files ? (
            <div className="field">
              <span className="field-label">Fotoğraf, video ya da belge</span>
              <label className={`cfile-drop ${sending || mode === 'ret-onay' ? 'is-disabled' : ''}`}>
                <Paperclip size={17} aria-hidden="true" />
                <span>Dosya seç</span>
                <input
                  type="file"
                  multiple
                  accept={rules.files.extensions.map((e) => `.${e}`).join(',')}
                  disabled={sending || mode === 'ret-onay'}
                  onChange={(e) => {
                    addFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
              <small>
                En fazla {rules.files.maxCount} dosya, dosya başına {formatBytes(rules.files.maxBytes)}. Kabul edilenler:{' '}
                {rules.files.extensions.join(', ')}.
              </small>
              {files.length > 0 && (
                <ul className="cfiles">
                  {files.map((f, i) => {
                    const p = fileProblem(f, rules.files!);
                    return (
                      <li key={`${f.name}-${i}`} className={p ? 'has-problem' : undefined}>
                        <span className="cfile-name">{f.name}</span>
                        <span className="cfile-size">{formatBytes(f.size)}</span>
                        <button
                          type="button"
                          className="btn btn-quiet cfile-remove"
                          disabled={sending || mode === 'ret-onay'}
                          onClick={() => setFiles((list) => list.filter((_, j) => j !== i))}
                          aria-label={`${f.name} dosyasını kaldır`}
                        >
                          <X size={16} aria-hidden="true" />
                        </button>
                        {p && <span className="cfile-problem">{p}</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
              {tooMany && <p className="field-error">En fazla {rules.files.maxCount} dosya eklenebilir.</p>}
            </div>
          ) : (
            <p className="qd-note">
              {BASE_NAME[baseMarketplace(group.marketplace)]} retle fotoğrafı dosya olarak kabul etmiyor. Fotoğraf eklemeniz gerekiyorsa bu
              talebi {BASE_NAME[baseMarketplace(group.marketplace)]} panelinden reddedin.
            </p>
          )}

          {mode === 'ret' ? (
            <div className="caction-buttons">
              <button type="button" className="btn btn-danger" disabled={!rejectReady || count === 0} onClick={() => setMode('ret-onay')}>
                Reddi gönder
              </button>
              <button type="button" className="btn" onClick={() => { setMode('secim'); setProblem(null); }}>Vazgeç</button>
            </div>
          ) : (
            <div className="qconfirm" role="group" aria-label="Ret onayı">
              <p>
                Ret {name}'a gönderilir{files.length > 0 ? ` (${files.length} dosya ile)` : ''}; pazaryeri inceleyip karar verir.{' '}
                <strong>Bu işlem geri alınamaz.</strong>
              </p>
              <div>
                <button type="button" className="btn btn-danger" disabled={sending} onClick={() => void send('ret')}>
                  {sending ? 'Gönderiliyor' : 'Evet, reddet'}
                </button>
                <button type="button" className="btn" disabled={sending} onClick={() => setMode('ret')}>Düzenle</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ClaimDetail({
  group,
  now,
  source,
  onDone,
  onBack,
}: {
  group: ClaimGroup;
  now: number;
  source: PanelSource | undefined;
  onDone: (message: string) => Promise<void>;
  onBack: () => void;
}) {
  const c = group.first;
  const base = baseMarketplace(group.marketplace);
  const images = [...new Set(group.items.flatMap((i) => i.images))];
  const block = group.items.find((i) => i.status === 'BEKLIYOR')?.block ?? null;
  const notes = new Set(group.items.map((i) => i.customerNote).filter(Boolean));
  const action = group.items.map((i) => i.lastAction).find(Boolean) ?? null;

  return (
    <section className="qdetail cdetail" aria-label="Seçili iade">
      <button type="button" className="btn btn-quiet qback" onClick={onBack}>
        <ArrowLeft size={18} aria-hidden="true" /> Listeye dön
      </button>
      <header className="qd-head">
        <Logo code={group.marketplace} name="" size={32} />
        <div className="qd-product">
          <strong>{c.productName || c.stockCode || 'Ürün adı yok'}</strong>
          <span>
            {MARKETPLACE_NAME[group.marketplace]}
            {c.stockCode && <code>{c.stockCode}</code>}
          </span>
        </div>
        <StatusTag group={group} now={now} />
      </header>

      <div className="creason">
        <span className="creason-label">
          {CLAIM_TYPE_LABEL[c.claimType] && c.claimType !== 'Return' ? CLAIM_TYPE_LABEL[c.claimType] : 'Müşterinin sebebi'}
        </span>
        {c.reason && <strong>{c.reason}</strong>}
        {[...notes].map((note) => (
          <blockquote key={note}>{note}</blockquote>
        ))}
        {!c.reason && notes.size === 0 && <span className="muted">Müşteri açıklama yazmamış.</span>}
      </div>

      {images.length > 0 ? (
        <div className="cphotos">
          <span className="creason-label">Müşterinin fotoğrafları ({images.length})</span>
          <ul>
            {images.map((url, i) => (
              <li key={url}>
                <a href={url} target="_blank" rel="noreferrer" title="Büyük aç">
                  <img src={url} alt={`Müşteri fotoğrafı ${i + 1}`} loading="lazy" referrerPolicy="no-referrer" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        base === 'trendyol' && group.status === 'BEKLIYOR' && (
          <p className="cnote-muted">
            <ImageOff size={16} aria-hidden="true" /> Trendyol müşterinin iade fotoğraflarını API'de vermiyor; varsa Trendyol panelinde görünür.
          </p>
        )
      )}

      <dl className="cfacts">
        <div><dt>Sipariş no</dt><dd><OrderNo value={c.orderNumber} /></dd></div>
        {c.customerName && <div><dt>Müşteri</dt><dd>{c.customerName}</dd></div>}
        <div><dt>Adet</dt><dd>{group.quantity}</dd></div>
        {group.items.some((i) => i.amountKurus !== null) && (
          <div>
            <dt>Tutar</dt>
            <dd>{money.format(group.items.reduce((sum, i) => sum + (i.amountKurus ?? 0), 0) / 100)}</dd>
          </div>
        )}
        {c.claimDate !== null && <div><dt>Talep tarihi</dt><dd>{formatFull(c.claimDate)}</dd></div>}
        {group.status === 'BEKLIYOR' && group.deadlineAt !== null && (
          <div><dt>Son işlem</dt><dd>{formatFull(group.deadlineAt)}</dd></div>
        )}
        {(c.cargoCompany || c.cargoCode) && (
          <div>
            <dt>İade kargosu</dt>
            <dd>
              {[c.cargoCompany, c.cargoCode].filter(Boolean).join(' · ')}
              {c.cargoTrackingUrl && (
                <a className="clink" href={c.cargoTrackingUrl} target="_blank" rel="noreferrer">
                  İzle <ExternalLink size={14} aria-hidden="true" />
                </a>
              )}
            </dd>
          </div>
        )}
        {group.status !== 'BEKLIYOR' && <div><dt>Durum</dt><dd>{CLAIM_STATUS_LABEL[group.status]}</dd></div>}
      </dl>

      {action && (
        <p className={`clast ${action.result === 'ok' ? 'is-ok' : action.result === 'belirsiz' ? 'is-unknown' : 'is-error'}`}>
          {action.result === 'ok'
            ? `Panelden ${action.action === 'ONAY' ? 'onaylandı' : 'reddedildi'}: ${formatFull(action.at)}${action.actor ? `, ${action.actor}` : ''}`
            : action.result === 'belirsiz'
              ? `${formatFull(action.at)} tarihli işlemin sonucu belli değil; durumu pazaryeri panelinden kontrol edin.`
              : `${formatFull(action.at)} tarihli ${action.action === 'ONAY' ? 'onay' : 'ret'} pazaryerince kabul edilmedi.`}
        </p>
      )}

      {group.status === 'BEKLIYOR' &&
        (block ? (
          <p className="qd-note">{block}</p>
        ) : source?.rules ? (
          <ActionPanel key={group.key} group={group} rules={source.rules} onDone={onDone} />
        ) : (
          <p className="qd-note">Bu pazaryerinin iadeleri henüz panelden yanıtlanmıyor; pazaryerinin kendi panelinden yanıtlayın.</p>
        ))}

      {source?.rules && source.rules.notes.length > 0 && (
        <details className="crules">
          <summary>{BASE_NAME[base]} iade kuralları</summary>
          <ul>
            {source.rules.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

const storeFiltersOf = (base: BaseMarketplace): { key: StoreFilter; label: string }[] => [
  { key: 'hepsi', label: 'Tüm mağazalar' },
  ...storesOf(base).map((m) => ({ key: storeOf(m), label: STORE_LABEL[storeOf(m)] })),
];

function sourceSummary(sources: PanelSource[], now: number): string {
  if (sources.length === 0) return 'API bilgileri girilince iadeler buraya gelir.';
  const fetched = sources.filter((s) => s.lastSuccessAt !== null);
  if (fetched.length === 0) return 'İadeler çekiliyor.';
  const latest = Math.max(...fetched.map((s) => s.lastSuccessAt!));
  return `${fetched.length} mağazanın iadeleri ${formatAgo(latest, now)}. Koçtaş'ta iade modülü kapalı, PttAVM'nin iade servisi yok.`;
}

export function ReturnsPage({ onChanged }: { onChanged: () => void }) {
  const [claims, setClaims] = useState<PanelClaim[] | null>(null);
  const [sources, setSources] = useState<PanelSource[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<ClaimTab>('bekleyen');
  const [market, setMarket] = useState<BaseMarketplace | null>(null);
  const [store, setStore] = useState<StoreFilter>('hepsi');
  const [query, setQuery] = useState('');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [now, setNow] = useState(() => Date.now());
  const wide = useWideScreen();

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/claims');
      if (!response.ok) throw new Error();
      const data = (await response.json()) as { claims: PanelClaim[]; sources: PanelSource[] };
      setClaims(data.claims);
      setSources(data.sources);
      setNow(Date.now());
      setError(null);
    } catch {
      setError('İadeler okunamadı. Sunucu penceresinin açık olduğunu kontrol edin.');
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const groups = useMemo(() => searchClaimGroups(groupClaims(claims ?? []), query), [claims, query]);
  const inMarket = market ? groups.filter((g) => baseMarketplace(g.marketplace) === market) : groups;
  const inStore = inMarket.filter((g) => store === 'hepsi' || storeOf(g.marketplace) === store);
  const byTab = (list: ClaimGroup[], t: ClaimTab) => list.filter((g) => tabOfStatus(g.status) === t);
  const inTab = byTab(inStore, tab);
  const visible = inTab.slice(0, shown);
  const markets = claimMarketCounts(byTab(groups, tab));
  const connected = new Set(sources.map((s) => baseMarketplace(s.marketplace)));
  for (const base of connected) if (!markets.some((m) => m.base === base)) markets.push({ base, count: 0 });

  const resetPaging = () => {
    setShown(PAGE_SIZE);
    setOpenKey(null);
  };
  const chooseMarket = (next: BaseMarketplace | null) => {
    setMarket(next);
    setStore('hepsi');
    resetPaging();
  };

  const selected = visible.find((g) => g.key === openKey) ?? (wide ? (visible[0] ?? null) : null);
  const urgentCount = tab === 'bekleyen' ? visible.filter((g) => g.deadlineAt !== null && g.deadlineAt - now < 12 * 3_600_000).length : 0;
  const sections =
    tab === 'bekleyen' && urgentCount > 0 && urgentCount < visible.length
      ? [
          { key: 'acil', label: '12 saatten az kaldı', tone: 'late', list: visible.slice(0, urgentCount) },
          { key: 'diger', label: 'Diğerleri', tone: '', list: visible.slice(urgentCount) },
        ]
      : [{ key: 'hepsi', label: '', tone: '', list: visible }];

  const done = async (message: string) => {
    setNotice(message);
    const index = selected ? visible.findIndex((g) => g.key === selected.key) : -1;
    const next = visible[index + 1] ?? visible[index - 1];
    setOpenKey(next ? next.key : null);
    await load();
    onChanged();
  };

  const filtered = market !== null || query.trim() !== '';

  return (
    <>
      <header className="page-head">
        <div className="page-title">
          <div>
            <h1>İadeler</h1>
            <p className="page-sub">{sourceSummary(sources, now)}</p>
          </div>
        </div>
      </header>

      {error && <p className="banner banner-error" role="alert">{error}</p>}
      {notice && (
        <p className="banner banner-success" role="status">
          {notice}
          <button type="button" className="btn btn-quiet banner-close" onClick={() => setNotice(null)} aria-label="Kapat">
            <X size={16} aria-hidden="true" />
          </button>
        </p>
      )}
      {sources.filter((s) => s.error).map((s) => (
        <p key={s.marketplace} className="banner banner-error" role="alert">
          {MARKETPLACE_NAME[s.marketplace]} iadeleri çekilemedi: {s.error}
        </p>
      ))}

      <div className="tabs" role="group" aria-label="İade durumu">
        {CLAIM_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`tab ${t.key === 'bekleyen' ? 'tab-onay' : ''}`}
            aria-pressed={tab === t.key}
            onClick={() => { setTab(t.key); resetPaging(); }}
          >
            {t.label} <span className="tab-count">{byTab(inStore, t.key).length}</span>
          </button>
        ))}
      </div>

      {tab === 'yolda' && <p className="hint">Müşteri iadeyi başlattı, ürün henüz size ulaşmadı. Ürün depoya gelince "Onay bekleyen"e geçer.</p>}
      {tab === 'itiraz' && <p className="hint">Reddettiğiniz ya da pazaryerinin incelediği iadeler. Kararı pazaryeri verir.</p>}
      {tab === 'sonuc' && <p className="hint">Son 60 günde sonuçlanan iadeler.</p>}

      <div className="qfilters">
        <label className="search">
          <span className="visually-hidden">Stok kodu, ürün, sipariş no veya müşteri ara</span>
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            placeholder="Stok kodu, ürün, sipariş no, müşteri"
            value={query}
            onChange={(e) => { setQuery(e.target.value); resetPaging(); }}
          />
        </label>
        <div className="chips" role="group" aria-label="Pazaryeri">
          <button type="button" className="chip qchip" aria-pressed={market === null} onClick={() => chooseMarket(null)}>
            <LayoutGrid size={16} aria-hidden="true" /> Tümü <b>{byTab(groups, tab).length}</b>
          </button>
          {markets.map(({ base, count }) => (
            <button
              key={base}
              type="button"
              className="chip qchip"
              aria-pressed={market === base}
              onClick={() => chooseMarket(market === base ? null : base)}
            >
              <Logo code={base} name="" size={18} /> {BASE_NAME[base]} <b>{count}</b>
            </button>
          ))}
        </div>
        {market && (
          <div className="seg qstores" role="group" aria-label={`${BASE_NAME[market]} mağazası`}>
            {storeFiltersOf(market).map(({ key, label }) => (
              <button key={key} type="button" aria-pressed={store === key} onClick={() => { setStore(key); resetPaging(); }}>
                {label} <b>{byTab(inMarket, tab).filter((g) => key === 'hepsi' || storeOf(g.marketplace) === key).length}</b>
              </button>
            ))}
          </div>
        )}
      </div>

      {claims !== null && inTab.length === 0 ? (
        <div className="empty">
          <h2>
            {filtered
              ? 'Bu filtrelere uyan iade yok'
              : tab === 'bekleyen'
                ? 'Onay bekleyen iade yok'
                : tab === 'yolda'
                  ? 'Yolda iade yok'
                  : tab === 'itiraz'
                    ? 'İtirazda iade yok'
                    : 'Son 60 günde sonuçlanan iade yok'}
          </h2>
          {filtered && (
            <button type="button" className="btn" onClick={() => { chooseMarket(null); setQuery(''); }}>Filtreleri temizle</button>
          )}
        </div>
      ) : (
        <div className={`qinbox ${selected ? 'has-selection' : ''}`}>
          <div className="qlist-pane">
            {sections.map((section) => (
              <section key={section.key}>
                {section.label && (
                  <h2 className={`qgroup ${section.tone ? `qgroup-${section.tone}` : ''}`}>
                    {section.label} <span>{section.list.length}</span>
                  </h2>
                )}
                <ul>
                  {section.list.map((g) => (
                    <ClaimItem key={g.key} group={g} now={now} selected={selected?.key === g.key} onSelect={() => setOpenKey(g.key)} />
                  ))}
                </ul>
              </section>
            ))}
            {inTab.length > 0 && (
              <div className="qmore">
                <span>{inTab.length} iadeden {visible.length} tanesi gösteriliyor</span>
                {visible.length < inTab.length && (
                  <button type="button" className="btn" onClick={() => setShown((n) => n + PAGE_SIZE)}>Daha fazla göster</button>
                )}
              </div>
            )}
          </div>
          {selected && (
            <ClaimDetail
              key={selected.key}
              group={selected}
              now={now}
              source={sources.find((s) => s.marketplace === selected.marketplace)}
              onDone={done}
              onBack={() => setOpenKey(null)}
            />
          )}
        </div>
      )}
    </>
  );
}
