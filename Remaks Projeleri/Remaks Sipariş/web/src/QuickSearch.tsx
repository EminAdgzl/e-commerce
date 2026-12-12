import { Search, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { BoardGroup } from '../../server/board.ts';
import { Logo } from './App.tsx';
import { MATCH_LABEL, MIN_QUERY, searchOrders, type OrderHit } from './quickSearch.ts';
import { MARKETPLACE_NAME, STATUS_LABEL, type SearchField } from './view.ts';

/** Klavyede yazı yazılmıyorsa "/" tuşu arama kutusuna götürür. */
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/**
 * Her sayfadan sipariş bulma: sipariş no, kargo kodu, stok kodu, ürün ya da müşteri adı yazılır, eşleşen siparişler
 * hemen altta listelenir. Seçilen sipariş Siparişler sayfasında aranmış ve açılmış olarak gelir.
 */
export function QuickSearch({
  groups,
  onOpen,
  onSearchSent,
}: {
  groups: BoardGroup[] | null;
  onOpen: (query: string, field: SearchField) => void;
  /** Kargoya verilmiş siparişler açık listede yok; aranan metin Gönderilenler sayfasında aranır. */
  onSearchSent: (query: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();

  const { hits, total } = useMemo(() => searchOrders(groups ?? [], query), [groups, query]);
  const ready = query.trim().length >= MIN_QUERY;
  const showList = open && ready;

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
      event.preventDefault();
      scrollTo({ top: 0 });
      input.current?.focus();
    };
    const onClick = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    addEventListener('keydown', onKey);
    addEventListener('mousedown', onClick);
    return () => {
      removeEventListener('keydown', onKey);
      removeEventListener('mousedown', onClick);
    };
  }, []);

  const finish = (text: string, field: SearchField) => {
    onOpen(text, field);
    setQuery('');
    setOpen(false);
    setActive(-1);
    input.current?.blur();
  };

  const pick = (hit: OrderHit) => finish(hit.orderNumber, 'siparis');

  const searchSent = () => {
    onSearchSent(query.trim());
    setQuery('');
    setOpen(false);
    setActive(-1);
    input.current?.blur();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (query) setQuery('');
      else input.current?.blur();
      setOpen(false);
      return;
    }
    if (!ready) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (hits.length === 0 ? -1 : (i + step + hits.length) % hits.length));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      // Seçili satır yoksa tek sonuç doğrudan açılır; birden çoksa hepsi Siparişler'de listelenir.
      if (active >= 0 && hits[active]) pick(hits[active]);
      else if (total === 1 && hits[0]) pick(hits[0]);
      else if (total === 0 && groups) searchSent();
      else finish(query.trim(), 'hepsi');
    }
  };

  return (
    <div className="qs" ref={box}>
      <Search size={18} aria-hidden="true" className="qs-icon" />
      <input
        ref={input}
        type="search"
        className="qs-input"
        value={query}
        placeholder="Sipariş ara: sipariş no, kargo kodu, stok kodu…"
        aria-label="Sipariş ara"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {query ? (
        <button type="button" className="qs-clear" aria-label="Aramayı temizle" onClick={() => { setQuery(''); input.current?.focus(); }}>
          <X size={16} aria-hidden="true" />
        </button>
      ) : (
        <kbd className="qs-key" title='Her sayfada "/" tuşuyla aramaya geçilir'>/</kbd>
      )}

      {showList && (
        <div className="qs-panel">
          {hits.length === 0 ? (
            <div className="qs-empty">
              <p>{groups ? `"${query.trim()}" ile açık sipariş bulunamadı.` : 'Siparişler yükleniyor…'}</p>
              {groups && (
                <button type="button" className="qs-all" onMouseDown={(e) => e.preventDefault()} onClick={searchSent}>
                  Kargoya verilmiş siparişlerde ara (son 30 gün)
                  <span>Enter</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <ul id={listId} role="listbox" aria-label="Bulunan siparişler" className="qs-list">
                {hits.map((hit, i) => {
                  const first = hit.lines[0]!;
                  const qty = hit.lines.reduce((sum, l) => sum + l.quantity, 0);
                  return (
                    <li
                      key={hit.key}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={i === active}
                      className="qs-item"
                      onMouseEnter={() => setActive(i)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pick(hit)}
                    >
                      <Logo code={hit.marketplace} name={MARKETPLACE_NAME[hit.marketplace]} size={30} />
                      <span className="qs-main">
                        <span className="qs-order">
                          <b>{hit.orderNumber}</b>
                          <span className="qs-status">{STATUS_LABEL[first.panelStatus]}</span>
                        </span>
                        <span className="qs-product">
                          {first.displayName ?? first.productName}
                          {hit.lines.length > 1 && <em> +{hit.lines.length - 1} kalem</em>}
                        </span>
                      </span>
                      <span className="qs-side">
                        <span className="qs-qty">{qty} adet</span>
                        <span className="qs-match">
                          {hit.matchedBy === 'kargoKodu' || hit.matchedBy === 'stok'
                            ? `${MATCH_LABEL[hit.matchedBy]}: ${hit.matchedText}`
                            : first.cargoCode
                              ? `Kargo kodu: ${first.cargoCode}`
                              : MATCH_LABEL[hit.matchedBy]}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
              <button type="button" className="qs-all" onMouseDown={(e) => e.preventDefault()} onClick={() => finish(query.trim(), 'hepsi')}>
                {total > hits.length ? `${total} siparişin hepsini Siparişler'de göster` : "Siparişler sayfasında göster"}
                <span>Enter</span>
              </button>
              <button type="button" className="qs-all qs-sent" onMouseDown={(e) => e.preventDefault()} onClick={searchSent}>
                Kargoya verilmişlerde ara
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
