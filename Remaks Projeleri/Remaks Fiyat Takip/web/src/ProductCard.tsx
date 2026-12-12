import { Boxes, Bot, ExternalLink, GripVertical, History, ImageOff, Link2, Lock, MoreVertical, Send, Trophy, Unlink, Undo2 } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { baseSku, skuKey } from '../../server/domain.ts';
import type { CatalogRow, ListingView } from './api.ts';
import { highlightRanges } from './search.ts';
import { BRAND_LABEL_OF, FlagBadge, Highlight, formatTl, marketplaceLabel, parseTl, pct, tlInput } from './ui.tsx';

export interface DragPayload {
  store: string;
  key: string;
  stockCode: string;
  fromSku: string;
  /** Kart başlığından sürüklenince: ürünün bütün ilanları (mağaza + stok kodu, tekrarsız). */
  all?: Array<{ store: string; stockCode: string }>;
}

export const DRAG_TYPE = 'application/x-remaks-ilan';
export const pendingId = (l: { store: string; key: string }) => `${l.store}\u0000${l.key}`;

/** Çipte yazılan, henüz gönderilmemiş değişiklik: yeni fiyat (kuruş) ve/veya yeni stok adedi. */
export interface Pending {
  sale?: number;
  qty?: number;
}

export interface CardActions {
  onToggle: (sku: string) => void;
  onOpen: (sku: string) => void;
  onPending: (listing: ListingView, newSale: number | null) => void;
  onPendingQty: (listing: ListingView, newQty: number | null) => void;
  /** Ürünün bütün ilanlarına stok (ayarla, ekle, azalt, kapat). */
  onStock: (row: CatalogRow) => void;
  onRule: (listing: ListingView, row: CatalogRow) => void;
  onLink: (listing: ListingView, row: CatalogRow) => void;
  /** Ürünün bütün ilanlarını aranan başka bir ürüne bağlar (sürüklemenin klavye/uzak hedef karşılığı). */
  onLinkAll: (row: CatalogRow) => void;
  /** Ana koda otomatik bağlı ekli kod (_1) ise ayrı ürün yapılır; elle bağlıysa eşleme silinir. */
  onUnlink: (listing: ListingView, row: CatalogRow) => void;
  /** Trendyol ilanındaki ürünü başka pazaryerlerinde açar; yetkisi olmayana tanımsız. */
  onSendProduct?: (listing: ListingView, row: CatalogRow) => void;
  onDropListing: (payload: DragPayload, targetSku: string) => void;
  dragging: DragPayload | null;
  setDragging: (p: DragPayload | null) => void;
}

/**
 * Prapazar tarzı ürün kartı: üstte ürün, altta her mağaza ilanı bir çip.
 * Çipteki fiyata tıklayıp yeni fiyat yazılır (bekleyen değişikliklere eklenir); çip başka bir ürün kartına
 * sürüklenip bırakılınca o ilan o ürüne bağlanır.
 */
const NO_TERMS: string[] = [];

export const ProductCard = memo(function ProductCard({ row, selected, pending, actions, terms = NO_TERMS }: { row: CatalogRow; selected: boolean; pending: Map<string, Pending>; actions: CardActions; terms?: string[] }) {
  const [over, setOver] = useState(false);
  const headRef = useRef<HTMLElement>(null);
  // Ürün gönderiminin kaynağı Trendyol ilanıdır; satıştaki ve Remaks mağazasındaki önce gelir.
  const sendSource = useMemo(
    () =>
      row.listings
        .filter((l) => l.store === 'trendyol' || l.store === 'trendyol_modaks')
        .sort((a, b) => Number(b.onSale) - Number(a.onSale) || (a.store === 'trendyol' ? -1 : 1))[0] ?? null,
    [row.listings],
  );
  const canDrop = actions.dragging !== null && actions.dragging.fromSku !== row.sku;
  const onDragOver = (e: DragEvent) => {
    if (!canDrop) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'link';
    if (!over) setOver(true);
  };
  const onDrop = (e: DragEvent) => {
    setOver(false);
    if (!canDrop) return;
    e.preventDefault();
    actions.onDropListing(actions.dragging!, row.sku);
  };
  const spread = row.flags.includes('fiyat-farki');
  const [showAll, setShowAll] = useState(false);
  const perStore = useMemo(() => {
    const m = new Map<string, ListingView[]>();
    for (const l of row.listings) m.set(l.store, [...(m.get(l.store) ?? []), l]);
    return m;
  }, [row.listings]);
  const hidden = row.listings.length - perStore.size;
  // Kapalı görünümde mağaza başına bir kutu: bekleyen fiyatı olan > aramaya uyan > kurallı > ana kodlu satıştaki > satıştaki.
  const shown = useMemo(() => {
    if (showAll || hidden === 0) return row.listings;
    const rank = (l: ListingView) =>
      (pending.has(pendingId(l)) ? 16 : 0) +
      (terms.length && highlightRanges(l.title, terms).length ? 8 : 0) +
      (l.rule?.enabled ? 4 : 0) +
      (skuKey(l.stockCode) === row.sku && l.onSale ? 2 : 0) +
      (l.onSale ? 1 : 0);
    return [...perStore.values()].map((list) => list.reduce((best, l) => (rank(l) > rank(best) ? l : best)));
  }, [showAll, hidden, row.listings, row.sku, perStore, pending, terms]);
  const hiddenStores = [...perStore.entries()].filter(([, list]) => list.length > 1).map(([store, list]) => `${marketplaceLabel(store as ListingView['store'])}${BRAND_LABEL_OF(store as ListingView['store']) !== 'Remaks' ? ` ${BRAND_LABEL_OF(store as ListingView['store'])}` : ''} ${list.length}`);
  return (
    <article
      className={`pcard${selected ? ' is-selected' : ''}${over ? ' is-drop' : ''}${canDrop ? ' can-drop' : ''}`}
      onDragOver={onDragOver}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      aria-label={row.title || row.sku}
    >
      <header className="pcard-head" ref={headRef}>
        <span
          className="pcard-grip"
          draggable
          onDragStart={(e) => {
            const all = uniqueCodes(row);
            const payload: DragPayload = { store: '', key: '', stockCode: '', fromSku: row.sku, all };
            e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload));
            e.dataTransfer.effectAllowed = 'link';
            if (headRef.current) e.dataTransfer.setDragImage(headRef.current, 24, 24);
            actions.setDragging(payload);
          }}
          onDragEnd={() => actions.setDragging(null)}
          title={`Ürünü ${row.listings.length} ilanıyla birlikte sürükleyip başka ürünün kartına bırakın`}
        >
          <GripVertical size={18} aria-hidden="true" />
          <span className="visually-hidden">Ürünü bütün ilanlarıyla sürükle</span>
        </span>
        <input type="checkbox" className="pcard-check" aria-label={`${row.sku} seç`} checked={selected} onChange={() => actions.onToggle(row.sku)} />
        <button type="button" className="thumb pcard-thumb" style={row.imageUrl ? { backgroundImage: `url("${row.imageUrl}")` } : undefined} onClick={() => actions.onOpen(row.sku)} aria-label="Ürün ayrıntısını aç">
          {!row.imageUrl && <ImageOff size={18} aria-hidden="true" />}
        </button>
        <div className="pcard-title">
          <button type="button" className="link-btn product-title" onClick={() => actions.onOpen(row.sku)}>
            {row.title ? <Highlight text={row.title} terms={terms} /> : <span className="muted">Ad yok</span>}
          </button>
          <div className="row small" style={{ gap: 6 }}>
            <span className="product-sku">
              <Highlight text={row.sku} terms={terms} />
            </span>
            {row.flags
              .filter((f) => f !== 'stok-yok')
              .slice(0, 4)
              .map((f) => (
                <FlagBadge key={f} flag={f} />
              ))}
          </div>
        </div>
        <dl className="pcard-stats">
          <div>
            <dt>Fiyat aralığı</dt>
            <dd className="num">
              {row.minSale === null ? '—' : row.minSale === row.maxSale ? formatTl(row.minSale) : `${formatTl(row.minSale)} – ${formatTl(row.maxSale)}`}
              {row.spread !== null && row.spread > 0 && <span className={spread ? ' diff-up' : ' muted'}> ({pct(row.spread, 0)})</span>}
            </dd>
          </div>
          <div>
            <dt>Stok</dt>
            <dd className="num">
              <QtyRange min={row.minQty} max={row.maxQty} />
            </dd>
          </div>
          <div>
            <dt>Maliyet · Taban</dt>
            <dd className="num">
              {formatTl(row.cost)} · {formatTl(row.minPrice)}
            </dd>
          </div>
        </dl>
        <button type="button" className="icon-btn pcard-linkall" onClick={() => actions.onLinkAll(row)} title="Bütün ilanları başka ürüne bağla" aria-label="Bütün ilanları başka ürüne bağla">
          <Link2 size={17} />
        </button>
        {actions.onSendProduct && sendSource && (
          <button type="button" className="btn btn-sm pcard-send" onClick={() => actions.onSendProduct!(sendSource, row)} title="Trendyol'daki ürünü başka pazaryerlerinde aç">
            <Send size={15} aria-hidden="true" /> Gönder
          </button>
        )}
        <button type="button" className="btn btn-sm pcard-stock" onClick={() => actions.onStock(row)} title="Bütün mağazalarda stok ayarla, ekle, azalt ya da satışa kapat">
          <Boxes size={16} aria-hidden="true" /> Stok
        </button>
      </header>
      <div className="chips">
        {shown.map((l) => (
          <ListingChip
            key={pendingId(l)}
            row={row}
            listing={l}
            pendingPrice={pending.get(pendingId(l))?.sale ?? null}
            pendingQty={pending.get(pendingId(l))?.qty ?? null}
            actions={actions}
            siblings={(perStore.get(l.store)?.length ?? 1) - 1}
            showVariant={(perStore.get(l.store)?.length ?? 1) > 1}
            terms={terms}
          />
        ))}
        {hidden > 0 && (
          <button type="button" className="chips-more" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
            {showAll ? (
              <>Mağaza başına bir ilan göster</>
            ) : (
              <>
                <strong>+{hidden} ilan daha</strong>
                <span>{hiddenStores.join(' · ')}</span>
              </>
            )}
          </button>
        )}
        {canDrop && (
          <div className="drop-hint">
            {actions.dragging?.all ? `Buraya bırakın: ${actions.dragging.all.length} ilan bu ürüne bağlanır` : 'Buraya bırakın: ilan bu ürüne bağlanır'}
          </div>
        )}
      </div>
    </article>
  );
});

/** Ürünün ilanları, mağaza + stok kodu tekrarsız (eşleme bu ikilisiyle tutulur). */
export function uniqueCodes(row: CatalogRow): Array<{ store: string; stockCode: string }> {
  const seen = new Map<string, { store: string; stockCode: string }>();
  for (const l of row.listings) seen.set(pendingId({ store: l.store, key: l.stockCode }), { store: l.store, stockCode: l.stockCode });
  return [...seen.values()];
}

/** "50 adet" ya da farklıysa "0 – 285 adet"; hiç satılamayan uç (0) kırmızı. */
export function QtyRange({ min, max }: { min: number | null; max: number | null }) {
  if (min === null || max === null) return <>—</>;
  const n = (v: number) => <span className={v === 0 ? 'qty-zero' : undefined}>{v.toLocaleString('tr-TR')}</span>;
  return min === max ? (
    <>{n(min)} adet</>
  ) : (
    <>
      {n(min)} – {n(max)} adet
    </>
  );
}

/**
 * Buybox satırı. Fiyatımız buybox'tan düşükken sıra kaybı fiyat dışı sebeptendir (kargo süresi, mağaza puanı);
 * "eksi pahalı" gibi yanıltıcı bir ifade yerine bunu açıkça yazar.
 */
export function BuyboxLine({ state, rank, buyboxPrice, ourPrice }: { state: 'won' | 'solo' | 'lost'; rank: number; buyboxPrice: number | null; ourPrice: number | null }) {
  if (state === 'won')
    return (
      <div className="chip-line chip-bb won">
        <Trophy size={14} aria-hidden="true" /> <span>Buybox sizde</span>
      </div>
    );
  if (state === 'solo')
    return (
      <div className="chip-line chip-bb solo">
        <Trophy size={14} aria-hidden="true" /> <span>Tek satıcı</span>
      </div>
    );
  const diff = ourPrice !== null && buyboxPrice !== null ? ourPrice - buyboxPrice : null;
  return (
    <div className={`chip-line chip-bb ${diff !== null && diff <= 0 ? 'warn' : 'lost'}`}>
      <strong className="chip-rank">{rank}. sıra</strong>
      <span className="num">Buybox {formatTl(buyboxPrice)}</span>
      {diff !== null && diff > 0 && <span className="chip-line-sub num">{formatTl(diff)} pahalısınız</span>}
      {diff !== null && diff <= 0 && <span className="chip-line-sub">{diff === 0 ? 'Fiyat eşit' : `${formatTl(-diff)} ucuzsunuz`}; kargo/puan farkı</span>}
    </div>
  );
}

function ListingChip({
  row,
  listing: l,
  pendingPrice,
  pendingQty,
  actions,
  siblings,
  showVariant,
  terms,
}: {
  row: CatalogRow;
  listing: ListingView;
  pendingPrice: number | null;
  pendingQty: number | null;
  actions: CardActions;
  siblings: number;
  showVariant: boolean;
  terms: string[];
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [editingQty, setEditingQty] = useState(false);
  const [qtyValue, setQtyValue] = useState('');
  const qtyRef = useRef<HTMLInputElement>(null);
  const qtyEditable = !l.stockBlock;
  const [menu, setMenu] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const editable = l.canWrite && !l.writeBlock;
  const linked = skuKey(l.stockCode) !== row.sku;
  const autoLinked = linked && baseSku(l.stockCode) === row.sku;
  const bb = l.buybox;
  const bbState = bb?.rank == null ? null : bb.rank === 1 ? (bb.hasMultiple === false ? 'solo' : 'won') : 'lost';

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);
  useEffect(() => {
    if (editingQty) qtyRef.current?.select();
  }, [editingQty]);
  const commitQty = () => {
    setEditingQty(false);
    const v = qtyValue.trim();
    if (v === '') return;
    const n = /^\d{1,5}$/.test(v) ? Math.min(Number(v), l.maxStock) : null;
    actions.onPendingQty(l, n === null || n === l.quantity ? null : n);
  };
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [menu]);

  const commit = () => {
    const k = parseTl(value);
    setEditing(false);
    if (value.trim() === '') return;
    if (k === null || k === l.salePrice) {
      actions.onPending(l, null);
      return;
    }
    actions.onPending(l, k);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') commit();
    if (e.key === 'Escape') setEditing(false);
  };

  return (
    <div
      className={`chip${l.onSale ? '' : ' is-off'}${pendingPrice !== null || pendingQty !== null ? ' is-pending' : ''}`}
      draggable
      onDragStart={(e) => {
        const payload: DragPayload = { store: l.store, key: l.key, stockCode: l.stockCode, fromSku: row.sku };
        e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload));
        e.dataTransfer.effectAllowed = 'link';
        actions.setDragging(payload);
      }}
      onDragEnd={() => actions.setDragging(null)}
      title={`${marketplaceLabel(l.store)} ${BRAND_LABEL_OF(l.store)} · ${l.stockCode}${autoLinked ? ' (ek kodu ana koda otomatik bağlı)' : linked ? ' (bağlanmış)' : ''}`}
    >
      <div className="chip-top">
        <GripVertical size={14} className="chip-grip" aria-hidden="true" />
        <img src={`/logos/${l.store}.png`} alt="" width={20} height={20} />
        <span className="chip-name">{marketplaceLabel(l.store)}</span>
        {BRAND_LABEL_OF(l.store) !== 'Remaks' && <span className="badge tone-gold chip-brand">{BRAND_LABEL_OF(l.store)}</span>}
        <span className="spacer" />
        {l.rule?.enabled && (
          <span className="chip-auto" title={`Otomatik rekabet kuralı: ${l.rule.result.reason}`}>
            <Bot size={14} aria-hidden="true" />
            <span className="visually-hidden">Otomatik kural açık</span>
          </span>
        )}
        <div className="chip-menu" ref={menuRef}>
          <button type="button" className="icon-btn chip-menu-btn" aria-label="İlan işlemleri" aria-expanded={menu} onClick={() => setMenu(!menu)}>
            <MoreVertical size={16} />
          </button>
          {menu && (
            <div className="menu" role="menu">
              <button type="button" role="menuitem" onClick={() => (setMenu(false), actions.onOpen(row.sku))}>
                <History size={15} aria-hidden="true" /> Ayrıntı ve fiyat geçmişi
              </button>
              {bb && l.canWrite && (
                <button type="button" role="menuitem" onClick={() => (setMenu(false), actions.onRule(l, row))}>
                  <Bot size={15} aria-hidden="true" /> {l.rule ? 'Rekabet kuralını düzenle' : 'Rekabet kuralı kur'}
                </button>
              )}
              {l.productUrl && (
                <a role="menuitem" href={l.productUrl} target="_blank" rel="noreferrer noopener" onClick={() => setMenu(false)}>
                  <ExternalLink size={15} aria-hidden="true" /> Pazaryerinde aç
                </a>
              )}
              {actions.onSendProduct && l.store.startsWith('trendyol') && (
                <button type="button" role="menuitem" onClick={() => (setMenu(false), actions.onSendProduct!(l, row))}>
                  <Send size={15} aria-hidden="true" /> Ürünü başka pazaryerlerine gönder…
                </button>
              )}
              <button type="button" role="menuitem" onClick={() => (setMenu(false), actions.onLink(l, row))}>
                <Link2 size={15} aria-hidden="true" /> Başka ürüne bağla…
              </button>
              {linked && (
                <button type="button" role="menuitem" onClick={() => (setMenu(false), actions.onUnlink(l, row))}>
                  <Unlink size={15} aria-hidden="true" /> {autoLinked ? `Ayır (${l.stockCode} ayrı ürün olsun)` : 'Ayır (kendi koduna dön)'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {showVariant && (
        <div className="chip-variant" title={`${l.stockCode} · ${l.title}`}>
          <code>{skuKey(l.stockCode) === row.sku ? 'ana kod' : skuKey(l.stockCode).startsWith(row.sku) ? skuKey(l.stockCode).slice(row.sku.length) : l.stockCode}</code>
          <span className="clamp-1">{l.title ? <Highlight text={l.title} terms={terms} /> : 'ad yok'}</span>
          {siblings > 0 && <span className="visually-hidden">Bu mağazada {siblings} ilan daha var</span>}
        </div>
      )}
      <div className="chip-price">
        {editing ? (
          <input
            ref={inputRef}
            className="input input-money chip-input"
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onBlur={commit}
            onKeyDown={onKey}
            aria-label={`${marketplaceLabel(l.store)} ${BRAND_LABEL_OF(l.store)} yeni fiyat`}
          />
        ) : (
          <button
            type="button"
            className="chip-price-btn"
            disabled={!editable}
            onClick={() => {
              setValue(tlInput(pendingPrice ?? l.salePrice));
              setEditing(true);
            }}
            title={editable ? 'Fiyatı değiştirmek için tıklayın' : (l.writeBlock ?? '')}
          >
            {pendingPrice !== null ? (
              <>
                <span className="price-old">{formatTl(l.salePrice)}</span>
                <span className="price-new">{formatTl(pendingPrice)}</span>
              </>
            ) : (
              <span className="price">{formatTl(l.salePrice)}</span>
            )}
            {!editable && <Lock size={13} aria-hidden="true" className="muted" />}
          </button>
        )}
        {pendingPrice !== null && !editing && (
          <button type="button" className="icon-btn chip-undo" aria-label="Değişikliği geri al" onClick={() => actions.onPending(l, null)}>
            <Undo2 size={15} />
          </button>
        )}
      </div>

      <div className="chip-meta">
        <span className={`dot ${l.onSale ? 'on' : 'off'}`} aria-hidden="true" />
        <span>{l.status}</span>
        <span aria-hidden="true">·</span>
        {editingQty ? (
          <input
            ref={qtyRef}
            className="input chip-qty-input num"
            inputMode="numeric"
            value={qtyValue}
            onChange={(e) => setQtyValue(e.target.value.replace(/[^\d]/g, ''))}
            onBlur={commitQty}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitQty();
              if (e.key === 'Escape') setEditingQty(false);
            }}
            aria-label={`${marketplaceLabel(l.store)} ${BRAND_LABEL_OF(l.store)} yeni stok adedi`}
          />
        ) : (
          <button
            type="button"
            className={`chip-qty${pendingQty !== null ? ' is-pending' : ''}`}
            disabled={!qtyEditable}
            onClick={() => {
              setQtyValue(String(pendingQty ?? l.quantity ?? ''));
              setEditingQty(true);
            }}
            title={qtyEditable ? 'Stoğu değiştirmek için tıklayın' : (l.stockBlock ?? '')}
          >
            {pendingQty !== null ? (
              <>
                <span className="price-old">{l.quantity ?? '—'}</span> <strong className={pendingQty === 0 ? 'qty-zero' : ''}>{pendingQty.toLocaleString('tr-TR')}</strong> adet
              </>
            ) : (
              <>{l.quantity === null ? '—' : l.quantity.toLocaleString('tr-TR')} adet</>
            )}
          </button>
        )}
        {pendingQty !== null && !editingQty && (
          <button type="button" className="icon-btn chip-undo chip-undo-sm" aria-label="Stok değişikliğini geri al" onClick={() => actions.onPendingQty(l, null)}>
            <Undo2 size={13} />
          </button>
        )}
        {l.listPrice !== null && <span>· Liste {formatTl(l.listPrice)}</span>}
      </div>
      {bbState && <BuyboxLine state={bbState} rank={bb!.rank!} buyboxPrice={bb!.buyboxPrice} ourPrice={l.salePrice} />}
      {l.rule?.enabled && (
        <div className="chip-line chip-rule" title={l.rule.result.reason}>
          <Bot size={14} aria-hidden="true" />
          {l.rule.result.price !== null && l.salePrice !== null ? (
            <span>
              Hedef <strong className="num">{formatTl(l.rule.result.price)}</strong>{' '}
              <span className="num">
                ({l.rule.result.price < l.salePrice ? '↓' : '↑'} {formatTl(Math.abs(l.rule.result.price - l.salePrice))})
              </span>
            </span>
          ) : (
            <span>Kural: fiyat korunuyor</span>
          )}
          <span className="chip-line-sub num">taban {formatTl(l.rule.minPrice)}</span>
        </div>
      )}
    </div>
  );
}
