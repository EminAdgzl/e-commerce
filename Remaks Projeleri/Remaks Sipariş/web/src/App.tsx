import { Bell, ChartColumn, ClipboardList, Factory, KeyRound, MessagesSquare, PackageOpen, RefreshCw, Tags, Truck } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ComponentType } from 'react';
import type { Board } from '../../server/board.ts';
import type { ClaimSummary } from '../../server/claims.ts';
import { MARKETPLACES, type PanelPage } from '../../server/domain.ts';
import type { QuestionSummary } from '../../server/questions.ts';
import { useAlerts } from './alerts.ts';
import { ConnectionAlerts } from './ConnectionAlerts.tsx';
import { downStores } from './connectionAlert.ts';
import { ConnectionsPage } from './ConnectionsPage.tsx';
import { NamesPage } from './NamesPage.tsx';
import { OrdersPage } from './OrdersPage.tsx';
import { QuickSearch } from './QuickSearch.tsx';
import { mountPanelSwitcher } from './panel-gecis.ts';
import { ProductionPage } from './ProductionPage.tsx';
import { QuestionsPage } from './QuestionsPage.tsx';
import { ReportsPage } from './ReportsPage.tsx';
import { ReturnsPage } from './ReturnsPage.tsx';
import { ShippedPage } from './ShippedPage.tsx';
import { GreetingCard, LoginScreen, postJson, UserMenu, type PanelUser } from './Auth.tsx';
import { UsersPage } from './UsersPage.tsx';
import { formatAgo, INITIAL_FILTERS, marketplaceOrderTotals, type Filters, type SearchField } from './view.ts';

export type BoardResponse = Board & { syncing: boolean };
/** Siparişler yetkisiyle açılan sayfalar: ürün isimleri ve gönderilenler. */
type OrderSubPage = 'isimler' | 'gonderilenler';
type Route = PanelPage | OrderSubPage | 'baglantilar' | 'kullanicilar';

const POLL_MS = 30_000;
/** Çekim sürerken ekran daha sık yenilenir; Trendyol çekimi kısaldığı için 5 saniye yeterli. */
const POLL_SYNCING_MS = 5_000;

const ROUTE_HASH: Record<Route, string> = {
  siparisler: '#/',
  gonderilenler: '#/gonderilenler',
  raporlar: '#/raporlar',
  uretim: '#/uretim',
  sorular: '#/sorular',
  iadeler: '#/iadeler',
  isimler: '#/isimler',
  baglantilar: '#/baglantilar',
  kullanicilar: '#/kullanicilar',
};

/** Günlük işin sayfaları; API bağlantıları ayar olduğu için sağda ayrı durur. */
const MAIN_NAV: { route: PanelPage | OrderSubPage; label: string; Icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }> }[] = [
  { route: 'siparisler', label: 'Siparişler', Icon: ClipboardList },
  // Son 30 günde kargoya verilenler; Siparişler yetkisiyle açılır.
  { route: 'gonderilenler', label: 'Gönderilenler', Icon: Truck },
  { route: 'iadeler', label: 'İadeler', Icon: PackageOpen },
  { route: 'sorular', label: 'Soru-Cevap', Icon: MessagesSquare },
  { route: 'raporlar', label: 'Raporlar', Icon: ChartColumn },
  { route: 'uretim', label: 'Üretim planı', Icon: Factory },
  // Ürün isimleri Siparişler yetkisiyle açılır; Excel'in İsim sütunu buradan dolar.
  { route: 'isimler', label: 'Ürün isimleri', Icon: Tags },
];

const routeFromHash = (): Route =>
  (Object.keys(ROUTE_HASH) as Route[]).find((r) => r !== 'siparisler' && ROUTE_HASH[r] === location.hash) ?? 'siparisler';

export function Logo({ code, name, size = 28 }: { code: string; name: string; size?: number }) {
  return <img className="logo" src={`/logos/${code}.png`} alt={name} width={size} height={size} />;
}

/** Sağ üstte tek bakışta bağlantı durumu; tıklayınca API bağlantıları açılır. */
function connectionStatus(board: BoardResponse | null): { text: string; tone: 'good' | 'bad' | 'idle' } {
  if (!board) return { text: 'Yükleniyor', tone: 'idle' };
  const configured = board.health.filter((h) => h.configured);
  // Tek seferlik hata kırmızı yakmaz; panel zaten yeniden dener. Kopukluk her sayfanın üstünde ayrıca yazar.
  const broken = downStores(board.health);
  if (broken.length > 0) return { text: `${broken.length} bağlantı koptu`, tone: 'bad' };
  if (board.syncing) return { text: 'Güncelleniyor', tone: 'idle' };
  const last = Math.max(0, ...configured.map((h) => h.lastSuccessAt ?? 0));
  return last > 0 ? { text: formatAgo(last, board.generatedAt).replace('güncellendi', 'güncel'), tone: 'good' } : { text: 'İlk çekim sürüyor', tone: 'idle' };
}

type AuthState = { status: 'loading' } | { status: 'error' } | { status: 'out'; setupRequired: boolean } | { status: 'in'; user: PanelUser };

/** Önce oturuma bakılır; giriş yapılmamışsa panel yerine giriş ekranı açılır. */
export function App() {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' });

  const check = useCallback(async () => {
    try {
      const response = await fetch('/api/auth/state');
      if (!response.ok) throw new Error();
      const data = (await response.json()) as { setupRequired: boolean; user: PanelUser | null };
      setAuth(data.user ? { status: 'in', user: data.user } : { status: 'out', setupRequired: data.setupRequired });
    } catch {
      setAuth({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const logout = async () => {
    try {
      await postJson('/api/auth/logout', {});
    } catch {
      // Sunucuya ulaşılamasa da giriş ekranına dönülür; çerez sunucu açılınca geçersizleşmez ama ekran kapanır.
    }
    // Sonraki kullanıcı siparişlerden başlasın; sekme başlığında önceki oturumun uyarısı kalmasın.
    history.replaceState(null, '', '#/');
    document.title = 'Remaks Siparişleri';
    setAuth({ status: 'out', setupRequired: false });
  };

  if (auth.status === 'loading') return null;
  if (auth.status === 'error') {
    return (
      <main className="login">
        <p className="banner banner-error" role="alert">
          Panel sunucusuna ulaşılamıyor. Sunucu penceresinin açık olduğunu kontrol edip sayfayı yenileyin.
        </p>
      </main>
    );
  }
  if (auth.status === 'out') {
    return <LoginScreen setupRequired={auth.setupRequired} onSignedIn={(user) => setAuth({ status: 'in', user })} />;
  }
  return <Panel key={auth.user.id} user={auth.user} onLogout={() => void logout()} onSessionLost={() => void check()} />;
}

function Panel({ user, onLogout, onSessionLost }: { user: PanelUser; onLogout: () => void; onSessionLost: () => void }) {
  const [hashRoute, setRoute] = useState<Route>(routeFromHash);
  const sees = (page: PanelPage | OrderSubPage) => user.pages.includes(page === 'isimler' || page === 'gonderilenler' ? 'siparisler' : page);
  const home: PanelPage = user.pages[0] ?? 'siparisler';
  // Kapalı sayfanın adresi açılırsa kullanıcının ilk sayfası gösterilir; üretimdeki kişi doğrudan Üretim planında başlar.
  const route: Route = hashRoute === 'baglantilar' || hashRoute === 'kullanicilar' || sees(hashRoute) ? hashRoute : home;
  const seesOrders = sees('siparisler');
  const seesQuestions = sees('sorular');
  const seesClaims = sees('iadeler');
  const [board, setBoard] = useState<BoardResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(INITIAL_FILTERS);
  const [questions, setQuestions] = useState<QuestionSummary | null>(null);
  const [claims, setClaims] = useState<ClaimSummary | null>(null);
  const [searchRequest, setSearchRequest] = useState(0);
  /** Hızlı aramada açık sipariş bulunamazsa aranan metin Gönderilenler'de aranır. */
  const [sentSearch, setSentSearch] = useState({ query: '', request: 0 });

  const load = useCallback(async () => {
    try {
      // Özetler yalnızca kullanıcının gördüğü sayfalar için istenir.
      const [boardResponse, questionResponse, claimResponse] = await Promise.all([
        fetch('/api/board'),
        seesQuestions ? fetch('/api/questions/summary') : null,
        seesClaims ? fetch('/api/claims/summary') : null,
      ]);
      if (boardResponse.status === 401) return onSessionLost();
      if (!boardResponse.ok) throw new Error(`HTTP ${boardResponse.status}`);
      setBoard((await boardResponse.json()) as BoardResponse);
      if (questionResponse?.ok) setQuestions((await questionResponse.json()) as QuestionSummary);
      if (claimResponse?.ok) setClaims((await claimResponse.json()) as ClaimSummary);
      setLoadError(null);
    } catch {
      setLoadError('Panel sunucusuna ulaşılamıyor. Sunucu penceresinin açık olduğunu kontrol edin.');
    }
  }, [onSessionLost, seesQuestions, seesClaims]);
  const alerts = useAlerts(board, questions, claims);
  // Sağ alttaki Remaks panelleri düğmesi (Fiyat Takip, Maliyet, E-Ticaret).
  useEffect(() => mountPanelSwitcher('siparis'), []);

  const syncing = board?.syncing ?? false;
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), syncing ? POLL_SYNCING_MS : POLL_MS);
    return () => clearInterval(timer);
  }, [load, syncing]);

  useEffect(() => {
    const onChange = () => {
      setRoute(routeFromHash());
      // Sayfa değişince ekran okuyucu ve klavye ana içerikten başlasın.
      document.getElementById('icerik')?.focus({ preventScroll: true });
      scrollTo({ top: 0 });
    };
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, []);

  const go = (next: Route) => {
    location.hash = ROUTE_HASH[next];
  };

  /** Hızlı aramadan gelen sipariş, diğer filtreler temizlenerek Siparişler sayfasında gösterilir; gizli kalmasın. */
  const openSearch = (query: string, searchField: SearchField) => {
    setFilters({ ...INITIAL_FILTERS, query, searchField });
    setSearchRequest((n) => n + 1);
    go('siparisler');
  };

  const openSentSearch = (query: string) => {
    setSentSearch((s) => ({ query, request: s.request + 1 }));
    go('gonderilenler');
  };

  const refresh = async () => {
    try {
      const response = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (!response.ok) throw new Error();
    } catch {
      setLoadError('Yenileme başlatılamadı. Sunucu penceresinin açık olduğunu kontrol edin.');
    }
    await load();
  };

  const openOrders = useMemo(() => {
    const totals = marketplaceOrderTotals(board?.groups ?? []);
    return MARKETPLACES.reduce((sum, m) => sum + totals[m], 0);
  }, [board]);
  const status = connectionStatus(board);

  return (
    <>
      <a className="skip-link" href="#icerik">İçeriğe geç</a>

      {/* Üst satır: marka, hızlı arama ve araçlar; sayfa kayınca yukarıda kalır. Alt satır: sabit kalan sayfa menüsü.
          İki satır ayrı olduğu için menüye sayfa eklense de düğmelerle üst üste binmez. */}
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href={ROUTE_HASH[home]} aria-label="Remaks, ana sayfaya git">
            <img src="/brand/emblem.png" alt="" width={26} height={29} />
            <img src="/brand/wordmark.png" alt="" width={100} height={20} className="brand-word" />
          </a>

          {seesOrders && <QuickSearch groups={board?.groups ?? null} onOpen={openSearch} onSearchSent={openSentSearch} />}

          <div className="topbar-tools">
            {alerts.permission === 'default' && (seesOrders || seesQuestions || seesClaims) && (
              <button
                type="button"
                className="top-btn"
                onClick={() => void alerts.askPermission()}
                title="Yeni geciken sipariş, yeni soru, iade ve kopan bağlantı için Windows bildirimi göster"
                aria-label="Bildirimleri aç"
              >
                <Bell size={17} aria-hidden="true" />
                <span aria-hidden="true">Bildirimleri aç</span>
              </button>
            )}
            {user.isAdmin ? (
              <button
                type="button"
                className={`status-pill tone-${status.tone}`}
                onClick={() => go('baglantilar')}
                title="Pazaryeri bağlantılarını aç"
              >
                <span className="status-dot" aria-hidden="true" />
                {status.text}
              </button>
            ) : (
              <span className={`status-pill tone-${status.tone}`}>
                <span className="status-dot" aria-hidden="true" />
                {status.text}
              </span>
            )}
            {/* Dar ekranda yalnızca simge kalır; ad, title ve aria-label ile okunur. */}
            <button
              type="button"
              className="top-btn"
              onClick={() => void refresh()}
              disabled={syncing}
              title="Siparişleri şimdi yenile"
              aria-label={syncing ? 'Yenileniyor' : 'Şimdi yenile'}
            >
              <RefreshCw size={17} aria-hidden="true" className={syncing ? 'spin' : undefined} />
              <span aria-hidden="true">{syncing ? 'Yenileniyor' : 'Şimdi yenile'}</span>
            </button>
            {user.isAdmin && (
              <a
                href={ROUTE_HASH.baglantilar}
                className="top-btn top-link"
                aria-current={route === 'baglantilar' ? 'page' : undefined}
                title="API bağlantıları"
                aria-label="API bağlantıları"
              >
                <KeyRound size={17} aria-hidden="true" />
                <span aria-hidden="true">API bağlantıları</span>
              </a>
            )}
            <UserMenu user={user} now={board?.generatedAt ?? Date.now()} onOpenUsers={() => go('kullanicilar')} onLogout={onLogout} />
          </div>
        </div>
      </header>

      <div className="navbar">
        <div className="navbar-inner">
          <nav className="mainnav" aria-label="Ana menü">
            {MAIN_NAV.filter(({ route: r }) => sees(r)).map(({ route: r, label, Icon }) => (
              <a key={r} href={ROUTE_HASH[r]} className="mainnav-item" aria-current={route === r ? 'page' : undefined}>
                <Icon size={19} aria-hidden="true" />
                <span>{label}</span>
                {r === 'siparisler' && board && openOrders > 0 && (
                  <span className="mainnav-count" title="Toplanacak sipariş" aria-label={`${openOrders} açık sipariş`}>{openOrders}</span>
                )}
                {r === 'siparisler' && alerts.lateCount > 0 && (
                  <span className="mainnav-count is-alert" title="Gecikmiş sipariş" aria-label={`${alerts.lateCount} gecikmiş sipariş`}>
                    {alerts.lateCount}
                  </span>
                )}
                {r === 'sorular' && questions && questions.waiting > 0 && (
                  <span
                    className={`mainnav-count ${questions.urgent > 0 ? 'is-alert' : ''}`}
                    title={questions.urgent > 0 ? `${questions.urgent} sorunun süresi doluyor` : 'Cevap bekleyen soru'}
                    aria-label={`${questions.waiting} soru cevap bekliyor${questions.urgent > 0 ? `, ${questions.urgent} tanesinin süresi doluyor` : ''}`}
                  >
                    {questions.waiting}
                  </span>
                )}
                {r === 'iadeler' && claims && claims.waiting > 0 && (
                  <span
                    className={`mainnav-count ${claims.urgent > 0 ? 'is-alert' : ''}`}
                    title={claims.urgent > 0 ? `${claims.urgent} iadenin otomatik kabulüne 12 saatten az kaldı` : 'Onay bekleyen iade'}
                    aria-label={`${claims.waiting} iade onay bekliyor${claims.urgent > 0 ? `, ${claims.urgent} tanesinin süresi doluyor` : ''}`}
                  >
                    {claims.waiting}
                  </span>
                )}
              </a>
            ))}
          </nav>
        </div>
      </div>

      <main id="icerik" className="main" tabIndex={-1}>
        {board?.demo && <p className="banner banner-demo">Örnek veri gösteriliyor. Bu ekrandaki siparişler gerçek değil.</p>}
        {loadError && <p className="banner banner-error" role="alert">{loadError}</p>}
        {board && (
          <ConnectionAlerts health={board.health} now={board.generatedAt} isAdmin={user.isAdmin} onOpenConnections={() => go('baglantilar')} />
        )}
        {/* Selam ve günün özeti yalnız ilk sayfada; diğer sayfalarda içerik hemen başlar. */}
        {route === home && <GreetingCard
          user={user}
          openOrders={board && seesOrders ? openOrders : null}
          lateOrders={board && seesOrders ? alerts.lateCount : null}
          waitingClaims={claims?.waiting ?? null}
          waitingQuestions={questions?.waiting ?? null}
        />}

        {route === 'siparisler' && (
          <OrdersPage board={board} filters={filters} setFilters={setFilters} onReload={load} onOpenConnections={() => go('baglantilar')} searchRequest={searchRequest} />
        )}
        {route === 'gonderilenler' && <ShippedPage key={sentSearch.request} initialQuery={sentSearch.query} />}
        {route === 'raporlar' && <ReportsPage />}
        {route === 'uretim' && <ProductionPage />}
        {route === 'isimler' && <NamesPage />}
        {route === 'sorular' && <QuestionsPage />}
        {route === 'iadeler' && <ReturnsPage onChanged={() => void load()} />}
        {(route === 'baglantilar' || route === 'kullanicilar') && !user.isAdmin && (
          <p className="banner banner-info">Bu bölüm yalnızca yöneticiye açık. Gerekirse yöneticinizden yardım isteyin.</p>
        )}
        {route === 'baglantilar' && user.isAdmin && <ConnectionsPage board={board} onChanged={load} />}
        {route === 'kullanicilar' && user.isAdmin && <UsersPage me={user} />}
      </main>
    </>
  );
}
