import { ExternalLink, History, Link2, Lock, Save, Trophy, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { netAfterCommission } from '../../server/catalog.ts';
import { GROUP_LABEL } from '../../server/domain.ts';
import { api, type CatalogRow, type ListingView, type PriceRequest, type Session } from './api.ts';
import { FlagBadge, formatTl, Modal, Notice, parseTl, pct, Sparkline, Spinner, StoreLogo, storeLabel, tlInput, useToast, when } from './ui.tsx';

interface Draft {
  sale: string;
  list: string;
}

const idOf = (l: ListingView) => `${l.store}\u0000${l.key}`;

export function ProductDrawer({ session, row, onClose, onChanged, onPreview }: { session: Session; row: CatalogRow; onClose: () => void; onChanged: () => void; onPreview: (reqs: PriceRequest[]) => void }) {
  const toast = useToast();
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [all, setAll] = useState('');
  const [product, setProduct] = useState({ cost: tlInput(row.cost), min: tlInput(row.minPrice), max: tlInput(row.maxPrice), note: row.note });
  const [saving, setSaving] = useState(false);
  const [productError, setProductError] = useState('');
  const [remap, setRemap] = useState<ListingView | null>(null);

  useEffect(() => {
    setDrafts({});
    setProduct({ cost: tlInput(row.cost), min: tlInput(row.minPrice), max: tlInput(row.maxPrice), note: row.note });
  }, [row.sku]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !remap && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, remap]);

  const writable = row.listings.filter((l) => l.canWrite && !l.writeBlock);
  const requests = useMemo(() => {
    const out: PriceRequest[] = [];
    for (const l of row.listings) {
      const d = drafts[idOf(l)];
      if (!d) continue;
      const sale = parseTl(d.sale);
      const list = l.hasListPrice ? parseTl(d.list) : null;
      if (sale === null) continue;
      if (sale === l.salePrice && (list === null || list === l.listPrice)) continue;
      out.push({ store: l.store, key: l.key, newSale: sale, newList: list });
    }
    return out;
  }, [drafts, row.listings]);

  const invalid = Object.entries(drafts).some(([, d]) => d.sale.trim() !== '' && parseTl(d.sale) === null);

  function fillAll() {
    const k = parseTl(all);
    if (k === null) return;
    const next: Record<string, Draft> = { ...drafts };
    for (const l of writable) next[idOf(l)] = { sale: tlInput(k), list: next[idOf(l)]?.list ?? '' };
    setDrafts(next);
  }

  async function saveProduct() {
    const fields = { cost: product.cost, minPrice: product.min, maxPrice: product.max };
    const parsed: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (v.trim() === '') parsed[k] = null;
      else {
        const n = parseTl(v);
        if (n === null) return setProductError('Tutarları 1.234,50 biçiminde yazın.');
        parsed[k] = n / 100;
      }
    }
    setSaving(true);
    setProductError('');
    try {
      await api('/api/products', { sku: row.sku, ...parsed, note: product.note });
      toast('Ürün bilgisi kaydedildi');
      onChanged();
    } catch (e) {
      setProductError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title">
        <div className="drawer-head">
          <div className="thumb" style={{ width: 64, height: 64, ...(row.imageUrl ? { backgroundImage: `url("${row.imageUrl}")` } : {}) }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 id="drawer-title" style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.3 }}>
              {row.title || row.sku}
            </h2>
            <div className="row small" style={{ marginTop: 4 }}>
              <span className="product-sku">{row.sku}</span>
              <span className="badge tone-neutral">{GROUP_LABEL[row.group]}</span>
              {row.flags.map((f) => (
                <FlagBadge key={f} flag={f} />
              ))}
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Kapat">
            <X size={22} />
          </button>
        </div>

        <div className="drawer-body">
          <section className="card card-pad" aria-labelledby="pinfo">
            <h3 id="pinfo" className="section-title" style={{ fontSize: 17 }}>
              Maliyet ve fiyat sınırları
            </h3>
            <div className="form-grid">
              <MoneyField label="Maliyet" value={product.cost} onChange={(v) => setProduct({ ...product, cost: v })} help="Komisyon sonrası zarar uyarısı için" />
              <MoneyField label="Taban fiyat" value={product.min} onChange={(v) => setProduct({ ...product, min: v })} help="Bunun altına fiyat gönderilmez" />
              <MoneyField label="Tavan fiyat" value={product.max} onChange={(v) => setProduct({ ...product, max: v })} help="Bunun üstüne fiyat gönderilmez" />
              <label className="field">
                <span>Not</span>
                <input className="input" maxLength={300} value={product.note} onChange={(e) => setProduct({ ...product, note: e.target.value })} />
              </label>
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button type="button" className="btn btn-sm" onClick={saveProduct} disabled={saving}>
                {saving ? <Spinner size={16} /> : <Save size={16} aria-hidden="true" />} Kaydet
              </button>
              {productError && <span className="error-text">{productError}</span>}
            </div>
          </section>

          <section aria-labelledby="plist">
            <div className="row" style={{ marginBottom: 10 }}>
              <h3 id="plist" className="section-title" style={{ fontSize: 17, margin: 0 }}>
                Mağazalar ({row.listings.length})
              </h3>
              <span className="spacer" />
              {writable.length > 1 && (
                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    fillAll();
                  }}
                >
                  <label className="row small muted">
                    Hepsine aynı fiyat
                    <input className="input input-sm input-money" style={{ width: 130 }} inputMode="decimal" value={all} onChange={(e) => setAll(e.target.value)} placeholder="0,00" />
                  </label>
                  <button type="submit" className="btn btn-sm" disabled={parseTl(all) === null}>
                    Uygula
                  </button>
                </form>
              )}
            </div>
            <div className="listing-grid">
              {row.listings.map((l) => (
                <ListingCard
                  key={idOf(l)}
                  listing={l}
                  cost={row.cost}
                  draft={drafts[idOf(l)]}
                  onDraft={(d) => setDrafts({ ...drafts, [idOf(l)]: d })}
                  onRemap={() => setRemap(l)}
                />
              ))}
            </div>
          </section>
        </div>

        <div className="drawer-foot">
          {invalid && <span className="error-text">Geçersiz fiyat var; 1.234,50 biçiminde yazın.</span>}
          {session.marketplaces && <span className="hint">{requests.length ? `${requests.length} mağazada fiyat değişecek` : 'Değiştirmek istediğiniz mağazanın yeni fiyatını yazın.'}</span>}
          <span className="spacer" />
          <button type="button" className="btn" onClick={() => setDrafts({})} disabled={!Object.keys(drafts).length}>
            Değişiklikleri sil
          </button>
          <button type="button" className="btn btn-primary" disabled={!requests.length || invalid} onClick={() => onPreview(requests)}>
            Önizle ve gönder
          </button>
        </div>
      </aside>
      {remap && <RemapModal listing={remap} sku={row.sku} onClose={() => setRemap(null)} onSaved={() => { setRemap(null); onChanged(); }} />}
    </>
  );
}

function MoneyField({ label, value, onChange, help }: { label: string; value: string; onChange: (v: string) => void; help: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input className="input input-money" inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Boş" />
      <span className="hint" style={{ fontWeight: 400 }}>
        {help}
      </span>
    </label>
  );
}

function ListingCard({ listing: l, cost, draft, onDraft, onRemap }: { listing: ListingView; cost: number | null; draft?: Draft; onDraft: (d: Draft) => void; onRemap: () => void }) {
  const [history, setHistory] = useState<{ prices: Array<{ at: number; salePrice: number | null; source: string }> } | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const newSale = draft ? parseTl(draft.sale) : null;
  const shown = newSale ?? l.salePrice;
  const net = shown !== null ? netAfterCommission(shown, l.commissionRate) : null;
  const loss = cost !== null && net !== null && net < cost;
  const changed = newSale !== null && newSale !== l.salePrice;
  const bb = l.buybox;
  const lost = bb?.rank != null && bb.rank > 1;

  useEffect(() => {
    if (!showHistory || history) return;
    api<{ prices: Array<{ at: number; salePrice: number | null; source: string }> }>(`/api/catalog/history?store=${l.store}&key=${encodeURIComponent(l.key)}`).then(setHistory).catch(() => setHistory({ prices: [] }));
  }, [showHistory, history, l.store, l.key]);

  return (
    <div className={`listing-card${changed ? ' is-changed' : ''}`}>
      <div style={{ minWidth: 0 }}>
        <StoreLogo store={l.store} />
        <div className="row small" style={{ marginTop: 4, gap: 6 }}>
          <span className={`badge ${l.onSale ? 'tone-good' : 'tone-neutral'}`}>{l.status}</span>
          {l.locked && (
            <span className="badge tone-warn">
              <Lock size={12} aria-hidden="true" /> Kilitli
            </span>
          )}
        </div>
        <div className="product-sku" style={{ marginTop: 4 }}>
          {l.stockCode}
          {l.stockCode !== l.key && ` · ${l.key}`}
        </div>
        <div className="row small" style={{ gap: 4, marginTop: 2 }}>
          {l.productUrl && (
            <a href={l.productUrl} target="_blank" rel="noreferrer noopener" className="row" style={{ gap: 4 }}>
              <ExternalLink size={14} aria-hidden="true" /> Ürün sayfası
            </a>
          )}
          <button type="button" className="btn-ghost row small" style={{ gap: 4, border: 0, color: 'var(--color-muted)', padding: '4px 6px' }} onClick={onRemap}>
            <Link2 size={14} aria-hidden="true" /> Kodu bağla
          </button>
        </div>
      </div>
      <div className="kv">
        <span className="k">Satış fiyatı</span>
        <span className="v num">{formatTl(l.salePrice)}</span>
        {l.listPrice !== null && <span className="hint num">Liste {formatTl(l.listPrice)}</span>}
      </div>
      <div className="kv">
        <span className="k">Stok · Komisyon</span>
        <span className="v num">{l.quantity ?? '—'} adet</span>
        <span className="hint num">{l.commissionRate == null ? 'Komisyon bilinmiyor' : `%${l.commissionRate.toLocaleString('tr-TR')} → ${formatTl(net)}`}</span>
        {loss && <span className="error-text small">Maliyetin altında</span>}
      </div>
      <div className="kv">
        <span className="k">Buybox</span>
        {bb?.rank != null ? (
          <>
            <span className={`v ${lost ? 'diff-up' : 'diff-down'}`}>
              <Trophy size={14} aria-hidden="true" style={{ verticalAlign: -2 }} /> {bb.rank === 1 ? (bb.hasMultiple === false ? 'Tek satıcı' : 'Sizde') : `${bb.rank}. sıradasınız`}
            </span>
            {lost && <span className="hint num">Buybox {formatTl(bb.buyboxPrice)} ({pct(l.salePrice && bb.buyboxPrice ? (l.salePrice - bb.buyboxPrice) / bb.buyboxPrice : null)})</span>}
            <span className="hint">{when(bb.checkedAt)}</span>
          </>
        ) : (
          <span className="hint">{l.buybox ? 'Sıra yok' : 'Bilgi yok'}</span>
        )}
      </div>
      <div className="price-edit">
        {l.canWrite && !l.writeBlock ? (
          <>
            <label className="price-edit-row">
              <span className="visually-hidden">{storeLabel(l.store)} yeni satış fiyatı</span>
              <input
                className="input input-money"
                inputMode="decimal"
                placeholder={tlInput(l.salePrice) || 'Yeni fiyat'}
                value={draft?.sale ?? ''}
                onChange={(e) => onDraft({ sale: e.target.value, list: draft?.list ?? '' })}
                aria-invalid={draft?.sale ? parseTl(draft.sale) === null : undefined}
              />
              <span className="tl">₺</span>
            </label>
            {l.hasListPrice && (
              <label className="price-edit-row">
                <span className="hint nowrap">Liste</span>
                <input className="input input-money input-sm" inputMode="decimal" placeholder={tlInput(l.listPrice) || 'değişmesin'} value={draft?.list ?? ''} onChange={(e) => onDraft({ sale: draft?.sale ?? '', list: e.target.value })} />
              </label>
            )}
            {changed && l.salePrice && <span className={`small num ${newSale! > l.salePrice ? 'diff-up' : 'diff-down'}`}>{pct((newSale! - l.salePrice) / l.salePrice)}</span>}
          </>
        ) : (
          <Notice tone="info">
            <span className="small">{l.writeBlock}</span>
          </Notice>
        )}
      </div>
      {(bb?.competitors.length ?? 0) > 0 && (
        <div className="competitors" aria-label="Rakipler">
          {bb!.competitors.slice(0, 8).map((c) => (
            <div key={`${c.rank}${c.merchant}`} className={`competitor${c.isUs ? ' is-us' : ''}`}>
              <span className="num">{c.rank}.</span>
              <span style={{ overflowWrap: 'anywhere' }}>{c.isUs ? `${c.merchant} (siz)` : c.merchant}</span>
              <span className="right num">{formatTl(c.price)}</span>
              <span className="hint">{c.dispatchDays != null ? `${c.dispatchDays} gün kargo` : ''}</span>
              <span className="hint">{c.rating != null ? `★ ${c.rating}` : ''}</span>
            </div>
          ))}
        </div>
      )}
      <div style={{ gridColumn: '1 / -1' }}>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowHistory(!showHistory)} aria-expanded={showHistory}>
          <History size={16} aria-hidden="true" /> Fiyat geçmişi
        </button>
        {showHistory &&
          (history ? (
            <div style={{ display: 'grid', gap: 6 }}>
              <Sparkline label={`${storeLabel(l.store)} fiyat geçmişi`} points={history.prices.map((p) => ({ at: p.at, value: p.salePrice }))} />
              <div className="small muted">
                {history.prices.slice(0, 6).map((p) => (
                  <div key={p.at} className="row" style={{ gap: 8 }}>
                    <span className="num">{when(p.at)}</span>
                    <strong className="num">{formatTl(p.salePrice)}</strong>
                    <span className="badge tone-neutral">{p.source === 'panel' ? 'Panelden' : 'Çekim'}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <Spinner />
          ))}
      </div>
    </div>
  );
}

function RemapModal({ listing, sku, onClose, onSaved }: { listing: ListingView; sku: string; onClose: () => void; onSaved: () => void }) {
  const [master, setMaster] = useState(sku);
  const [error, setError] = useState('');
  const save = async () => {
    try {
      await api('/api/sku-map', { store: listing.store, stockCode: listing.stockCode, masterSku: master });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Modal
      title="Stok kodunu bağla"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Vazgeç
          </button>
          <button type="button" className="btn btn-primary" onClick={save}>
            Kaydet
          </button>
        </>
      }
    >
      <p>
        {storeLabel(listing.store)} mağazasındaki <code>{listing.stockCode}</code> kodlu ilan hangi ürünün satırında görünsün? Pazaryerinde kod yanlış yazıldıysa doğru ana kodu girin. Boş bırakırsanız
        bağlantı kaldırılır.
      </p>
      <label className="field">
        <span>Ana stok kodu</span>
        <input className="input mono" value={master} onChange={(e) => setMaster(e.target.value)} />
      </label>
      {error && <span className="error-text">{error}</span>}
    </Modal>
  );
}
