import { Eye, Minus, PackageX, Plus, Equal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { skuKey, STORES, type Store } from '../../server/domain.ts';
import type { CatalogRow, ListingView, PriceRequest, Session } from './api.ts';
import { Modal, Notice, StoreLogo } from './ui.tsx';

export type StockMode = 'ayarla' | 'ekle' | 'azalt' | 'kapat';

const MODES: Array<{ id: StockMode; label: string; help: string; icon: typeof Plus }> = [
  { id: 'ayarla', label: 'Stoğu şu olsun', help: 'Seçili mağazalardaki ilanların hepsine aynı adet yazılır. Stoğu 0 olan ilan satışa açılır.', icon: Equal },
  { id: 'ekle', label: 'Stok ekle', help: 'Her ilanın şu anki adedine eklenir (ör. üretimden 20 adet geldi).', icon: Plus },
  { id: 'azalt', label: 'Stok azalt', help: "Her ilanın şu anki adedinden düşülür; 0'ın altına inmez.", icon: Minus },
  { id: 'kapat', label: 'Satışa kapat', help: 'Stok 0 gönderilir; ilanlar satıştan kalkar. Açmak için yeniden stok girin.', icon: PackageX },
];

/** Bir ilanın yeni adedi; değişmiyorsa null. Ekle/azalt son çekimdeki adet üzerinden hesaplanır. */
export function nextQty(current: number | null, mode: StockMode, amount: number | null, max: number): number | null {
  let next: number | null = null;
  if (mode === 'kapat') next = 0;
  else if (amount === null) return null;
  else if (mode === 'ayarla') next = amount;
  else if (current === null) return null;
  else next = mode === 'ekle' ? current + amount : current - amount;
  next = Math.min(Math.max(next, 0), max);
  return next === current ? null : next;
}

/**
 * Stok gönderimi: tek ürünün ya da seçili ürünlerin bütün mağaza ilanlarına aynı anda.
 * Ek kodlu ilanlar (_1, _2: aynı ürün farklı adla) isteğe bağlı dahil edilir.
 */
export function StockModal({ session, rows, onClose, onPreview }: { session: Session; rows: CatalogRow[]; onClose: () => void; onPreview: (reqs: PriceRequest[]) => void }) {
  const all = useMemo(() => rows.flatMap((r) => r.listings.map((l) => ({ row: r, l }))), [rows]);
  const stores = useMemo(() => STORES.filter((s) => all.some((x) => x.l.store === s)), [all]);
  const [mode, setMode] = useState<StockMode>('ayarla');
  const [value, setValue] = useState('');
  const [chosen, setChosen] = useState<Set<Store>>(() => new Set(stores.filter((s) => all.some((x) => x.l.store === s && !x.l.stockBlock))));
  const [withVariants, setWithVariants] = useState(true);
  const hasVariants = all.some((x) => skuKey(x.l.stockCode) !== x.row.sku);
  const amount = /^\d{1,5}$/.test(value.trim()) ? Number(value.trim()) : null;

  const plan = useMemo(() => {
    const reqs: PriceRequest[] = [];
    const blocked: Array<{ l: ListingView; reason: string }> = [];
    let same = 0;
    for (const { row, l } of all) {
      if (!chosen.has(l.store)) continue;
      if (!withVariants && skuKey(l.stockCode) !== row.sku) continue;
      if (l.stockBlock) {
        blocked.push({ l, reason: l.stockBlock });
        continue;
      }
      const q = nextQty(l.quantity, mode, amount, l.maxStock);
      if (q === null) {
        if (amount !== null || mode === 'kapat') same++;
        continue;
      }
      reqs.push({ store: l.store, key: l.key, newSale: null, newList: null, newQty: q });
    }
    return { reqs, blocked, same };
  }, [all, chosen, withVariants, mode, amount]);

  const perStore = useMemo(() => {
    const m = new Map<Store, { count: number; total: number; known: boolean }>();
    for (const { row, l } of all) {
      if (!withVariants && skuKey(l.stockCode) !== row.sku) continue;
      const cur = m.get(l.store) ?? { count: 0, total: 0, known: true };
      cur.count++;
      if (l.quantity === null) cur.known = false;
      else cur.total += l.quantity;
      m.set(l.store, cur);
    }
    return m;
  }, [all, withVariants]);

  const needsValue = mode !== 'kapat';
  const invalid = needsValue && value.trim() !== '' && amount === null;
  const title = rows.length === 1 ? `Stok · ${rows[0]!.sku}` : `Toplu stok · ${rows.length} ürün`;

  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <span className="hint">
            {plan.reqs.length} ilanda stok değişecek
            {plan.same ? ` · ${plan.same} ilan zaten bu adette` : ''}
            {plan.blocked.length ? ` · ${plan.blocked.length} ilan gönderilemez, atlanacak` : ''}
          </span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            Vazgeç
          </button>
          <button type="button" className="btn btn-primary" disabled={!plan.reqs.length} onClick={() => onPreview(plan.reqs)}>
            <Eye size={18} aria-hidden="true" /> Önizle
          </button>
        </>
      }
    >
      <fieldset className="plain-fieldset">
        <legend className="field-label">Ne yapılsın?</legend>
        <div className="seg" role="group">
          {MODES.map((m) => (
            <button key={m.id} type="button" className="seg-btn" aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>
              <m.icon size={15} aria-hidden="true" /> {m.label}
            </button>
          ))}
        </div>
        <p className="hint" style={{ marginTop: 8 }}>
          {MODES.find((m) => m.id === mode)!.help}
        </p>
      </fieldset>

      {needsValue && (
        <label className="field" style={{ maxWidth: 220 }}>
          <span>{mode === 'ayarla' ? 'Adet' : mode === 'ekle' ? 'Eklenecek adet' : 'Düşülecek adet'}</span>
          <input
            className="input num"
            inputMode="numeric"
            data-autofocus
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/[^\d]/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && plan.reqs.length && onPreview(plan.reqs)}
            placeholder={mode === 'ayarla' ? 'ör. 25' : 'ör. 10'}
            aria-invalid={invalid || undefined}
          />
        </label>
      )}

      <fieldset className="plain-fieldset">
        <legend className="field-label">Hangi mağazalarda?</legend>
        <div className="stock-stores">
          {stores.map((s) => {
            const info = perStore.get(s);
            return (
              <label key={s} className={`stock-store${chosen.has(s) ? ' is-on' : ''}`}>
                <input
                  type="checkbox"
                  checked={chosen.has(s)}
                  onChange={() =>
                    setChosen((c) => {
                      const next = new Set(c);
                      if (next.has(s)) next.delete(s);
                      else next.add(s);
                      return next;
                    })
                  }
                />
                <StoreLogo store={s} />
                {info && (
                  <span className="stock-store-meta num">
                    {info.count > 1 ? `${info.count} ilan · ` : ''}
                    {info.known ? `${info.total.toLocaleString('tr-TR')} adet` : 'adet bilinmiyor'}
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </fieldset>

      {hasVariants && (
        <label className="check">
          <input type="checkbox" checked={withVariants} onChange={(e) => setWithVariants(e.target.checked)} />
          <span>
            Ek kodlu ilanlar da (_1, _2…) <span className="hint">aynı ürünün farklı adla açılmış ilanları; her birine aynı adet yazılır</span>
          </span>
        </label>
      )}

      {plan.blocked.length > 0 && (
        <Notice tone="warn">
          {[...new Set(plan.blocked.map((b) => b.reason))].slice(0, 3).map((r) => (
            <div key={r}>{r}</div>
          ))}
        </Notice>
      )}
      {session.demo && <Notice tone="info">Demo modu: stoklar hiçbir pazaryerine gitmez.</Notice>}
    </Modal>
  );
}
