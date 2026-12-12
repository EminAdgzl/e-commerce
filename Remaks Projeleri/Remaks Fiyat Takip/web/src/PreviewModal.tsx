import { AlertTriangle, Ban, Send } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api, ApiError, type PreviewRow, type PriceRequest, type Session } from './api.ts';
import { formatTl, Modal, Notice, pct, Spinner, StoreLogo, useToast } from './ui.tsx';

/**
 * Gönderimden önce son kontrol: eski → yeni fiyat ve stok, uyarılar ve engeller.
 * Engelli satırlar gönderilmez; büyük değişiklik ayrıca onay ister. Sunucu aynı denetimi yeniden yapar.
 */
export function PreviewModal({ session, requests, onClose, onSubmitted }: { session: Session; requests: PriceRequest[]; onClose: () => void; onSubmitted: (jobId: number) => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [error, setError] = useState('');
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [confirmBig, setConfirmBig] = useState(false);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const canUpdate = session.user?.canUpdate === true;

  useEffect(() => {
    let alive = true;
    api<{ rows: PreviewRow[] }>('/api/prices/preview', { changes: requests })
      .then((r) => alive && setRows(r.rows))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [requests]);

  const id = (r: { store: string; key: string }) => `${r.store}\u0000${r.key}`;
  const sendable = useMemo(() => (rows ?? []).filter((r) => !r.block && !excluded.has(id(r))), [rows, excluded]);
  const blocked = (rows ?? []).filter((r) => r.block);
  const big = sendable.filter((r) => r.big);
  const warned = sendable.filter((r) => r.warnings.length);
  const ups = sendable.filter((r) => (r.diff ?? 0) > 0).length;
  const downs = sendable.filter((r) => (r.diff ?? 0) < 0).length;
  const priceCount = sendable.filter((r) => r.newSale !== null).length;
  const stockCount = sendable.filter((r) => r.newQty !== null).length;
  const closing = sendable.filter((r) => r.newQty === 0).length;
  const hasStock = (rows ?? []).some((r) => r.newQty !== null);
  const hasPrice = (rows ?? []).some((r) => r.newSale !== null) || !hasStock;
  const what = [priceCount ? `${priceCount} fiyat` : '', stockCount ? `${stockCount} stok` : ''].filter(Boolean).join(' + ') || '0 değişiklik';

  async function submit() {
    setSending(true);
    setError('');
    try {
      const result = await api<{ jobId: number }>('/api/prices/submit', {
        changes: sendable.map((r) => ({ store: r.store, key: r.key, newSale: r.newSale, newList: r.newList, newQty: r.newQty })),
        confirmBig,
        note,
      });
      toast(`${what} gönderime alındı. Sonuçlar Güncellemeler sayfasında.`);
      onSubmitted(result.jobId);
    } catch (e) {
      if (e instanceof ApiError && Array.isArray((e.body as { rows?: unknown })?.rows)) setRows((e.body as { rows: PreviewRow[] }).rows);
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal
      wide
      title={hasStock && !hasPrice ? 'Stok değişikliğini kontrol edin' : hasStock ? 'Fiyat ve stok değişikliğini kontrol edin' : 'Fiyat değişikliğini kontrol edin'}
      onClose={onClose}
      footer={
        <>
          {!canUpdate && <span className="error-text">Gönderme yetkiniz yok. Yöneticinizden isteyin.</span>}
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            Vazgeç
          </button>
          <button type="button" className="btn btn-gold" disabled={!rows || sendable.length === 0 || sending || !canUpdate || (big.length > 0 && !confirmBig)} onClick={submit}>
            {sending ? <Spinner /> : <Send size={18} aria-hidden="true" />}
            {what} pazaryerlerine gönder
          </button>
        </>
      }
    >
      {!rows && !error && (
        <div className="stack">
          <div className="skeleton" style={{ height: 48 }} />
          <div className="skeleton" style={{ height: 220 }} />
        </div>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
      {rows && (
        <>
          <div className="summary-strip">
            <span>
              <strong>{sendable.length}</strong> ilan gönderilecek
            </span>
            {priceCount > 0 && (
              <>
                <span className="diff-up">{ups} fiyat artışı</span>
                <span className="diff-down">{downs} fiyat düşüşü</span>
              </>
            )}
            {stockCount > 0 && <span>{stockCount} stok değişikliği</span>}
            {closing > 0 && <span className="diff-down">{closing} ilan satışa kapanacak</span>}
            {blocked.length > 0 && (
              <span className="error-text">
                <Ban size={15} aria-hidden="true" style={{ verticalAlign: -2 }} /> {blocked.length} gönderilemez
              </span>
            )}
            {warned.length > 0 && (
              <span style={{ color: 'var(--color-amber)', fontWeight: 600 }}>
                <AlertTriangle size={15} aria-hidden="true" style={{ verticalAlign: -2 }} /> {warned.length} uyarılı
              </span>
            )}
          </div>
          {session.demo && <Notice tone="info">Demo modu: değişiklikler hiçbir pazaryerine gitmez, örnek veride denenir.</Notice>}
          <div className="table-wrap" style={{ maxHeight: '52vh' }}>
            <table className="data">
              <thead>
                <tr>
                  <th className="sel">
                    <span className="visually-hidden">Gönderilsin</span>
                  </th>
                  <th>Mağaza</th>
                  <th>Ürün</th>
                  {hasPrice && (
                    <>
                      <th className="right">Fiyat şu an</th>
                      <th className="right">Yeni fiyat</th>
                      <th className="right">Değişim</th>
                    </>
                  )}
                  {hasStock && <th className="right">Stok</th>}
                  <th>Kontrol</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const off = excluded.has(id(r));
                  return (
                    <tr key={id(r)} className={r.block ? 'row-blocked' : off ? 'row-blocked' : ''}>
                      <td className="sel">
                        <input
                          type="checkbox"
                          aria-label={`${r.title || r.stockCode} gönderilsin`}
                          checked={!r.block && !off}
                          disabled={Boolean(r.block)}
                          onChange={() =>
                            setExcluded((s) => {
                              const next = new Set(s);
                              if (next.has(id(r))) next.delete(id(r));
                              else next.add(id(r));
                              return next;
                            })
                          }
                        />
                      </td>
                      <td>
                        <StoreLogo store={r.store} />
                      </td>
                      <td>
                        <div className="product-title" style={{ maxWidth: 360 }}>
                          {r.title || '—'}
                        </div>
                        <div className="product-sku">{r.stockCode || r.key}</div>
                      </td>
                      {hasPrice && (
                        <>
                          <td className="right num">
                            <div className={r.newSale === null ? 'muted' : ''}>{formatTl(r.oldSale)}</div>
                            {r.newSale !== null && r.oldList !== null && <div className="hint">Liste {formatTl(r.oldList)}</div>}
                          </td>
                          <td className="right num">
                            {r.newSale === null ? (
                              <span className="muted">değişmiyor</span>
                            ) : (
                              <>
                                <div className="price">{formatTl(r.newSale)}</div>
                                {r.newList !== null && <div className="hint">Liste {formatTl(r.newList)}</div>}
                              </>
                            )}
                          </td>
                          <td className={`right num ${(r.diff ?? 0) > 0 ? 'diff-up' : (r.diff ?? 0) < 0 ? 'diff-down' : ''}`}>{r.newSale === null ? '' : pct(r.diff)}</td>
                        </>
                      )}
                      {hasStock && (
                        <td className="right num" style={{ whiteSpace: 'nowrap' }}>
                          {r.newQty === null ? (
                            <span className="muted">{r.oldQty === null ? '—' : r.oldQty.toLocaleString('tr-TR')} adet</span>
                          ) : (
                            <>
                              <span className="muted">{r.oldQty === null ? '—' : r.oldQty.toLocaleString('tr-TR')}</span> →{' '}
                              <strong className={r.newQty === 0 ? 'qty-zero' : (r.oldQty ?? 0) < r.newQty ? 'qty-up' : ''}>{r.newQty.toLocaleString('tr-TR')}</strong> adet
                            </>
                          )}
                        </td>
                      )}
                      <td style={{ minWidth: 240 }}>
                        {r.block ? (
                          <span className="badge tone-bad" style={{ whiteSpace: 'normal' }}>
                            {r.block}
                          </span>
                        ) : r.warnings.length ? (
                          <div className="stack" style={{ gap: 4 }}>
                            {r.warnings.map((w) => (
                              <span key={w} className="badge tone-warn" style={{ whiteSpace: 'normal' }}>
                                {w}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="badge tone-good">Uygun</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {big.length > 0 && (
            <label className="check notice tone-warn">
              <input type="checkbox" checked={confirmBig} onChange={(e) => setConfirmBig(e.target.checked)} />
              <span>
                {big.length} üründe fiyat %30'dan fazla değişiyor. Kontrol ettim, göndermek istiyorum.
              </span>
            </label>
          )}
          <label className="field">
            <span>Not (isteğe bağlı)</span>
            <input className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ör. Kasım kampanyası öncesi fiyat düzeltmesi" />
          </label>
          <p className="hint">Gönderim geri alınamaz; her ilan bir kez gönderilir. Pazaryeri kabul edince panel ilanları yeniden çeker ve yeni fiyat/stoğu doğrular.</p>
        </>
      )}
    </Modal>
  );
}
