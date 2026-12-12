import { ImageOff, Lock, Undo2 } from 'lucide-react';
import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { skuKey, type Store } from '../../server/domain.ts';
import type { CatalogRow, ListingView } from './api.ts';
import { pendingId, QtyRange, type CardActions, type Pending } from './ProductCard.tsx';
import { BRAND_LABEL_OF, FlagBadge, formatTl, Highlight, marketplaceLabel, parseTl, tlInput } from './ui.tsx';

/**
 * Sıkı tablo görünümü: her ürün bir satır, her mağaza bir sütun (fiyat + stok).
 * Kart görünümüyle aynı bekleyen değişiklikleri kullanır; fiyata ya da adede tıklayıp yazılır.
 */
export function ProductTable({
  rows,
  stores,
  selected,
  pending,
  actions,
  terms,
}: {
  rows: CatalogRow[];
  stores: Store[];
  selected: Set<string>;
  pending: Map<string, Pending>;
  actions: CardActions;
  terms: string[];
}) {
  return (
    <div className="table-wrap ptable-wrap">
      <table className="data ptable">
        <thead>
          <tr>
            <th className="sel stick-0">
              <span className="visually-hidden">Seç</span>
            </th>
            <th className="stick-1">Ürün</th>
            {stores.map((s) => (
              <th key={s} className="ptable-store">
                <span className="ptable-store-name">
                  <img src={`/logos/${s}.png`} alt="" width={18} height={18} />
                  {marketplaceLabel(s)}
                </span>
                {BRAND_LABEL_OF(s) !== 'Remaks' && <span className="badge tone-gold chip-brand">{BRAND_LABEL_OF(s)}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <ProductRow key={r.sku} row={r} stores={stores} selected={selected.has(r.sku)} pending={pending} actions={actions} terms={terms} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

const ProductRow = memo(function ProductRow({
  row,
  stores,
  selected,
  pending,
  actions,
  terms,
}: {
  row: CatalogRow;
  stores: Store[];
  selected: boolean;
  pending: Map<string, Pending>;
  actions: CardActions;
  terms: string[];
}) {
  return (
    <tr className={selected ? 'is-selected' : undefined}>
      <td className="sel stick-0">
        <input type="checkbox" aria-label={`${row.sku} seç`} checked={selected} onChange={() => actions.onToggle(row.sku)} />
      </td>
      <td className="stick-1">
        <div className="product-cell ptable-product">
          <button type="button" className="thumb" style={row.imageUrl ? { backgroundImage: `url("${row.imageUrl}")` } : undefined} onClick={() => actions.onOpen(row.sku)} aria-label="Ürün ayrıntısını aç">
            {!row.imageUrl && <ImageOff size={16} aria-hidden="true" />}
          </button>
          <div style={{ minWidth: 0 }}>
            <button type="button" className="link-btn product-title" onClick={() => actions.onOpen(row.sku)} title={row.title}>
              {row.title ? <Highlight text={row.title} terms={terms} /> : <span className="muted">Ad yok</span>}
            </button>
            <div className="product-sku">
              <Highlight text={row.sku} terms={terms} />
            </div>
            <div className="ptable-sum">
              <span className="num">
                {row.minSale === null ? '—' : row.minSale === row.maxSale ? formatTl(row.minSale) : `${formatTl(row.minSale)} – ${formatTl(row.maxSale)}`}
                <span aria-hidden="true"> · </span>
                <QtyRange min={row.minQty} max={row.maxQty} />
              </span>
              {row.flags
                .filter((f) => f !== 'stok-yok' && f !== 'tek-pazaryeri')
                .slice(0, 3)
                .map((f) => (
                  <FlagBadge key={f} flag={f} />
                ))}
            </div>
          </div>
        </div>
      </td>
      {stores.map((s) => (
        <td key={s} className="ptable-cell">
          <StoreCell row={row} listings={row.listings.filter((l) => l.store === s)} pending={pending} actions={actions} />
        </td>
      ))}
    </tr>
  );
});

/** Mağazanın bu üründeki ilanlarından biri (bekleyen > ana kodlu satıştaki > satıştaki); diğerleri "+N" ile çekmecede. */
function StoreCell({ row, listings, pending, actions }: { row: CatalogRow; listings: ListingView[]; pending: Map<string, Pending>; actions: CardActions }) {
  if (!listings.length) return <span className="empty-cell ptable-empty">—</span>;
  const rank = (l: ListingView) => (pending.has(pendingId(l)) ? 8 : 0) + (skuKey(l.stockCode) === row.sku && l.onSale ? 2 : 0) + (l.onSale ? 1 : 0);
  const l = listings.reduce((best, x) => (rank(x) > rank(best) ? x : best));
  const p = pending.get(pendingId(l));
  const sale = p?.sale ?? null;
  const qty = p?.qty ?? null;
  const editable = l.canWrite && !l.writeBlock;
  const bb = l.buybox;
  const bbState = bb?.rank == null ? null : bb.rank === 1 ? (bb.hasMultiple === false ? 'solo' : 'won') : 'lost';
  const label = `${marketplaceLabel(l.store)} ${BRAND_LABEL_OF(l.store)}`;

  return (
    <div className={`tcell${l.onSale ? '' : ' is-off'}${p ? ' is-pending' : ''}`}>
      <InlineEdit
        className="tcell-price num"
        disabled={!editable}
        title={editable ? 'Fiyatı değiştirmek için tıklayın' : (l.writeBlock ?? '')}
        label={`${label} yeni fiyat`}
        inputMode="decimal"
        initial={() => tlInput(sale ?? l.salePrice)}
        onCommit={(text) => {
          const k = parseTl(text);
          actions.onPending(l, k === null || k === l.salePrice ? null : k);
        }}
      >
        {sale !== null ? (
          <>
            <span className="price-old">{formatTl(l.salePrice)}</span>
            <span className="price-new">{formatTl(sale)}</span>
          </>
        ) : (
          formatTl(l.salePrice)
        )}
        {!editable && <Lock size={12} aria-hidden="true" className="muted" />}
      </InlineEdit>
      <div className="tcell-meta">
        <span className={`dot ${l.onSale ? 'on' : 'off'}`} title={l.status} aria-label={l.status} />
        <InlineEdit
          className="tcell-qty num"
          disabled={!!l.stockBlock}
          title={l.stockBlock ?? 'Stoğu değiştirmek için tıklayın'}
          label={`${label} yeni stok adedi`}
          inputMode="numeric"
          initial={() => String(qty ?? l.quantity ?? '')}
          onCommit={(text) => {
            const v = text.replace(/[^\d]/g, '');
            const n = /^\d{1,5}$/.test(v) ? Math.min(Number(v), l.maxStock) : null;
            actions.onPendingQty(l, n === null || n === l.quantity ? null : n);
          }}
        >
          {qty !== null ? (
            <>
              <span className="price-old">{l.quantity ?? '—'}</span> <strong className={qty === 0 ? 'qty-zero' : 'price-new'}>{qty.toLocaleString('tr-TR')}</strong>
            </>
          ) : (
            <span className={l.quantity === 0 ? 'qty-zero' : undefined}>{l.quantity === null ? '—' : l.quantity.toLocaleString('tr-TR')}</span>
          )}{' '}
          adet
        </InlineEdit>
        {bbState && (
          <span className={`tcell-bb ${bbState}`} title={bbState === 'lost' ? `Buybox ${formatTl(bb!.buyboxPrice)}` : bbState === 'won' ? 'Buybox sizde' : 'Tek satıcı'}>
            {bbState === 'lost' ? `${bb!.rank}.` : '1.'}
          </span>
        )}
      </div>
      {(p || listings.length > 1) && (
        <div className="tcell-foot">
          {listings.length > 1 && (
            <button type="button" className="link-btn tcell-more" onClick={() => actions.onOpen(row.sku)} title="Bu mağazadaki diğer ilanlar ürün ayrıntısında">
              +{listings.length - 1} ilan
            </button>
          )}
          {p && (
            <button
              type="button"
              className="icon-btn chip-undo chip-undo-sm"
              aria-label={`${label} değişikliğini geri al`}
              onClick={() => {
                actions.onPending(l, null);
                actions.onPendingQty(l, null);
              }}
            >
              <Undo2 size={13} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Tıklanınca yerinde metin kutusuna dönen değer; Enter ya da odaktan çıkınca kaydeder, Esc vazgeçer. */
function InlineEdit({
  className,
  disabled,
  title,
  label,
  inputMode,
  initial,
  onCommit,
  children,
}: {
  className: string;
  disabled: boolean;
  title: string;
  label: string;
  inputMode: 'decimal' | 'numeric';
  initial: () => string;
  onCommit: (text: string) => void;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);
  useEffect(() => {
    if (editing) ref.current?.select();
  }, [editing]);
  const finish = () => {
    setEditing(false);
    if (cancelled.current || value.trim() === '') return;
    onCommit(value);
  };
  if (editing)
    return (
      <input
        ref={ref}
        className="input tcell-input num"
        inputMode={inputMode}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key === 'Enter') finish();
          if (e.key === 'Escape') {
            cancelled.current = true;
            setEditing(false);
          }
        }}
        aria-label={label}
      />
    );
  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      title={title}
      onClick={() => {
        cancelled.current = false;
        setValue(initial());
        setEditing(true);
      }}
    >
      {children}
    </button>
  );
}
