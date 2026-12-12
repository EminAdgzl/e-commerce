import { LayoutGrid, Search, Truck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cargoProviderOf, MARKETPLACES, type Marketplace } from '../../server/domain.ts';
import { SENT_DAYS, type SentDays, type SentList, type SentPackage, type SentState, type SentStateFilter } from '../../server/shipped.ts';
import { Logo } from './App.tsx';
import { CargoLogo } from './CargoLogo.tsx';
import { CopyButton, OrderNo } from './CopyButton.tsx';
import { MARKETPLACE_NAME } from './view.ts';

const STATE_TABS: { key: SentStateFilter; label: string }[] = [
  { key: 'hepsi', label: 'Hepsi' },
  { key: 'KARGODA', label: 'Kargoda' },
  { key: 'TESLIM', label: 'Teslim edildi' },
  { key: 'SORUN', label: 'Teslim edilemedi, iade' },
  { key: 'BILGI_YOK', label: 'Teslim bilgisi yok' },
];

const STATE_TAG: Record<SentState, { text: string; tone: string }> = {
  KARGODA: { text: 'Kargoda', tone: 'tag-info' },
  TESLIM: { text: 'Teslim edildi', tone: 'tag-success' },
  SORUN: { text: 'Teslim edilemedi', tone: 'tag-danger' },
  BILGI_YOK: { text: 'Gönderildi', tone: 'tag-muted' },
};

const DAYS_LABEL: Record<SentDays, string> = { 1: 'Son 24 saat', 7: 'Son 7 gün', 30: 'Son 30 gün' };

const dateFormat = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'Europe/Istanbul' });
const timeFormat = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
const fullFormat = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Europe/Istanbul' });
const count = (n: number) => n.toLocaleString('tr-TR');

/** "2 gün 4 saatte", "5 saatte": iki an arasındaki süre, kısa. */
function span(from: number, to: number): string {
  const hours = Math.max(0, Math.round((to - from) / 3_600_000));
  if (hours < 1) return '1 saatten kısa sürede';
  if (hours < 24) return `${hours} saatte`;
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest > 0 && days < 3 ? `${days} gün ${rest} saatte` : `${days} günde`;
}

const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' });

/** Bugün ve dün adıyla, diğer günler "29 Kas" gibi. */
function dayLabel(at: number, now: number): string {
  const day = dayKey.format(at);
  if (day === dayKey.format(now)) return 'Bugün';
  if (day === dayKey.format(now - 86_400_000)) return 'Dün';
  return dateFormat.format(at);
}

function When({ at, now, approx }: { at: number | null; now: number; approx?: boolean }) {
  if (at === null) return <span className="none">—</span>;
  return (
    <time dateTime={new Date(at).toISOString()} title={fullFormat.format(at)} className="sent-when">
      <b>{approx && '≈ '}{dayLabel(at, now)}</b>
      <span>{timeFormat.format(at)}</span>
    </time>
  );
}

/**
 * Gönderilenler: son 30 günde kargoya verilen siparişler, gönderi başına bir satır. "Bu sipariş hangi kargoyla, ne zaman
 * gitti, teslim edildi mi" sorusu buradan yanıtlanır. Arama, durum ve pazaryeri sunucuda süzülür; liste 50'şer gelir.
 */
export function ShippedPage({ initialQuery = '' }: { initialQuery?: string }) {
  const [days, setDays] = useState<SentDays>(30);
  const [state, setState] = useState<SentStateFilter>('hepsi');
  const [marketplace, setMarketplace] = useState<Marketplace | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [debounced, setDebounced] = useState(initialQuery);
  const [data, setData] = useState<SentList | null>(null);
  const [packages, setPackages] = useState<SentPackage[]>([]);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  // Süzgeç değişince liste baştan gelir; "Daha fazla göster" yalnızca sayfayı artırır.
  useEffect(() => setPage(0), [days, state, marketplace, debounced]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ gun: String(days), durum: state, sayfa: String(page) });
    if (marketplace) params.set('pazaryeri', marketplace);
    if (debounced) params.set('ara', debounced);
    setLoading(true);
    fetch(`/api/sent?${params}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(response.status === 403 ? 'Bu sayfa size açık değil.' : `HTTP ${response.status}`);
        const next = (await response.json()) as SentList;
        setData(next);
        setPackages((current) => (page === 0 ? next.packages : [...current, ...next.packages]));
        setError(null);
      })
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setError(`Gönderilen siparişler alınamadı: ${e.message}`);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [days, state, marketplace, debounced, page]);

  useEffect(() => {
    if (initialQuery) search.current?.focus();
  }, [initialQuery]);

  const counts = data?.counts;
  const markets = MARKETPLACES.filter((m) => (data?.byMarketplace[m] ?? 0) > 0 || m === marketplace);
  const marketTotal = markets.reduce((sum, m) => sum + (data?.byMarketplace[m] ?? 0), 0);
  const remaining = data ? data.total - packages.length : 0;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Gönderilenler</h1>
          <p className="page-sub">Kargoya verilen siparişler: hangi kargoyla, ne zaman gönderildi, ne zaman teslim edildi</p>
        </div>
        <div className="actions">
          <div className="seg" role="group" aria-label="Dönem">
            {SENT_DAYS.map((d) => (
              <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>
                {DAYS_LABEL[d]}
              </button>
            ))}
          </div>
        </div>
      </header>

      {error && <p className="banner banner-error" role="alert">{error}</p>}

      <div className="tabs sent-tabs" role="group" aria-label="Gönderi durumu">
        {STATE_TABS.map((t) => (
          <button key={t.key} type="button" className="tab" aria-pressed={state === t.key} onClick={() => setState(t.key)}>
            {t.label} {counts && <span className="tab-count">{count(counts[t.key])}</span>}
          </button>
        ))}
      </div>
      {state === 'BILGI_YOK' && (
        <p className="hint">
          Hepsiburada, PttAVM ve Pazarama teslim bilgisini vermiyor. Bu siparişlerde kargoya verilme saati, panelin siparişi açık listeden
          çıkmış gördüğü andır (≈ ile gösterilir).
        </p>
      )}
      {state === 'SORUN' && <p className="hint">Kargonun teslim edemediği ve size geri dönen gönderiler. İade talepleri İadeler sayfasındadır.</p>}

      <div className="qfilters">
        <label className="search sent-search">
          <span className="visually-hidden">Sipariş no, kargo kodu, müşteri, stok kodu ya da ürün ara</span>
          <Search size={18} aria-hidden="true" />
          <input
            ref={search}
            type="search"
            placeholder="Sipariş no, kargo kodu, müşteri, stok kodu, ürün"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="chips" role="group" aria-label="Pazaryeri">
          <button type="button" className="chip qchip" aria-pressed={marketplace === null} onClick={() => setMarketplace(null)}>
            <LayoutGrid size={16} aria-hidden="true" /> Tümü <b>{count(marketTotal)}</b>
          </button>
          {markets.map((m) => (
            <button
              key={m}
              type="button"
              className="chip qchip"
              aria-pressed={marketplace === m}
              onClick={() => setMarketplace(marketplace === m ? null : m)}
            >
              <Logo code={m} name="" size={18} /> {MARKETPLACE_NAME[m]} <b>{count(data?.byMarketplace[m] ?? 0)}</b>
            </button>
          ))}
        </div>
      </div>

      {!data && !error && <p className="loading-note">Gönderilen siparişler yükleniyor…</p>}

      {data && packages.length === 0 && !loading && (
        <div className="empty-note sent-empty">
          <Truck size={28} aria-hidden="true" />
          <p>
            {debounced
              ? `"${debounced}" ile ${DAYS_LABEL[days].toLocaleLowerCase('tr')} içinde gönderilen sipariş bulunamadı.`
              : `${DAYS_LABEL[days]} içinde bu seçimde gönderilen sipariş yok.`}
          </p>
          {days !== 30 && (
            <button type="button" className="btn" onClick={() => setDays(30)}>
              Son 30 günde ara
            </button>
          )}
        </div>
      )}

      {packages.length > 0 && (
        <div className="table-wrap sent-wrap" aria-busy={loading}>
          <table className="sent-table">
            <caption className="visually-hidden">{DAYS_LABEL[days]} içinde gönderilen siparişler, en yeni önce</caption>
            <thead>
              <tr>
                <th scope="col">Sipariş</th>
                <th scope="col">Müşteri</th>
                <th scope="col">Ürün</th>
                <th scope="col">Kargo</th>
                <th scope="col">Kargoya verildi</th>
                <th scope="col">Teslim</th>
              </tr>
            </thead>
            <tbody>
              {packages.map((p) => (
                <SentRow key={p.key} pkg={p} now={data?.generatedAt ?? Date.now()} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && packages.length > 0 && (
        <div className="sent-more">
          <span>
            {count(data.total)} gönderiden {count(packages.length)} tanesi gösteriliyor
          </span>
          {remaining > 0 && (
            <button type="button" className="btn" disabled={loading} onClick={() => setPage((n) => n + 1)}>
              {loading ? 'Yükleniyor…' : `${count(Math.min(remaining, data.pageSize))} tane daha göster`}
            </button>
          )}
        </div>
      )}
    </>
  );
}

const LINE_LIMIT = 3;

function SentRow({ pkg, now }: { pkg: SentPackage; now: number }) {
  const tag = STATE_TAG[pkg.state];
  const lines = pkg.lines.slice(0, LINE_LIMIT);
  return (
    <tr>
      <td data-label="Sipariş">
        <span className="sent-order">
          <Logo code={pkg.marketplace} name={MARKETPLACE_NAME[pkg.marketplace]} size={28} />
          <span>
            <OrderNo value={pkg.orderNumber} />
            <small>
              {MARKETPLACE_NAME[pkg.marketplace]}
              {pkg.orderDate !== null && <> · Sipariş {dayLabel(pkg.orderDate, now)} {timeFormat.format(pkg.orderDate)}</>}
            </small>
          </span>
        </span>
      </td>
      <td data-label="Müşteri">{pkg.customerName || <span className="none">—</span>}</td>
      <td data-label="Ürün">
        <ul className="sent-lines">
          {lines.map((l, i) => (
            <li key={`${l.stockCode}-${i}`}>
              <span className="sent-product">
                {l.displayName ?? l.productName}
                {l.quantity > 1 && <b className="sent-qty"> × {l.quantity}</b>}
              </span>
              <small className="code" title={l.displayName ? l.productName : undefined}>{l.stockCode || 'Stok kodu yok'}</small>
            </li>
          ))}
        </ul>
        {pkg.lines.length > LINE_LIMIT && <small className="sent-extra">+{pkg.lines.length - LINE_LIMIT} ürün daha</small>}
      </td>
      <td data-label="Kargo">
        <span className="sent-cargo">
          {pkg.cargoCompany ? <CargoLogo code={cargoProviderOf(pkg.cargoCompany)} name={pkg.cargoCompany} height={20} /> : <span className="none">—</span>}
          {pkg.cargoCompany && <small>{pkg.cargoCompany}</small>}
          {pkg.cargoCode && (
            <span className="sent-code">
              <span className="code">{pkg.cargoCode}</span>
              <CopyButton text={pkg.cargoCode} label="Kargo kodunu kopyala" />
            </span>
          )}
        </span>
      </td>
      <td data-label="Kargoya verildi">
        <When at={pkg.shippedAt} now={now} approx={pkg.shippedApprox} />
        {pkg.shippedApprox && <small className="sent-note" title="Pazaryeri kargolama saatini vermiyor; panelin siparişi listeden çıkmış gördüğü an">Panelin gördüğü an</small>}
        {!pkg.shippedApprox && pkg.shippedAt !== null && pkg.orderDate !== null && (
          <small className="sent-note">Siparişten {span(pkg.orderDate, pkg.shippedAt)}</small>
        )}
      </td>
      <td data-label="Teslim">
        <span className={`tag ${tag.tone}`}>{tag.text}</span>
        {pkg.deliveredAt !== null && (
          <>
            <When at={pkg.deliveredAt} now={now} />
            {pkg.shippedAt !== null && !pkg.shippedApprox && <small className="sent-note">Kargodan {span(pkg.shippedAt, pkg.deliveredAt)}</small>}
          </>
        )}
        {pkg.state === 'TESLIM' && pkg.deliveredAt === null && <small className="sent-note">Teslim saati bilinmiyor</small>}
        {pkg.state === 'BILGI_YOK' && <small className="sent-note">Pazaryeri teslim bilgisi vermiyor</small>}
      </td>
    </tr>
  );
}
