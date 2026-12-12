import { ClipboardList, LayoutDashboard, LogOut, RefreshCw, Settings, Tags, Trophy } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PAGE_LABEL, type PanelPage } from '../../server/domain.ts';
import { api, setUnauthorizedHandler, type Session, type StoreStatus } from './api.ts';
import { Auth } from './Auth.tsx';
import { CompetitionPage } from './CompetitionPage.tsx';
import { DashboardPage } from './DashboardPage.tsx';
import { JobsPage } from './JobsPage.tsx';
import { mountPanelSwitcher } from './panel-gecis.ts';
import { PricesPage } from './PricesPage.tsx';
import { SettingsPage } from './SettingsPage.tsx';
import { ago, Modal, Spinner, StoreLogo, ToastProvider, useToast } from './ui.tsx';

type Route = PanelPage | 'ayarlar';
const ICONS: Record<PanelPage, typeof Tags> = { ozet: LayoutDashboard, fiyatlar: Tags, rekabet: Trophy, gecmis: ClipboardList };

function parseHash(): { route: Route; params: URLSearchParams } {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path = '', query = ''] = raw.split('?');
  const route = (['ozet', 'fiyatlar', 'rekabet', 'gecmis', 'ayarlar'] as const).find((r) => r === path) ?? 'ozet';
  return { route, params: new URLSearchParams(query) };
}

export function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}

function Shell() {
  const toast = useToast();
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const [hash, setHash] = useState(parseHash);
  const [status, setStatus] = useState<StoreStatus[]>([]);
  const [statusOpen, setStatusOpen] = useState(false);

  const loadSession = useCallback(() => {
    api<Session>('/api/session')
      .then((s) => {
        setSession(s);
        setError('');
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    loadSession();
    setUnauthorizedHandler(() => setSession((s) => (s ? { ...s, user: null } : s)));
  }, [loadSession]);
  useEffect(() => {
    const onHash = () => setHash(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const user = session?.user ?? null;
  // Sağ alttaki Remaks panelleri düğmesi; yalnızca giriş yapılmışken.
  const signedIn = user !== null;
  useEffect(() => (signedIn ? mountPanelSwitcher('fiyat') : undefined), [signedIn]);
  const loadStatus = useCallback(() => {
    api<{ stores: StoreStatus[] }>('/api/status').then((r) => setStatus(r.stores)).catch(() => {});
  }, []);
  useEffect(() => {
    if (!user) return;
    loadStatus();
    const t = setInterval(loadStatus, 15_000);
    return () => clearInterval(t);
  }, [user, loadStatus]);

  const pages = useMemo(() => (user ? (['ozet', 'fiyatlar', 'rekabet', 'gecmis'] as PanelPage[]).filter((p) => user.isAdmin || user.pages.includes(p)) : []), [user]);
  const route: Route = hash.route === 'ayarlar' || pages.includes(hash.route as PanelPage) ? hash.route : (pages[0] ?? 'ayarlar');

  useEffect(() => {
    document.title = `${route === 'ayarlar' ? 'Ayarlar' : PAGE_LABEL[route]} · Remaks Fiyat`;
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [route]);

  if (error && !session) {
    return (
      <main className="auth-wrap">
        <div className="auth-card">
          <p className="error-text">{error}</p>
          <button type="button" className="btn" onClick={loadSession}>
            Tekrar dene
          </button>
        </div>
      </main>
    );
  }
  if (!session) {
    return (
      <main className="auth-wrap">
        <Spinner size={32} />
      </main>
    );
  }
  if (!user) return <Auth setup={session.setupNeeded} onDone={() => loadSession()} />;

  const configured = status.filter((s) => s.configured);
  const running = configured.some((s) => s.running);
  const failing = configured.filter((s) => s.lastListing?.status === 'error' || s.lastBuybox?.status === 'error');
  const lastSync = Math.max(0, ...configured.map((s) => s.lastListing?.finishedAt ?? 0));
  const tone = running ? 'tone-busy' : failing.length ? 'tone-bad' : configured.length ? 'tone-good' : '';
  const goJob = (id: number) => (location.hash = `#/gecmis?is=${id}`);

  async function refresh() {
    try {
      await api('/api/refresh', { buybox: true });
      toast('Bütün mağazalar yeniden çekiliyor');
      setTimeout(loadStatus, 1000);
    } catch (e) {
      toast((e as Error).message, true);
    }
  }

  return (
    <>
      <a href="#main" className="skip-link">
        İçeriğe geç
      </a>
      {session.demo && <div className="demo-ribbon">Demo modu: örnek veri, pazaryerlerine hiçbir şey gönderilmez.</div>}
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="#/ozet" aria-label="Remaks Fiyat, özete git">
            <img src="/brand/emblem.png" alt="" width={26} height={29} />
            <img src="/brand/wordmark.png" alt="" width={100} height={20} />
            <span className="brand-tag">Fiyat</span>
          </a>
          <nav className="mainnav" aria-label="Ana menü">
            {pages.map((p) => {
              const Icon = ICONS[p];
              return (
                <a key={p} href={`#/${p}`} className="mainnav-item" aria-current={route === p ? 'page' : undefined}>
                  <Icon size={18} aria-hidden="true" />
                  {PAGE_LABEL[p]}
                </a>
              );
            })}
          </nav>
          <div className="topbar-tools">
            <button type="button" className={`status-pill ${tone}`} onClick={() => setStatusOpen(true)} aria-label="Bağlantı durumu">
              <span className="status-dot" aria-hidden="true" />
              {running ? 'Çekiliyor' : failing.length ? `${failing.length} hata` : configured.length ? `${configured.length} mağaza · ${ago(lastSync)}` : 'Bağlı mağaza yok'}
            </button>
            <button type="button" className="top-btn" onClick={refresh} disabled={running} title="Şimdi yenile">
              <RefreshCw size={18} className={running ? 'spin' : ''} aria-hidden="true" />
              <span>Yenile</span>
            </button>
            <a href="#/ayarlar" className="top-btn" aria-current={route === 'ayarlar' ? 'page' : undefined} title="Ayarlar">
              <Settings size={18} aria-hidden="true" />
              <span>Ayarlar</span>
            </a>
            <button
              type="button"
              className="top-btn"
              title={`${user.displayName} · çıkış yap`}
              onClick={async () => {
                await api('/api/logout', {}).catch(() => {});
                loadSession();
              }}
            >
              <LogOut size={18} aria-hidden="true" />
              <span>{user.displayName}</span>
            </button>
          </div>
        </div>
      </header>
      <main id="main" className="main" tabIndex={-1}>
        {route === 'ozet' && <DashboardPage session={session} status={status} />}
        {route === 'fiyatlar' && <PricesPage session={session} params={hash.params} onJob={goJob} />}
        {route === 'rekabet' && <CompetitionPage session={session} params={hash.params} onJob={goJob} />}
        {route === 'gecmis' && <JobsPage params={hash.params} />}
        {route === 'ayarlar' && <SettingsPage session={session} status={status} onCredentialsChanged={() => { loadSession(); loadStatus(); }} />}
      </main>
      {statusOpen && (
        <Modal title="Bağlantı durumu" onClose={() => setStatusOpen(false)}>
          {configured.length === 0 ? (
            <p>Bağlı mağaza yok. Ayarlar &gt; API bağlantıları'ndan girin.</p>
          ) : (
            <table className="data">
              <thead>
                <tr>
                  <th>Mağaza</th>
                  <th>Ürünler</th>
                  <th>Buybox</th>
                </tr>
              </thead>
              <tbody>
                {configured.map((s) => (
                  <tr key={s.store}>
                    <td>
                      <StoreLogo store={s.store} />
                    </td>
                    <td className="small">
                      {s.running ? (
                        <span className="badge tone-info">Çekiliyor</span>
                      ) : s.lastListing?.status === 'error' ? (
                        <span className="error-text">{s.lastListing.error}</span>
                      ) : (
                        <>
                          {s.lastListing?.count ?? 0} ilan · {ago(s.lastListing?.finishedAt)}
                        </>
                      )}
                    </td>
                    <td className="small">
                      {!s.lastBuybox ? <span className="muted">—</span> : s.lastBuybox.status === 'error' ? <span className="error-text">{s.lastBuybox.error}</span> : `${s.lastBuybox.count ?? 0} ilan · ${ago(s.lastBuybox.finishedAt)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Modal>
      )}
    </>
  );
}
