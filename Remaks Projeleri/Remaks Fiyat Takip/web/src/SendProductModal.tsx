import { ArrowLeft, ArrowUpToLine, CheckCircle2, CircleAlert, ImageOff, Plus, RefreshCw, Search, Send, Sparkles, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Store } from '../../server/domain.ts';
import { norm, rulesOf, validateDraft, type Draft, type DraftValue, type Issue, type SourceProduct, type TargetAttribute, type TargetCategory } from '../../server/listing/model.ts';
import type { PrepareTarget, UploadRow } from '../../server/listing/service.ts';
import { api, type CatalogRow, type ListingView } from './api.ts';
import { Confirm, Modal, Notice, Spinner, StoreLogo, formatTl, parseTl, tlInput, useToast } from './ui.tsx';

interface SourceResp {
  source: SourceProduct;
  stores: Array<{ store: Store; label: string; enabled: boolean; reason: string; exists: { barcode: boolean; stockCode: boolean; sent: boolean } }>;
}

interface TargetState extends PrepareTarget {
  include: boolean;
  /** Gönderimde sunucunun bulduğu ek sorunlar (barkod zaten var gibi); taslak değişince silinir. */
  serverIssues: Issue[];
  busy?: boolean;
}

const FROM_LABEL: Record<DraftValue['from'], string> = { kaynak: "Trendyol'dan", hatirlandi: 'Hatırlandı', marka: 'Marka', elle: 'Elle' };
const CATEGORY_FROM: Record<NonNullable<PrepareTarget['categoryFrom']>, { label: string; tone: string }> = {
  ayni: { label: 'Trendyol ile aynı kategori', tone: 'tone-good' },
  hatirlandi: { label: 'Daha önce seçtiğiniz kategori', tone: 'tone-good' },
  oneri: { label: 'Otomatik önerildi, kontrol edin', tone: 'tone-warn' },
  elle: { label: 'Elle seçildi', tone: 'tone-info' },
  yok: { label: 'Kategori seçilmedi', tone: 'tone-bad' },
};
const FINAL = new Set(['basarili', 'hata', 'belirsiz']);
const UPLOAD_STATUS: Record<string, { label: string; tone: string }> = {
  gonderilmedi: { label: 'Sırada', tone: 'tone-neutral' },
  iletildi: { label: 'Pazaryeri işliyor', tone: 'tone-info' },
  basarili: { label: 'Kabul edildi', tone: 'tone-good' },
  hata: { label: 'Reddedildi', tone: 'tone-bad' },
  belirsiz: { label: 'Belirsiz', tone: 'tone-warn' },
};

const issuesOf = (t: TargetState): Issue[] => (t.error || !t.draft ? [] : [...validateDraft(t.draft, t.attributes ?? null, t.brandFound ?? null), ...t.serverIssues]);
const fieldIssue = (issues: Issue[], field: string) => issues.find((i) => i.field === field)?.message;

/**
 * "Ürünü gönder": Trendyol'daki ürünü seçilen mağazalarda açar. Her mağaza için taslak otomatik hazırlanır
 * (kategori önerisi, özellik eşleme, mağaza fiyat farkı); kullanıcı eksikleri sekmelerde düzeltir, onaylayınca gider.
 */
export function SendProductModal({ listing, row, onClose }: { listing: ListingView; row: CatalogRow; onClose: () => void }) {
  const toast = useToast();
  const [src, setSrc] = useState<SourceResp | null>(null);
  const [loadError, setLoadError] = useState('');
  const [chosen, setChosen] = useState<Set<Store>>(new Set());
  const [phase, setPhase] = useState<'secim' | 'hazirlaniyor' | 'duzenle' | 'gonderildi'>('secim');
  const [targets, setTargets] = useState<TargetState[]>([]);
  const [active, setActive] = useState<Store | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploads, setUploads] = useState<UploadRow[]>([]);
  const [uploadIds, setUploadIds] = useState<number[]>([]);

  useEffect(() => {
    let live = true;
    api<SourceResp>(`/api/listing/source?store=${encodeURIComponent(listing.store)}&key=${encodeURIComponent(listing.key)}`)
      .then((r) => {
        if (!live) return;
        setSrc(r);
        setChosen(new Set(r.stores.filter((s) => s.enabled && !s.exists.barcode && !s.exists.stockCode && !s.exists.sent).map((s) => s.store)));
      })
      .catch((e: Error) => live && setLoadError(e.message));
    return () => {
      live = false;
    };
  }, [listing.store, listing.key]);

  const prepare = async () => {
    setPhase('hazirlaniyor');
    try {
      const r = await api<{ targets: PrepareTarget[] }>('/api/listing/prepare', { store: listing.store, key: listing.key, targets: [...chosen].map((store) => ({ store })) });
      const next = r.targets.map((t) => ({ ...t, include: !t.error, serverIssues: [] }));
      setTargets(next);
      setActive((next.find((t) => !t.error && issuesOf(t).length) ?? next[0])?.store ?? null);
      setPhase('duzenle');
    } catch (e) {
      toast((e as Error).message, true);
      setPhase('secim');
    }
  };

  const patch = useCallback((store: Store, fn: (t: TargetState) => TargetState) => setTargets((ts) => ts.map((t) => (t.store === store ? fn(t) : t))), []);
  const update = useCallback(
    (store: Store, change: Partial<Draft>) => patch(store, (t) => ({ ...t, serverIssues: [], draft: t.draft ? { ...t.draft, ...change } : t.draft })),
    [patch],
  );

  /** Aynı alanı öteki mağazalara kopyalar (desi, stok, ad, açıklama gibi ortak bilgiler). */
  const applyAll = (from: Store, fields: Array<keyof Draft>) => {
    const source = targets.find((t) => t.store === from)?.draft;
    if (!source) return;
    setTargets((ts) =>
      ts.map((t) => {
        if (t.store === from || !t.draft) return t;
        const change: Partial<Draft> = {};
        for (const f of fields) (change as Record<string, unknown>)[f] = source[f];
        if ('title' in change) change.title = source.title.slice(0, rulesOf(t.store)?.titleMax ?? 200);
        return { ...t, serverIssues: [], draft: { ...t.draft, ...change } };
      }),
    );
    toast('Öteki mağazalara uygulandı');
  };

  const chooseCategory = async (store: Store, category: TargetCategory) => {
    patch(store, (t) => ({ ...t, busy: true }));
    try {
      const r = await api<{ targets: PrepareTarget[] }>('/api/listing/prepare', { store: listing.store, key: listing.key, targets: [{ store, categoryId: category.id }] });
      const fresh = r.targets[0]!;
      if (fresh.error || !fresh.draft) throw new Error(fresh.error ?? 'Kategori özellikleri alınamadı');
      patch(store, (t) => {
        // Elle girilen değer yeni kategoride de aynı özellik varsa korunur (geçerliyse).
        const attributes = { ...fresh.draft!.attributes };
        for (const a of fresh.attributes ?? []) {
          const old = t.draft?.attributes[a.id];
          if (attributes[a.id] || !old || old.from !== 'elle') continue;
          if (old.valueId ? a.values.some((v) => v.id === old.valueId) : a.allowCustom || !a.values.length) attributes[a.id] = old;
        }
        return {
          ...t,
          busy: false,
          serverIssues: [],
          attributes: fresh.attributes,
          suggestions: fresh.suggestions,
          categoryFrom: 'elle',
          draft: t.draft ? { ...t.draft, categoryId: fresh.draft!.categoryId, categoryPath: fresh.draft!.categoryPath, attributes } : fresh.draft,
        };
      });
    } catch (e) {
      patch(store, (t) => ({ ...t, busy: false }));
      toast((e as Error).message, true);
    }
  };

  // Marka değişince pazaryerinde kayıtlı mı diye sorulur (Trendyol, İdefix, Pazarama numara istiyor).
  const brandTimers = useRef(new Map<Store, number>());
  const checkBrand = (store: Store, draft: Draft) => {
    window.clearTimeout(brandTimers.current.get(store));
    if (!rulesOf(store)?.brandLookup) return;
    brandTimers.current.set(
      store,
      window.setTimeout(async () => {
        try {
          const r = await api<{ results: Array<{ store: Store; brandFound: boolean | null }> }>('/api/listing/validate', { drafts: [draft] });
          patch(store, (t) => ({ ...t, brandFound: r.results[0]?.brandFound ?? null }));
        } catch {
          /* denetim gönderimde tekrarlanır */
        }
      }, 600),
    );
  };

  const included = targets.filter((t) => t.include && !t.error && t.draft);
  const blocking = included.filter((t) => issuesOf(t).length > 0);

  const submit = async () => {
    setConfirm(false);
    setSending(true);
    try {
      const r = await api<{ ids: number[] }>('/api/listing/submit', { store: listing.store, key: listing.key, drafts: included.map((t) => t.draft), confirm: true });
      setUploadIds(r.ids);
      setPhase('gonderildi');
      toast(`${r.ids.length} mağazaya gönderim başladı`);
    } catch (e) {
      const body = (e as { body?: { problems?: Array<{ store: Store; issues: Issue[] }> } }).body;
      if (body?.problems?.length) {
        setTargets((ts) => ts.map((t) => ({ ...t, serverIssues: body.problems!.find((p) => p.store === t.store)?.issues ?? [] })));
        setActive(body.problems[0]!.store);
      }
      toast((e as Error).message, true);
    } finally {
      setSending(false);
    }
  };

  // Gönderim sonrası sonuçlar: pazaryeri işleyene kadar birkaç saniyede bir bakılır.
  useEffect(() => {
    if (phase !== 'gonderildi' || !uploadIds.length) return;
    let live = true;
    let timer = 0;
    const tick = async (check: boolean) => {
      try {
        const r = await api<{ uploads: UploadRow[] }>(check ? '/api/listing/uploads/check' : '/api/listing/uploads', check ? {} : undefined);
        if (!live) return;
        const mine = r.uploads.filter((u) => uploadIds.includes(u.id));
        setUploads(mine);
        if (mine.length && mine.every((u) => FINAL.has(u.status))) return;
      } catch {
        /* bir sonraki turda yeniden denenir */
      }
      if (live) timer = window.setTimeout(() => void tick(false), 4000);
    };
    void tick(true);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [phase, uploadIds]);

  const current = targets.find((t) => t.store === active) ?? null;
  const title = (
    <span className="sp-title">
      <Send size={20} aria-hidden="true" /> Ürünü gönder
      <span className="sp-title-sub">{row.sku}</span>
    </span>
  );

  let body: ReactNode;
  let footer: ReactNode;
  if (loadError) {
    body = <Notice tone="bad">{loadError}</Notice>;
    footer = (
      <button type="button" className="btn" onClick={onClose}>
        Kapat
      </button>
    );
  } else if (!src) {
    body = (
      <div className="sp-loading">
        <Spinner /> Ürün Trendyol'dan okunuyor…
      </div>
    );
  } else if (phase === 'secim' || phase === 'hazirlaniyor') {
    const enabled = src.stores.filter((s) => s.enabled);
    body = (
      <>
        <SourceSummary source={src.source} />
        <section className="sp-section" aria-labelledby="sp-stores">
          <h3 id="sp-stores" className="sp-h">
            Hangi mağazalarda açılsın?
          </h3>
          {enabled.length === 0 && <Notice tone="warn">API bilgisi girilmiş başka mağaza yok. Ayarlar'dan mağaza bağlayın.</Notice>}
          <div className="sp-stores">
            {src.stores.map((s) => {
              const blocked = !s.enabled || s.exists.barcode || s.exists.sent;
              return (
                <label key={s.store} className={`sp-store${blocked ? ' is-disabled' : ''}${chosen.has(s.store) ? ' is-on' : ''}`}>
                  <input
                    type="checkbox"
                    disabled={blocked || phase === 'hazirlaniyor'}
                    checked={chosen.has(s.store)}
                    onChange={(e) => {
                      const next = new Set(chosen);
                      if (e.target.checked) next.add(s.store);
                      else next.delete(s.store);
                      setChosen(next);
                    }}
                  />
                  <StoreLogo store={s.store} />
                  <span className="sp-store-note">
                    {!s.enabled ? (
                      <span className="hint">{s.reason}</span>
                    ) : s.exists.barcode ? (
                      <span className="badge tone-good">Bu barkod zaten açık</span>
                    ) : s.exists.sent ? (
                      <span className="badge tone-info">Daha önce gönderildi</span>
                    ) : s.exists.stockCode ? (
                      <span className="badge tone-warn" title="Aynı stok kodlu ilan var; yine de açmak isterseniz seçin">
                        Stok kodu zaten var
                      </span>
                    ) : (
                      <span className="hint">Yeni ürün açılır</span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
          <p className="hint">
            Sonraki adımda her mağaza için kategori, özellikler ve fiyat otomatik hazırlanır; eksik kalanları orada düzeltirsiniz. Onay vermeden hiçbir şey gönderilmez.
          </p>
        </section>
      </>
    );
    footer = (
      <>
        <button type="button" className="btn" onClick={onClose}>
          Vazgeç
        </button>
        <button type="button" className="btn btn-primary" disabled={!chosen.size || phase === 'hazirlaniyor'} onClick={() => void prepare()}>
          {phase === 'hazirlaniyor' ? (
            <>
              <Spinner /> Kategoriler ve özellikler alınıyor…
            </>
          ) : (
            <>
              <Sparkles size={17} aria-hidden="true" /> Hazırla ({chosen.size} mağaza)
            </>
          )}
        </button>
      </>
    );
  } else if (phase === 'duzenle') {
    body = (
      <div className="sp-layout">
        <nav className="sp-tabs" aria-label="Mağazalar">
          {targets.map((t) => {
            const n = issuesOf(t).length;
            return (
              <button key={t.store} type="button" className={`sp-tab${t.store === active ? ' is-active' : ''}${t.include ? '' : ' is-off'}`} aria-current={t.store === active} onClick={() => setActive(t.store)}>
                <StoreLogo store={t.store} />
                {t.error ? (
                  <span className="badge tone-bad">Hata</span>
                ) : !t.include ? (
                  <span className="badge tone-neutral">Gönderilmeyecek</span>
                ) : n ? (
                  <span className="badge tone-warn">{n} eksik</span>
                ) : (
                  <span className="badge tone-good">
                    <CheckCircle2 size={13} aria-hidden="true" /> Hazır
                  </span>
                )}
              </button>
            );
          })}
        </nav>
        <div className="sp-editor">
          {current && (
            <TargetEditor
              key={current.store}
              t={current}
              others={targets.filter((x) => x.store !== current.store && x.draft).length}
              onChange={(c) => {
                update(current.store, c);
                if ('brand' in c && current.draft) checkBrand(current.store, { ...current.draft, ...c });
              }}
              onInclude={(include) => patch(current.store, (t) => ({ ...t, include }))}
              onCategory={(c) => void chooseCategory(current.store, c)}
              onApplyAll={(fields) => applyAll(current.store, fields)}
            />
          )}
        </div>
      </div>
    );
    footer = (
      <>
        <button type="button" className="btn btn-ghost sp-back" onClick={() => setPhase('secim')}>
          <ArrowLeft size={17} aria-hidden="true" /> Mağaza seçimi
        </button>
        <span className="sp-foot-sum" aria-live="polite">
          {included.length - blocking.length} mağaza hazır
          {blocking.length > 0 && <> · {blocking.length} mağazada eksik var</>}
        </span>
        <button type="button" className="btn" onClick={onClose}>
          Vazgeç
        </button>
        <button type="button" className="btn btn-primary" disabled={!included.length || blocking.length > 0 || sending} onClick={() => setConfirm(true)}>
          {sending ? <Spinner /> : <Send size={17} aria-hidden="true" />} Gönder ({included.length})
        </button>
      </>
    );
  } else {
    body = (
      <section className="sp-section">
        <Notice tone="info">Ürünler pazaryerlerine iletildi. Pazaryeri işleyince sonuç burada ve Güncellemeler sayfasında görünür; bu pencereyi kapatabilirsiniz.</Notice>
        <ul className="sp-results">
          {uploadIds.map((id) => {
            const u = uploads.find((x) => x.id === id);
            const st = UPLOAD_STATUS[u?.status ?? 'gonderilmedi']!;
            return (
              <li key={id} className="sp-result">
                {u ? <StoreLogo store={u.store as Store} /> : <Spinner />}
                <span className={`badge ${st.tone}`}>
                  {u && !FINAL.has(u.status) && <Spinner size={13} />} {st.label}
                </span>
                {u?.message && <span className="sp-result-msg">{u.message}</span>}
              </li>
            );
          })}
        </ul>
      </section>
    );
    footer = (
      <button type="button" className="btn btn-primary" onClick={onClose}>
        Kapat
      </button>
    );
  }

  return (
    <>
      <Modal title={title} onClose={onClose} wide footer={footer}>
        {body}
      </Modal>
      {confirm && (
        <Confirm
          title="Ürün pazaryerlerinde açılsın mı?"
          confirmLabel={`${included.length} mağazaya gönder`}
          onClose={() => setConfirm(false)}
          onConfirm={() => void submit()}
          message={
            <div className="sp-confirm">
              <p>Aşağıdaki mağazalarda yeni ürün açılacak. Gönderilen ürün panelden geri alınamaz; gerekirse satıcı panelinden kapatılır.</p>
              <table className="data data-compact">
                <thead>
                  <tr>
                    <th>Mağaza</th>
                    <th>Kategori</th>
                    <th className="right">Satış fiyatı</th>
                    <th className="right">Stok</th>
                  </tr>
                </thead>
                <tbody>
                  {included.map((t) => (
                    <tr key={t.store}>
                      <td>
                        <StoreLogo store={t.store} />
                      </td>
                      <td className="small">{t.draft!.categoryPath.split(' / ').slice(-2).join(' / ')}</td>
                      <td className="right num">{formatTl(t.draft!.salePrice)}</td>
                      <td className="right num">{t.draft!.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          }
        />
      )}
    </>
  );
}

function SourceSummary({ source }: { source: SourceProduct }) {
  return (
    <section className="sp-source" aria-label="Kaynak ürün">
      <div className="sp-source-img">{source.images[0] ? <img src={source.images[0]} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <ImageOff size={22} aria-hidden="true" />}</div>
      <div className="sp-source-text">
        <div className="sp-source-title">{source.title}</div>
        <div className="sp-source-meta">
          <span>
            Stok kodu <b>{source.stockCode}</b>
          </span>
          <span>
            Barkod <b>{source.barcode}</b>
          </span>
          <span>
            Marka <b>{source.brand || '—'}</b>
          </span>
          <span>
            Fiyat <b>{formatTl(source.salePrice)}</b>
          </span>
          <span>
            Stok <b>{source.quantity ?? '—'}</b>
          </span>
        </div>
        <div className="hint">
          {source.categoryPath} · {source.images.length} görsel · {source.attributes.length} özellik
        </div>
      </div>
    </section>
  );
}

function ApplyAll({ show, onClick }: { show: boolean; onClick: () => void }) {
  if (!show) return null;
  return (
    <button type="button" className="link-btn sp-apply" onClick={onClick}>
      Tüm mağazalara uygula
    </button>
  );
}

function Field({ label, error, children, extra, required }: { label: string; error?: string; children: ReactNode; extra?: ReactNode; required?: boolean }) {
  return (
    <label className={`field sp-field${error ? ' has-error' : ''}`}>
      <span className="sp-field-label">
        {label}
        {required && <span aria-hidden="true"> *</span>}
        {extra}
      </span>
      {children}
      {error && <span className="error-text">{error}</span>}
    </label>
  );
}

function MoneyInput({ value, onChange, invalid }: { value: number; onChange: (k: number) => void; invalid: boolean }) {
  const [text, setText] = useState(tlInput(value));
  useEffect(() => setText(tlInput(value)), [value]);
  return (
    <input
      className="input input-money"
      inputMode="decimal"
      value={text}
      aria-invalid={invalid}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const k = parseTl(text);
        if (k !== null && k >= 0) onChange(k);
        else setText(tlInput(value));
      }}
    />
  );
}

function TargetEditor({
  t,
  others,
  onChange,
  onInclude,
  onCategory,
  onApplyAll,
}: {
  t: TargetState;
  others: number;
  onChange: (c: Partial<Draft>) => void;
  onInclude: (v: boolean) => void;
  onCategory: (c: TargetCategory) => void;
  onApplyAll: (fields: Array<keyof Draft>) => void;
}) {
  const [newImage, setNewImage] = useState('');
  const [showOptional, setShowOptional] = useState(false);
  if (t.error || !t.draft) {
    return (
      <div className="sp-section">
        <StoreLogo store={t.store} />
        <Notice tone="bad">{t.error ?? 'Taslak hazırlanamadı'}</Notice>
      </div>
    );
  }
  const d = t.draft;
  const rules = rulesOf(t.store)!;
  const issues = issuesOf(t);
  const err = (f: string) => fieldIssue(issues, f);
  const attrs = t.attributes ?? [];
  const filled = (a: TargetAttribute) => Boolean(d.attributes[a.id]?.valueId || d.attributes[a.id]?.text.trim());
  const main = attrs.filter((a) => a.required || filled(a) || a.varianter);
  const optional = attrs.filter((a) => !main.includes(a));
  const setAttr = (a: TargetAttribute, text: string) => {
    const hit = a.values.find((v) => norm(v.name) === norm(text));
    const next = { ...d.attributes };
    if (!text.trim()) delete next[a.id];
    else next[a.id] = { valueId: hit?.id ?? '', text: hit?.name ?? text, from: 'elle' };
    onChange({ attributes: next });
  };
  const cf = CATEGORY_FROM[t.categoryFrom ?? 'yok'];

  return (
    <div className="sp-form">
      <div className="sp-form-head">
        <StoreLogo store={t.store} />
        <label className="check">
          <input type="checkbox" checked={t.include} onChange={(e) => onInclude(e.target.checked)} /> Bu mağazaya gönder
        </label>
      </div>
      {rules.note && <Notice tone="info">{rules.note}</Notice>}
      {t.include && issues.length > 0 && (
        <Notice tone="warn">
          <b>Göndermeden önce düzeltin:</b>
          <ul className="sp-issues">
            {issues.map((i, n) => (
              <li key={n}>{i.message}</li>
            ))}
          </ul>
        </Notice>
      )}

      <fieldset className="sp-group" disabled={!t.include}>
        <legend>Kategori</legend>
        <CategoryPicker store={t.store} current={d.categoryPath} suggestions={t.suggestions ?? []} busy={Boolean(t.busy)} onPick={onCategory} badge={<span className={`badge ${cf.tone}`}>{cf.label}</span>} error={err('categoryId')} />
      </fieldset>

      <fieldset className="sp-group" disabled={!t.include}>
        <legend>Ürün bilgileri</legend>
        <Field label={`Ürün adı (${d.title.length}/${rules.titleMax})`} error={err('title')} required extra={<ApplyAll show={others > 0} onClick={() => onApplyAll(['title'])} />}>
          <input className="input" value={d.title} aria-invalid={Boolean(err('title'))} onChange={(e) => onChange({ title: e.target.value })} />
        </Field>
        <div className="form-grid">
          <Field
            label="Marka"
            required
            error={err('brand')}
            extra={rules.brandLookup && t.brandFound === true ? <span className="badge tone-good sp-inline-badge">Pazaryerinde kayıtlı</span> : null}
          >
            <input className="input" value={d.brand} aria-invalid={Boolean(err('brand'))} onChange={(e) => onChange({ brand: e.target.value })} />
          </Field>
          <Field label="Barkod" required error={err('barcode')}>
            <input className="input" value={d.barcode} aria-invalid={Boolean(err('barcode'))} onChange={(e) => onChange({ barcode: e.target.value.trim() })} />
          </Field>
          <Field label="Stok kodu" required error={err('stockCode')}>
            <input className="input" value={d.stockCode} aria-invalid={Boolean(err('stockCode'))} onChange={(e) => onChange({ stockCode: e.target.value })} />
          </Field>
          <Field label="Model (varyant grup) kodu">
            <input className="input" value={d.productMainId} onChange={(e) => onChange({ productMainId: e.target.value })} />
          </Field>
        </div>
        <Field label={`Açıklama (${d.description.length.toLocaleString('tr-TR')} karakter, HTML)`} error={err('description')} required extra={<ApplyAll show={others > 0} onClick={() => onApplyAll(['description'])} />}>
          <textarea className="input sp-desc" rows={6} value={d.description} aria-invalid={Boolean(err('description'))} onChange={(e) => onChange({ description: e.target.value })} />
        </Field>
      </fieldset>

      <fieldset className="sp-group" disabled={!t.include}>
        <legend>Fiyat, stok ve kargo</legend>
        <div className="form-grid">
          <Field label="Satış fiyatı (₺)" required error={err('salePrice')}>
            <MoneyInput value={d.salePrice} invalid={Boolean(err('salePrice'))} onChange={(k) => onChange({ salePrice: k, listPrice: Math.max(d.listPrice, k) })} />
          </Field>
          <Field label="Liste fiyatı (₺)" error={err('listPrice')}>
            <MoneyInput value={d.listPrice} invalid={Boolean(err('listPrice'))} onChange={(k) => onChange({ listPrice: k })} />
          </Field>
          <Field label="Stok adedi" required error={err('quantity')} extra={<ApplyAll show={others > 0} onClick={() => onApplyAll(['quantity'])} />}>
            <input className="input" inputMode="numeric" value={Number.isFinite(d.quantity) ? d.quantity : ''} onChange={(e) => onChange({ quantity: e.target.value === '' ? NaN : Math.round(Number(e.target.value)) })} />
          </Field>
          <Field label="KDV" error={err('vatRate')}>
            <select className="select" value={d.vatRate} onChange={(e) => onChange({ vatRate: Number(e.target.value) })}>
              {[0, 1, 10, 20].map((v) => (
                <option key={v} value={v}>
                  %{v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Desi" required={rules.desiRequired} error={err('desi')} extra={<ApplyAll show={others > 0} onClick={() => onApplyAll(['desi'])} />}>
            <input className="input" inputMode="decimal" value={Number.isFinite(d.desi) ? String(d.desi).replace('.', ',') : ''} aria-invalid={Boolean(err('desi'))} onChange={(e) => onChange({ desi: e.target.value === '' ? NaN : Number(e.target.value.replace(',', '.')) })} />
          </Field>
          {rules.extras.map((x) => (
            <Field key={x.key} label={x.label} required={x.required} error={err(`extra:${x.key}`)}>
              <input
                className="input"
                inputMode={x.type === 'number' ? 'numeric' : undefined}
                value={d.extras[x.key] ?? ''}
                aria-invalid={Boolean(err(`extra:${x.key}`))}
                onChange={(e) => onChange({ extras: { ...d.extras, [x.key]: e.target.value } })}
              />
              {x.hint && <span className="hint">{x.hint}</span>}
            </Field>
          ))}
        </div>
      </fieldset>

      <fieldset className="sp-group" disabled={!t.include}>
        <legend>
          Görseller ({d.images.length}/{rules.imagesMax})
        </legend>
        {err('images') && <span className="error-text">{err('images')}</span>}
        <div className="sp-images">
          {d.images.map((url, i) => (
            <figure key={url + i} className="sp-image">
              <img src={url} alt={`Görsel ${i + 1}`} loading="lazy" referrerPolicy="no-referrer" />
              <figcaption>
                {i === 0 ? (
                  <span className="badge tone-gold">Ana görsel</span>
                ) : (
                  <button type="button" className="icon-btn icon-btn-sm" title="Ana görsel yap" aria-label={`Görsel ${i + 1}: ana görsel yap`} onClick={() => onChange({ images: [url, ...d.images.filter((_, n) => n !== i)] })}>
                    <ArrowUpToLine size={15} />
                  </button>
                )}
                <button type="button" className="icon-btn icon-btn-sm" title="Kaldır" aria-label={`Görsel ${i + 1}: kaldır`} onClick={() => onChange({ images: d.images.filter((_, n) => n !== i) })}>
                  <X size={15} />
                </button>
              </figcaption>
            </figure>
          ))}
        </div>
        <div className="sp-add-image">
          <input className="input input-sm" placeholder="https://… görsel adresi ekle" value={newImage} onChange={(e) => setNewImage(e.target.value)} aria-label="Görsel adresi" />
          <button
            type="button"
            className="btn btn-sm"
            disabled={!/^https:\/\/\S+$/i.test(newImage.trim())}
            onClick={() => {
              onChange({ images: [...d.images, newImage.trim()] });
              setNewImage('');
            }}
          >
            <Plus size={15} aria-hidden="true" /> Ekle
          </button>
        </div>
      </fieldset>

      {rules.hasAttributes && (
        <fieldset className="sp-group" disabled={!t.include || t.busy}>
          <legend>Kategori özellikleri {t.busy && <Spinner size={15} />}</legend>
          {!d.categoryId ? (
            <p className="hint">Özellikler kategori seçilince gelir.</p>
          ) : attrs.length === 0 ? (
            <p className="hint">Bu kategoride özellik yok.</p>
          ) : (
            <>
              <div className="sp-attrs">
                {main.map((a) => (
                  <AttrRow key={a.id} store={t.store} a={a} value={d.attributes[a.id]} error={err(`attr:${a.id}`)} onSet={(text) => setAttr(a, text)} />
                ))}
              </div>
              {optional.length > 0 && (
                <>
                  <button type="button" className="link-btn" aria-expanded={showOptional} onClick={() => setShowOptional(!showOptional)}>
                    {showOptional ? 'Boş isteğe bağlı özellikleri gizle' : `Boş isteğe bağlı özellikler (${optional.length})`}
                  </button>
                  {showOptional && (
                    <div className="sp-attrs">
                      {optional.map((a) => (
                        <AttrRow key={a.id} store={t.store} a={a} value={d.attributes[a.id]} error={err(`attr:${a.id}`)} onSet={(text) => setAttr(a, text)} />
                      ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </fieldset>
      )}
    </div>
  );
}

function AttrRow({ store, a, value, error, onSet }: { store: Store; a: TargetAttribute; value: DraftValue | undefined; error?: string; onSet: (text: string) => void }) {
  const listId = `sp-dl-${store}-${a.id}`;
  const [text, setText] = useState(value?.text ?? '');
  useEffect(() => setText(value?.text ?? ''), [value?.text]);
  const commit = () => {
    if (text !== (value?.text ?? '')) onSet(text);
  };
  return (
    <div className={`sp-attr${error ? ' has-error' : ''}`}>
      <label className="sp-attr-name" htmlFor={`${listId}-in`}>
        {a.name}
        {a.required && <span className="sp-req" aria-label="zorunlu"> *</span>}
      </label>
      <div className="sp-attr-value">
        <input
          id={`${listId}-in`}
          className="input input-sm"
          list={a.values.length ? listId : undefined}
          value={text}
          placeholder={a.values.length ? (a.allowCustom ? 'Listeden seçin ya da yazın' : 'Listeden seçin') : 'Değer yazın'}
          aria-invalid={Boolean(error)}
          onChange={(e) => {
            setText(e.target.value);
            // Listeden seçilen değer hemen işlenir; elle yazılan, alandan çıkınca.
            if (a.values.some((v) => v.name === e.target.value)) onSet(e.target.value);
          }}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
        {a.values.length > 0 && (
          <datalist id={listId}>
            {a.values.slice(0, 3000).map((v) => (
              <option key={v.id} value={v.name} />
            ))}
          </datalist>
        )}
        {error && <span className="error-text">{error}</span>}
      </div>
      <div className="sp-attr-from">{value ? <span className={`badge ${value.from === 'elle' ? 'tone-info' : value.from === 'hatirlandi' ? 'tone-gold' : 'tone-good'}`}>{FROM_LABEL[value.from]}</span> : a.required ? <CircleAlert size={16} className="sp-missing" aria-label="Eksik" /> : null}</div>
    </div>
  );
}

function CategoryPicker({
  store,
  current,
  suggestions,
  busy,
  onPick,
  badge,
  error,
}: {
  store: Store;
  current: string;
  suggestions: Array<TargetCategory & { score?: number }>;
  busy: boolean;
  onPick: (c: TargetCategory) => void;
  badge: ReactNode;
  error?: string;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<TargetCategory[] | null>(null);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) {
      setResults(null);
      return;
    }
    let live = true;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const r = await api<{ categories: TargetCategory[] }>(`/api/listing/categories?store=${encodeURIComponent(store)}&q=${encodeURIComponent(q.trim())}`);
        if (live) setResults(r.categories);
      } catch {
        if (live) setResults([]);
      } finally {
        if (live) setSearching(false);
      }
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [q, store]);
  const others = useMemo(() => suggestions.filter((s) => s.path !== current).slice(0, 6), [suggestions, current]);
  const pick = (c: TargetCategory) => {
    onPick(c);
    setQ('');
    setResults(null);
  };
  return (
    <div className="sp-cat">
      <div className={`sp-cat-current${error ? ' has-error' : ''}`}>
        {busy ? <Spinner size={16} /> : null}
        <span className="sp-cat-path">{current || 'Kategori seçilmedi'}</span>
        {badge}
      </div>
      {error && <span className="error-text">{error}</span>}
      {others.length > 0 && (
        <div className="sp-cat-suggest">
          <span className="hint">Öneriler:</span>
          {others.map((s) => (
            <button key={s.id} type="button" className="sp-cat-chip" disabled={busy} onClick={() => pick(s)} title={s.path}>
              {s.path.split(' / ').slice(-2).join(' / ')}
            </button>
          ))}
        </div>
      )}
      <div className="sp-cat-search">
        <Search size={16} aria-hidden="true" />
        <input className="input input-sm" placeholder="Kategori ara (ör. komodin, tv ünitesi)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Kategori ara" />
        {searching && <RefreshCw size={15} className="spin" aria-hidden="true" />}
      </div>
      {results && (
        <ul className="sp-cat-results" role="listbox" aria-label="Kategori sonuçları">
          {results.length === 0 && <li className="hint">Sonuç yok</li>}
          {results.map((c) => (
            <li key={c.id}>
              <button type="button" role="option" aria-selected={c.path === current} disabled={busy} onClick={() => pick(c)}>
                {c.path}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
