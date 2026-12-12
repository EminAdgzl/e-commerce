import { ChevronDown, CircleCheck, CircleX, Info } from 'lucide-react';
import { useFeedback } from './feedback.tsx';
import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import type { MarketplaceHealth } from '../../server/board.ts';
import type { Environment, MarketplaceView } from '../../server/credentials.ts';
import { baseMarketplace, MARKETPLACES, storeOf, storesOf, type BaseMarketplace, type Marketplace } from '../../server/domain.ts';
import { Logo, type BoardResponse } from './App.tsx';
import { BASE_NAME, formatAgo, formatFull, MARKETPLACE_NAME, storeLabel } from './view.ts';

const BASES: BaseMarketplace[] = MARKETPLACES.filter((m) => storeOf(m) === 'remaks').map(baseMarketplace);
/** Sütunlar hizalı kalsın diye her satır en çok mağazası olan pazaryeri kadar yer ayırır. */
const STORE_COLUMNS = Math.max(...BASES.map((base) => storesOf(base).length));

interface CredentialsResponse {
  credentials: MarketplaceView[];
  demo: boolean;
  backup: { dir: string; lastAt: number | null };
}

type Feedback = { ok: boolean; text: string } | null;

async function post(path: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: response.ok, data };
}

export function ConnectionsPage({ board, onChanged }: { board: BoardResponse | null; onChanged: () => Promise<void> }) {
  const [data, setData] = useState<CredentialsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openCode, setOpenCode] = useState<Marketplace | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/credentials');
      if (!response.ok) throw new Error();
      setData((await response.json()) as CredentialsResponse);
      setError(null);
    } catch {
      setError('Bağlantı bilgileri okunamadı. Sunucu penceresinin açık olduğunu kontrol edin.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const changed = async () => {
    await load();
    await onChanged();
  };

  return (
    <>
      <header className="page-head">
        <div className="page-title">
          <div>
            <h1>API bağlantıları</h1>
            <p className="page-sub">
              {data ? `${data.credentials.length} mağazadan ${data.credentials.filter((v) => v.configured).length} tanesinin bilgisi girildi. Düzenlemek için mağazaya tıklayın.` : 'Bilgiler okunuyor.'}
            </p>
          </div>
        </div>
      </header>

      {error && <p className="banner banner-error" role="alert">{error}</p>}

      {data?.demo && (
        <p className="banner banner-info">
          <Info size={18} aria-hidden="true" />
          <span>Örnek moddasınız. Bilgilerinizi girip test edebilirsiniz, ama gerçek siparişleri görmek için paneli <code>npm start</code> ile açmanız gerekir.</span>
        </p>
      )}

      {data && (
        <ul className="conn-list">
          {BASES.map((base) => {
            const stores = storesOf(base).map((code) => data.credentials.find((v) => v.code === code)!);
            const openView = stores.find((v) => v.code === openCode);
            return (
              <li key={base} className={`conn-row ${stores.some((v) => v.configured) ? '' : 'is-off'}`}>
                <div className="conn-summary" style={{ '--stores': STORE_COLUMNS } as CSSProperties}>
                  <div className="conn-name">
                    <Logo code={base} name="" size={28} />
                    <h2>{BASE_NAME[base]}</h2>
                  </div>
                  {stores.map((view) => {
                    const state = storeState(view, board?.health.find((h) => h.marketplace === view.code), board?.generatedAt ?? 0, data.demo);
                    const open = view.code === openCode;
                    return (
                      <button
                        key={view.code}
                        type="button"
                        className="conn-store"
                        aria-expanded={open}
                        onClick={() => setOpenCode(open ? null : view.code)}
                      >
                        <span className={`conn-dot tone-${state.tone}`} aria-hidden="true" />
                        <span className="conn-store-text">
                          <span className="conn-store-name">{storeLabel(view.code)}</span>
                          <span className={`conn-state tone-${state.tone}`}>{state.text}</span>
                        </span>
                        <ChevronDown size={18} aria-hidden="true" className="conn-chevron" />
                      </button>
                    );
                  })}
                </div>
                {openView && (
                  <ConnectionForm
                    key={openView.code}
                    view={openView}
                    demo={data.demo}
                    health={board?.health.find((h) => h.marketplace === openView.code)}
                    onChanged={changed}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="conn-note">
        Siparişler yalnızca okunur, statü değiştirilmez. Pazaryerine giden tek şey Soru-Cevap ekranından gönderdiğiniz cevaplardır.
        Bilgiler bu bilgisayarda şifrelenmeden <code>data/credentials.json</code> dosyasında durur, bu dosyayı kimseyle paylaşmayın.
        Kayıtlı şifreler ekrana geri getirilmez.
      </p>
      {data && !data.demo && (
        <p className={`conn-note ${data.backup.lastAt === null ? 'tone-bad' : ''}`}>
          {data.backup.dir === ''
            ? 'Otomatik yedek kapalı.'
            : data.backup.lastAt === null
              ? `Henüz yedek alınmadı. Panel açıldıktan bir dakika sonra ilk yedek ${data.backup.dir} klasörüne alınır.`
              : `Son yedek: ${formatFull(data.backup.lastAt)}. Siparişler, stoklar, hazır cevaplar ve API bilgileri her gün ${data.backup.dir} klasörüne yedeklenir, son 14 gün saklanır.`}
        </p>
      )}
    </>
  );
}

function storeState(
  view: MarketplaceView,
  health: MarketplaceHealth | undefined,
  now: number,
  demo: boolean,
): { text: string; tone: 'good' | 'bad' | 'idle' } {
  const env = view.environment === 'test' ? ' (test)' : '';
  if (!view.configured) return { text: 'Bilgi girilmedi', tone: 'idle' };
  if (demo) return { text: `Kayıtlı${env}`, tone: 'idle' };
  if (health?.state === 'error') return { text: `Bağlantı hatası${env}`, tone: 'bad' };
  if (health?.lastSuccessAt) return { text: `Bağlı${env}, ${formatAgo(health.lastSuccessAt, now)}`, tone: 'good' };
  return { text: `Kayıtlı${env}, ilk çekim bekleniyor`, tone: 'idle' };
}

function ConnectionForm({
  view,
  demo,
  health,
  onChanged,
}: {
  view: MarketplaceView;
  demo: boolean;
  health: MarketplaceHealth | undefined;
  onChanged: () => Promise<void>;
}) {
  const name = MARKETPLACE_NAME[view.code];
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(view.fields.map((f) => [f.key, f.value])),
  );
  const [environment, setEnvironment] = useState<Environment>(view.environment);
  const [busy, setBusy] = useState<'save' | 'test' | 'clear' | null>(null);
  const { confirm } = useFeedback();
  const [feedback, setFeedback] = useState<Feedback>(null);

  const payload = () => ({ marketplace: view.code, environment, values });

  const run = async (kind: 'save' | 'test' | 'clear', action: () => Promise<void>) => {
    setBusy(kind);
    setFeedback(null);
    try {
      await action();
    } catch {
      setFeedback({ ok: false, text: 'İstek tamamlanamadı. Sunucu penceresinin açık olduğunu kontrol edin.' });
    } finally {
      setBusy(null);
    }
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run('save', async () => {
      const { ok, data } = await post('/api/credentials', payload());
      if (!ok) {
        setFeedback({ ok: false, text: String(data.error ?? 'Kaydedilemedi.') });
        return;
      }
      // Yazılan şifre kayda geçti; formda tutulmasın.
      setValues((current) =>
        Object.fromEntries(view.fields.map((f) => [f.key, f.secret ? '' : (current[f.key] ?? '')])),
      );
      setFeedback({
        ok: true,
        text: demo
          ? 'Kaydedildi. Gerçek siparişleri görmek için paneli npm start ile açın.'
          : 'Kaydedildi. Siparişler çekiliyor, sonuç birazdan Siparişler ekranında görünür.',
      });
      await onChanged();
    });
  };

  const test = () =>
    void run('test', async () => {
      const { ok, data } = await post('/api/credentials/test', payload());
      if (!ok) {
        setFeedback({ ok: false, text: String(data.error ?? 'Test yapılamadı.') });
        return;
      }
      setFeedback({ ok: data.ok === true, text: String(data.message ?? '') });
    });

  const clear = async () => {
    const ok = await confirm({
      title: `${name} API bilgileri silinsin mi?`,
      body: 'Bu pazaryerinin siparişleri panelden kalkar. Stok kodu eşlemeleriniz korunur.',
      confirmLabel: 'Bilgileri sil',
      tone: 'danger',
    });
    if (!ok) return;
    void run('clear', async () => {
      const { ok, data } = await post('/api/credentials/clear', { marketplace: view.code });
      if (!ok) {
        setFeedback({ ok: false, text: String(data.error ?? 'Silinemedi.') });
        return;
      }
      setValues(Object.fromEntries(view.fields.map((f) => [f.key, ''])));
      setEnvironment('live');
      setFeedback({ ok: true, text: 'API bilgileri silindi.' });
      await onChanged();
    });
  };

  return (
    <section className="conn-form" aria-label={`${name} API bilgileri`}>
      <p className="where"><strong>Nereden alınır:</strong> {view.whereToFind}</p>

      {health?.lastError && view.configured && !demo && (
        <p className="field-error" role="alert">Son çekim hatası: {health.lastError}</p>
      )}

      <form onSubmit={save}>
        {view.supportsTestEnvironment && (
          <fieldset className="env">
            <legend>Ortam</legend>
            <label>
              <input type="radio" name={`env-${view.code}`} checked={environment === 'live'} onChange={() => setEnvironment('live')} />
              Canlı
            </label>
            <label>
              <input type="radio" name={`env-${view.code}`} checked={environment === 'test'} onChange={() => setEnvironment('test')} />
              Test
            </label>
          </fieldset>
        )}

        <div className="fields">
          {view.fields.map((field) => {
            const id = `${view.code}-${field.key}`;
            return (
              <div key={field.key} className="field">
                <label htmlFor={id}>{field.label}</label>
                <input
                  id={id}
                  type={field.secret ? 'password' : 'text'}
                  autoComplete={field.secret ? 'new-password' : 'off'}
                  spellCheck={false}
                  value={values[field.key] ?? ''}
                  placeholder={field.secret && field.saved ? 'Kayıtlı. Değiştirmek için yazın.' : ''}
                  onChange={(e) => setValues((current) => ({ ...current, [field.key]: e.target.value }))}
                  maxLength={500}
                />
                {field.help && <small>{field.help}</small>}
              </div>
            );
          })}
        </div>

        <div className="connection-actions">
          <button type="button" className="btn" disabled={busy !== null} onClick={test}>
            {busy === 'test' ? 'Test ediliyor' : 'Bağlantıyı test et'}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy !== null}>
            {busy === 'save' ? 'Kaydediliyor' : 'Kaydet'}
          </button>
          {view.configured && (
            <button type="button" className="btn btn-danger" disabled={busy !== null} onClick={() => void clear()}>
              {busy === 'clear' ? 'Siliniyor' : 'Bilgileri sil'}
            </button>
          )}
        </div>

        {feedback && (
          <p className={`feedback ${feedback.ok ? 'feedback-ok' : 'feedback-bad'}`} role="status">
            {feedback.ok ? <CircleCheck size={18} aria-hidden="true" /> : <CircleX size={18} aria-hidden="true" />}
            {feedback.text}
          </p>
        )}
      </form>
    </section>
  );
}
