import { AlertTriangle, ArrowRight, Bot, CheckCircle2, ChevronRight, Coins, ImageOff, Layers, Lock, PackageX, Scale, Send, TrendingDown, TrendingUp, User, WifiOff, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { Store } from '../../server/domain.ts';
import { api, type Session, type StoreStatus } from './api.ts';
import type { AutoStatus } from './RuleModal.tsx';
import { ago, BRAND_LABEL_OF, formatTl, marketplaceLabel, marketplaceOf, Notice, pct, StoreLogo } from './ui.tsx';

interface Dashboard {
  products: number;
  listings: number;
  onSale: number;
  buybox: { checked: number; won: number };
  alerts: { fiyatFarki: number; tabanAlti: number; buyboxKayip: number; zarar: number; tekPazaryeri: number; kilitli: number; maliyetsiz: number };
  opportunities: { kayip: number; artis: number };
  topLosses: Array<{ sku: string; title: string; store: Store; imageUrl: string; ourPrice: number | null; buyboxPrice: number | null; rank: number | null; gap: number | null; gapPct: number | null; ruled: boolean }>;
  sent24h: { total: number; ok: number; failed: number; auto: number };
  priceMoves7d: number;
  perStore: Array<{ store: Store; listings: number; onSale: number; buyboxChecked: number; buyboxWon: number }>;
  recentJobs: Array<{ id: number; created_at: number; created_by: string; status: string; note: string; items: number; ok: number | null; failed: number | null; stores: string | null }>;
  auto: AutoStatus;
}

export const JOB_STATUS: Record<string, { label: string; tone: string }> = {
  gonderiliyor: { label: 'Gönderiliyor', tone: 'tone-info' },
  bekliyor: { label: 'Sonuç bekleniyor', tone: 'tone-info' },
  tamamlandi: { label: 'Tamamlandı', tone: 'tone-good' },
  kismi: { label: 'Kısmen başarılı', tone: 'tone-warn' },
  basarisiz: { label: 'Başarısız', tone: 'tone-bad' },
};

export const AUTO_USER = 'Otomatik rekabet';

/** İş bitti ama kalemlerden biri reddedildi, yansımadı ya da belirsiz kaldıysa yeşil "Tamamlandı" yerine "Sorunlu" gösterilir. */
export function jobBadge(status: string, problems: number): { label: string; tone: string } {
  if (problems > 0 && (status === 'tamamlandi' || status === 'kismi')) return { label: status === 'kismi' ? 'Kısmen başarılı' : 'Sorunlu', tone: 'tone-warn' };
  return JOB_STATUS[status] ?? { label: status, tone: 'tone-neutral' };
}

interface Todo {
  icon: LucideIcon;
  tone: 'bad' | 'warn' | 'info' | 'good';
  title: string;
  text: string;
  count: number;
  unit: string;
  href: string;
}

export function DashboardPage({ session, status }: { session: Session; status: StoreStatus[] }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Dashboard>('/api/dashboard').then(setData).catch((e: Error) => setError(e.message));
  }, [status]);

  const configured = status.filter((s) => s.configured);
  const failing = configured.filter((s) => s.lastListing?.status === 'error' || s.lastBuybox?.status === 'error');
  const firstRun = configured.length > 0 && configured.every((s) => !s.lastListing || s.lastListing.status === 'running');
  const lastSync = Math.max(0, ...configured.map((s) => s.lastListing?.finishedAt ?? 0));
  const rate = data && data.buybox.checked ? data.buybox.won / data.buybox.checked : null;

  const todos: Todo[] = data
    ? [
        { icon: WifiOff, tone: 'bad' as const, title: 'Çekimi hata veren mağaza', text: failing.map((s) => marketplaceLabel(s.store) + (BRAND_LABEL_OF(s.store) !== 'Remaks' ? ` ${BRAND_LABEL_OF(s.store)}` : '')).join(', '), count: failing.length, unit: 'mağaza', href: '#/ayarlar' },
        { icon: TrendingDown, tone: 'bad' as const, title: 'Buybox kaybedilen ilan', text: 'Rakip daha önde; kural kurun ya da hedef fiyatı gönderin', count: data.opportunities.kayip, unit: 'ilan', href: '#/rekabet?tab=kayip' },
        { icon: AlertTriangle, tone: 'bad' as const, title: 'Taban fiyatın altında', text: 'Bir ilanın fiyatı belirlediğiniz tabanın altında', count: data.alerts.tabanAlti, unit: 'ürün', href: '#/fiyatlar?f=taban-alti' },
        { icon: Coins, tone: 'bad' as const, title: 'Komisyon sonrası zarar', text: 'Komisyon düşülünce maliyetin altında kalıyor', count: data.alerts.zarar, unit: 'ürün', href: '#/fiyatlar?f=zarar' },
        { icon: Send, tone: 'bad' as const, title: 'Son 24 saatte başarısız gönderim', text: 'Pazaryeri reddetti ya da fiyat görünmedi', count: data.sent24h.failed, unit: 'ilan', href: '#/gecmis?f=sorunlu' },
        { icon: TrendingUp, tone: 'good' as const, title: 'Fiyat artırma fırsatı', text: "Buybox sizde, en yakın rakip belirgin pahalı", count: data.opportunities.artis, unit: 'ilan', href: '#/rekabet?tab=artis-firsati' },
        { icon: Scale, tone: 'warn' as const, title: 'Pazaryerleri arası fiyat farkı', text: '%10’dan büyük fark var', count: data.alerts.fiyatFarki, unit: 'ürün', href: '#/fiyatlar?f=fiyat-farki' },
        { icon: Lock, tone: 'warn' as const, title: 'Kilitli ilanı olan ürün', text: 'Pazaryeri fiyat değişikliğine izin vermiyor', count: data.alerts.kilitli, unit: 'ürün', href: '#/fiyatlar?f=kilitli' },
        { icon: Layers, tone: 'info' as const, title: 'Tek pazaryerinde (eşleşmemiş)', text: 'Başka koddaki ilanla birleştirilebilir', count: data.alerts.tekPazaryeri, unit: 'ürün', href: '#/fiyatlar?f=tek-pazaryeri' },
        { icon: PackageX, tone: 'info' as const, title: 'Maliyeti girilmemiş', text: 'Zarar uyarısı için maliyet gerekir', count: data.alerts.maliyetsiz, unit: 'ürün', href: '#/fiyatlar' },
      ].filter((t) => t.count > 0)
    : [];

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Özet</h1>
          <p className="page-sub">{configured.length ? `${configured.length} mağaza bağlı · son çekim ${ago(lastSync)}` : 'Bağlı mağaza yok'}</p>
        </div>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      {configured.length === 0 && (
        <Notice tone="info">
          Henüz bağlı mağaza yok. {session.user?.isAdmin ? <a href="#/ayarlar">Ayarlar &gt; API bağlantıları</a> : 'Yöneticiniz API bilgilerini girmeli'}; sipariş panelindeki bilgiler tek düğmeyle alınabilir.
        </Notice>
      )}
      {firstRun && <Notice tone="info">İlk çekim sürüyor; ürünler birkaç dakika içinde görünecek.</Notice>}

      {!data ? (
        <div className="stack">
          <div className="skeleton" style={{ height: 96 }} />
          <div className="skeleton" style={{ height: 320 }} />
        </div>
      ) : (
        <div className="stack">
          <section className="card stat-strip" aria-label="Genel durum">
            <Stat label="Ürün" value={data.products.toLocaleString('tr-TR')} foot={`${data.listings.toLocaleString('tr-TR')} ilan`} href="#/fiyatlar" />
            <Stat label="Satıştaki ilan" value={data.onSale.toLocaleString('tr-TR')} foot={data.listings ? `%${Math.round((data.onSale / data.listings) * 100)} satışta` : ''} href="#/fiyatlar" />
            <Stat
              label="Buybox oranı"
              value={rate === null ? '—' : `%${Math.round(rate * 100)}`}
              foot={data.buybox.checked ? `${data.buybox.won.toLocaleString('tr-TR')} / ${data.buybox.checked.toLocaleString('tr-TR')} ilan` : 'Henüz bilgi yok'}
              meter={rate}
              href="#/rekabet"
            />
            <Stat
              label="Otomatik rekabet"
              value={data.auto.enabled ? 'Açık' : 'Kapalı'}
              tone={data.auto.enabled ? 'good' : undefined}
              foot={`${data.auto.active} ilanda kural`}
              icon={<Bot size={16} aria-hidden="true" />}
              href="#/rekabet?tab=kural"
            />
            <Stat
              label="Son 24 saat gönderim"
              value={data.sent24h.total.toLocaleString('tr-TR')}
              foot={data.sent24h.total ? `${data.sent24h.ok} başarılı · ${data.sent24h.failed} sorunlu${data.sent24h.auto ? ` · ${data.sent24h.auto} otomatik` : ''}` : `7 günde ${data.priceMoves7d.toLocaleString('tr-TR')} fiyat değişti`}
              tone={data.sent24h.failed ? 'bad' : undefined}
              href="#/gecmis"
            />
          </section>

          <div className="dash-grid">
            <section className="card" aria-labelledby="todo-title">
              <header className="card-head">
                <h2 id="todo-title" className="card-title">
                  Yapılacaklar
                </h2>
                <span className="muted small">{todos.length ? 'Önce kırmızılar' : ''}</span>
              </header>
              {todos.length === 0 ? (
                <div className="empty" style={{ padding: '32px 16px' }}>
                  <CheckCircle2 size={36} aria-hidden="true" style={{ color: 'var(--color-success)' }} />
                  <strong>Her şey yolunda</strong>
                  <span>Dikkat isteyen ilan yok.</span>
                </div>
              ) : (
                <ul className="todo-list">
                  {todos.map((t) => (
                    <li key={t.title}>
                      <a className="todo" href={t.href}>
                        <span className={`todo-icon tone-${t.tone}`} aria-hidden="true">
                          <t.icon size={18} />
                        </span>
                        <span className="todo-text">
                          <strong>{t.title}</strong>
                          <span>{t.text}</span>
                        </span>
                        <span className="todo-count num">
                          {t.count.toLocaleString('tr-TR')} <span>{t.unit}</span>
                        </span>
                        <ChevronRight size={18} aria-hidden="true" className="todo-chevron" />
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card" aria-labelledby="loss-title">
              <header className="card-head">
                <h2 id="loss-title" className="card-title">
                  Rakipten en pahalı olduğunuz ilanlar
                </h2>
                <a href="#/rekabet?tab=kayip" className="head-link">
                  Rekabet <ArrowRight size={16} aria-hidden="true" />
                </a>
              </header>
              {data.topLosses.length === 0 ? (
                <p className="card-pad muted">Buybox fiyatından pahalı kaldığınız ilan yok.</p>
              ) : (
                <ul className="loss-list">
                  {data.topLosses.map((r) => (
                    <li key={`${r.store}${r.sku}`}>
                      <a className="loss" href={`#/fiyatlar?sku=${encodeURIComponent(r.sku)}`}>
                        <span className="thumb thumb-sm" style={r.imageUrl ? { backgroundImage: `url("${r.imageUrl}")` } : undefined}>
                          {!r.imageUrl && <ImageOff size={14} aria-hidden="true" />}
                        </span>
                        <span className="loss-text">
                          <span className="loss-title">{r.title || r.sku}</span>
                          <span className="loss-meta">
                            <StoreLogo store={r.store} short={false} />
                            <span className="num">
                              {r.rank}. sıra · {formatTl(r.ourPrice)} → buybox {formatTl(r.buyboxPrice)}
                            </span>
                            {r.ruled && (
                              <span className="badge tone-info">
                                <Bot size={12} aria-hidden="true" /> Kural
                              </span>
                            )}
                          </span>
                        </span>
                        <span className="loss-gap num">
                          <strong>+{formatTl(r.gap)}</strong>
                          <span>{pct(r.gapPct, 0)}</span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section aria-labelledby="stores-title">
            <h2 id="stores-title" className="section-title">
              Mağazalar
            </h2>
            <div className="store-tiles">
              {data.perStore.map((s) => {
                const st = status.find((x) => x.store === s.store);
                const err = st?.lastListing?.status === 'error' ? st.lastListing.error : st?.lastBuybox?.status === 'error' ? st.lastBuybox.error : null;
                const r = s.buyboxChecked ? s.buyboxWon / s.buyboxChecked : null;
                return (
                  <a key={s.store} className={`store-tile card${err ? ' is-error' : ''}`} href={`#/fiyatlar?mp=${marketplaceOf(s.store)}`}>
                    <div className="store-tile-head">
                      <StoreLogo store={s.store} />
                      <span className="spacer" />
                      <span className={`sync-dot${err ? ' bad' : st?.running ? ' busy' : ''}`} title={err ?? (st?.running ? 'Çekiliyor' : `Son çekim ${ago(st?.lastListing?.finishedAt)}`)} />
                    </div>
                    <div className="store-tile-nums">
                      <span>
                        <strong className="num">{s.onSale.toLocaleString('tr-TR')}</strong> satışta
                      </span>
                      <span className="muted num">/ {s.listings.toLocaleString('tr-TR')} ilan</span>
                    </div>
                    {r !== null ? (
                      <div className="store-tile-bb">
                        <span className="meter">
                          <span style={{ width: `${Math.round(r * 100)}%`, background: r < 0.5 ? 'var(--color-danger)' : undefined }} />
                        </span>
                        <span className="small num">Buybox %{Math.round(r * 100)}</span>
                      </div>
                    ) : (
                      <div className="hint">Buybox bilgisi yok</div>
                    )}
                    <div className={err ? 'error-text small' : 'hint'}>{err ? `Hata: ${err}` : `Son çekim ${ago(st?.lastListing?.finishedAt)}`}</div>
                  </a>
                );
              })}
            </div>
          </section>

          <section className="card" aria-labelledby="jobs-title">
            <header className="card-head">
              <h2 id="jobs-title" className="card-title">
                Son fiyat gönderimleri
              </h2>
              <a href="#/gecmis" className="head-link">
                Hepsi <ArrowRight size={16} aria-hidden="true" />
              </a>
            </header>
            {data.recentJobs.length === 0 ? (
              <p className="card-pad muted">Henüz panelden fiyat gönderilmedi.</p>
            ) : (
              <ul className="job-mini-list">
                {data.recentJobs.map((j) => (
                  <li key={j.id}>
                    <a className="job-mini" href={`#/gecmis?is=${j.id}`}>
                      <span className={`who-icon${j.created_by === AUTO_USER ? ' is-auto' : ''}`} aria-hidden="true">
                        {j.created_by === AUTO_USER ? <Bot size={16} /> : <User size={16} />}
                      </span>
                      <span className="job-mini-text">
                        <strong>
                          #{j.id} · {j.created_by}
                        </strong>
                        <span className="muted small">
                          {j.items} ilan · {ago(j.created_at)}
                        </span>
                      </span>
                      <StoreIcons stores={j.stores} />
                      <span className={`badge ${jobBadge(j.status, j.failed ?? 0).tone}`}>{jobBadge(j.status, j.failed ?? 0).label}</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}

export function StoreIcons({ stores }: { stores: string | null }) {
  const list = (stores ?? '').split(',').filter(Boolean) as Store[];
  return (
    <span className="store-icons" aria-label={list.map((s) => marketplaceLabel(s)).join(', ')}>
      {list.slice(0, 5).map((s) => (
        <img key={s} src={`/logos/${s}.png`} alt="" width={20} height={20} title={`${marketplaceLabel(s)} ${BRAND_LABEL_OF(s)}`} />
      ))}
      {list.length > 5 && <span className="small muted">+{list.length - 5}</span>}
    </span>
  );
}

function Stat({ label, value, foot, href, tone, meter, icon }: { label: string; value: string; foot?: string; href: string; tone?: 'good' | 'bad'; meter?: number | null; icon?: ReactNode }) {
  return (
    <a className={`stat${tone ? ` is-${tone}` : ''}`} href={href}>
      <span className="stat-label">
        {icon}
        {label}
      </span>
      <span className="stat-value">{value}</span>
      {meter != null && (
        <span className="meter" aria-hidden="true">
          <span style={{ width: `${Math.round(meter * 100)}%`, background: meter < 0.5 ? 'var(--color-danger)' : undefined }} />
        </span>
      )}
      {foot && <span className="stat-foot">{foot}</span>}
    </a>
  );
}
