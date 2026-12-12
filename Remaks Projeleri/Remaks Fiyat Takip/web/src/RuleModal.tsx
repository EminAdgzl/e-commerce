import { Bot, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { computeTarget, type CompetitionRule, type RuleTarget } from '../../server/rule-target.ts';
import { api, type ListingView, type Session } from './api.ts';
import { formatTl, Modal, Notice, parseTl, Spinner, StoreLogo, tlInput, useToast } from './ui.tsx';

export interface AutoStatus {
  enabled: boolean;
  updatedAt: number | null;
  updatedBy: string | null;
  rules: number;
  active: number;
}

/**
 * Rekabet kuralı (Prapazar "Rekabet Analizi Ekle" alanları): taban, basamak, tavan, buybox altı / eşit / üstü,
 * referans (buybox satıcısı ya da en ucuz rakip), en düşük rakip mağaza puanı, hariç tutulan mağazalar.
 * Tek ilanda canlı hedef fiyat önizlemesi gösterilir.
 */
export function RuleModal({
  session,
  listings,
  defaults,
  auto,
  title,
  onClose,
  onSaved,
}: {
  session: Session;
  listings: ListingView[];
  defaults: { minPrice: number | null; maxPrice: number | null };
  auto: AutoStatus | null;
  title?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const existing = listings.length === 1 ? listings[0]!.rule : (listings.find((l) => l.rule)?.rule ?? null);
  const [min, setMin] = useState(tlInput(existing?.minPrice ?? defaults.minPrice));
  const [max, setMax] = useState(tlInput(existing?.maxPrice ?? defaults.maxPrice));
  const [step, setStep] = useState(tlInput(existing?.step ?? 100));
  const [target, setTarget] = useState<RuleTarget>(existing?.target ?? 'alti');
  const [useBuybox, setUseBuybox] = useState(existing?.useBuybox ?? true);
  const [rating, setRating] = useState(existing?.minRating == null ? '' : String(existing.minRating).replace('.', ','));
  const [excluded, setExcluded] = useState((existing?.excluded ?? []).join(', '));
  const [enabled, setEnabled] = useState(existing?.enabled ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const hasCompetitorList = listings.some((l) => (l.buybox?.competitors.length ?? 0) > 0);
  const rivals = useMemo(
    () => [...new Set(listings.flatMap((l) => (l.buybox?.competitors ?? []).filter((c) => !c.isUs && c.merchant).map((c) => c.merchant)))].slice(0, 12),
    [listings],
  );

  const draft: CompetitionRule | null = useMemo(() => {
    const minK = parseTl(min);
    const stepK = step.trim() === '' || step.trim() === '0' ? 0 : parseTl(step);
    if (minK === null || stepK === null) return null;
    const maxK = max.trim() ? parseTl(max) : null;
    return {
      store: listings[0]!.store,
      key: listings[0]!.key,
      enabled,
      minPrice: minK,
      maxPrice: maxK,
      step: stepK,
      target,
      useBuybox,
      minRating: rating.trim() ? Number(rating.replace(',', '.')) : null,
      excluded: excluded.split(',').map((s) => s.trim()).filter(Boolean),
      updatedAt: 0,
      updatedBy: '',
      lastRunAt: null,
      lastResult: '',
    };
  }, [min, max, step, target, useBuybox, rating, excluded, enabled, listings]);

  const previewFor = (l: ListingView) => (draft ? computeTarget({ ...draft, store: l.store, key: l.key }, l.onSale ? l.salePrice : null, l.buybox) : null);
  const single = listings.length === 1 ? listings[0]! : null;
  const singlePreview = single ? previewFor(single) : null;
  const changes = listings.map(previewFor).filter((r) => r?.price != null).length;

  async function save() {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ saved: number; sent: number }>('/api/competition/rules', {
        items: listings.map((l) => ({ store: l.store, key: l.key })),
        minPrice: min,
        maxPrice: max,
        step,
        target,
        useBuybox,
        minRating: rating,
        excluded,
        enabled,
      });
      toast(`${r.saved} ilana kural kaydedildi${r.sent ? `; ${r.sent} fiyat otomatik gönderildi` : ''}`);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api('/api/competition/rules/delete', { items: listings.map((l) => ({ store: l.store, key: l.key })) });
      toast('Kural kaldırıldı');
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={title ?? (single ? 'Rekabet kuralı' : `Rekabet kuralı · ${listings.length} ilan`)}
      onClose={onClose}
      footer={
        <>
          {listings.some((l) => l.rule) && (
            <button type="button" className="btn btn-danger" onClick={remove} disabled={busy}>
              <Trash2 size={16} aria-hidden="true" /> Kuralı kaldır
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            Vazgeç
          </button>
          <button type="button" className="btn btn-gold" onClick={save} disabled={busy || !draft || !session.user?.canUpdate}>
            {busy ? <Spinner /> : <Bot size={18} aria-hidden="true" />} Kaydet
          </button>
        </>
      }
    >
      {single && (
        <div className="row">
          <StoreLogo store={single.store} />
          <span className="product-sku">{single.stockCode}</span>
          <span className="spacer" />
          <span className="muted small">Şu an {formatTl(single.salePrice)}</span>
        </div>
      )}
      {auto && !auto.enabled && (
        <Notice tone="warn">
          Otomatik fiyatlandırma kapalı: kural hedef fiyatı hesaplar ama göndermez. Rekabet sayfasındaki anahtarı yönetici açar.
        </Notice>
      )}

      <div className="form-grid">
        <label className="field">
          <span>Taban fiyat (en düşük) *</span>
          <input className="input input-money" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} placeholder="ör. 899,90" data-autofocus />
          <span className="hint" style={{ fontWeight: 400 }}>Fiyat bunun altına hiç inmez.</span>
        </label>
        <label className="field">
          <span>Fiyat basamağı (TL) *</span>
          <input className="input input-money" inputMode="decimal" value={step} onChange={(e) => setStep(e.target.value)} placeholder="1,00" />
          <span className="hint" style={{ fontWeight: 400 }}>Rakibin kaç TL altına/üstüne gidilecek.</span>
        </label>
        <label className="field">
          <span>Tavan fiyat (en yüksek)</span>
          <input className="input input-money" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} placeholder="Boş" />
          <span className="hint" style={{ fontWeight: 400 }}>Rakip yoksa fiyat buraya çıkar.</span>
        </label>
      </div>

      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="field-label" style={{ marginBottom: 8 }}>
          Hangi fiyata göre?
        </legend>
        <div className="seg" role="group">
          <button type="button" className="seg-btn" aria-pressed={useBuybox} onClick={() => setUseBuybox(true)}>
            Buybox satıcısı
          </button>
          <button type="button" className="seg-btn" aria-pressed={!useBuybox} onClick={() => setUseBuybox(false)}>
            En ucuz rakip
          </button>
        </div>
        <div className="seg" role="group" style={{ marginTop: 10 }}>
          {(
            [
              ['alti', '< Altına in'],
              ['esit', '= Eşitle'],
              ['ustu', '> Üstünde kal'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" className="seg-btn" aria-pressed={target === id} onClick={() => setTarget(id)}>
              {label}
            </button>
          ))}
        </div>
        <p className="hint" style={{ marginTop: 6 }}>
          Buybox sizdeyse fiyat, ikinci satıcının {target === 'alti' ? 'basamak kadar altına' : target === 'ustu' ? 'basamak kadar üstüne' : 'fiyatına'} çıkarılır (kâr artırma).
        </p>
      </fieldset>

      <div className="form-grid">
        <label className="field">
          <span>En düşük rakip mağaza puanı</span>
          <input className="input" inputMode="decimal" value={rating} onChange={(e) => setRating(e.target.value)} placeholder="Boş: puana bakılmaz" />
          <span className="hint" style={{ fontWeight: 400 }}>Bu puanın altındaki rakipler hesaba katılmaz (0-10).</span>
        </label>
        <label className="field" style={{ gridColumn: 'span 2' }}>
          <span>Hariç tutulacak mağazalar</span>
          <input className="input" value={excluded} onChange={(e) => setExcluded(e.target.value)} placeholder="Virgülle ayırın" />
          {rivals.length > 0 && (
            <span className="row" style={{ gap: 6 }}>
              {rivals.map((r) => (
                <button
                  key={r}
                  type="button"
                  className="badge tone-neutral"
                  style={{ border: 0, cursor: 'pointer' }}
                  onClick={() => setExcluded((v) => (v.split(',').map((s) => s.trim()).includes(r) ? v : [v.trim(), r].filter(Boolean).join(', ')))}
                >
                  + {r}
                </button>
              ))}
            </span>
          )}
        </label>
      </div>
      {!hasCompetitorList && (
        <p className="hint">Trendyol rakip adı ve puanı vermez; puan ve hariç tutma yalnızca Hepsiburada ilanlarında uygulanır.</p>
      )}

      <label className="check">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Kural açık
      </label>

      {single && singlePreview && (
        <div className={`notice ${singlePreview.price != null ? 'tone-info' : 'tone-neutral'}`} aria-live="polite">
          <div>
            {singlePreview.price != null ? (
              <>
                <strong>Yeni fiyat: {formatTl(singlePreview.price)}</strong>{' '}
                <span className={singlePreview.price < (single.salePrice ?? 0) ? 'diff-down' : 'diff-up'}>
                  ({singlePreview.price < (single.salePrice ?? 0) ? '↓' : '↑'} {formatTl(Math.abs(singlePreview.price - (single.salePrice ?? 0)))})
                </span>
                <div className="small">{singlePreview.reason}</div>
              </>
            ) : (
              <span className="small">{singlePreview.reason}</span>
            )}
          </div>
        </div>
      )}
      {!single && draft && <p className="hint">Bu kuralla şu an {changes} ilanın fiyatı değişir.</p>}
      {error && <Notice tone="bad">{error}</Notice>}
    </Modal>
  );
}
