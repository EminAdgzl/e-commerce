import { ChevronDown, Crown, KeyRound, LogOut, MessageCircle, UsersRound, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { PanelUser } from '../../server/users.ts';
import { CHAT_ROTATE_MS, chatLine, greetingFor, initials, shortHello, type GreetingContext } from './greetings.ts';

export type { PanelUser };

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? 'Sunucuya ulaşılamadı.');
  return data;
}
export { postJson };

/** Giriş ya da ilk açılışta yönetici hesabı oluşturma. */
export function LoginScreen({ setupRequired, onSignedIn }: { setupRequired: boolean; onSignedIn: (user: PanelUser) => void }) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (setupRequired && password !== repeat) return setError('Şifreler aynı değil.');
    setBusy(true);
    setError(null);
    try {
      const { user } = await postJson<{ user: PanelUser }>(
        setupRequired ? '/api/auth/setup' : '/api/auth/login',
        setupRequired ? { username, displayName, password } : { username, password },
      );
      onSignedIn(user);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <form className="login-card" onSubmit={(e) => void submit(e)}>
        <div className="login-brand">
          <img src="/brand/emblem.png" alt="" width={34} height={38} />
          <img src="/brand/wordmark.png" alt="Remaks" width={130} height={26} />
        </div>
        <div className="login-body">
          <h1>{setupRequired ? 'Yönetici hesabını oluşturun' : 'Hoş geldiniz'}</h1>
          <p className="page-sub">
            {setupRequired
              ? 'Panelin ilk kullanıcısı yönetici olur. Diğer kullanıcıları sonra sağ üstteki menüden eklersiniz.'
              : 'Sipariş paneline girmek için kullanıcı adınızı ve şifrenizi yazın.'}
          </p>
          {setupRequired && (
            <div className="field">
              <label htmlFor="login-name">Adınız</label>
              <input id="login-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" required maxLength={40} />
              <small>Selamlarken bu adı kullanırız.</small>
            </div>
          )}
          <div className="field">
            <label htmlFor="login-user">Kullanıcı adı</label>
            <input
              id="login-user"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              maxLength={32}
              autoFocus
            />
          </div>
          <div className="field">
            <label htmlFor="login-pass">Şifre</label>
            <input
              id="login-pass"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={setupRequired ? 'new-password' : 'current-password'}
              required
              minLength={setupRequired ? 6 : undefined}
            />
            {setupRequired && <small>En az 6 karakter.</small>}
          </div>
          {setupRequired && (
            <div className="field">
              <label htmlFor="login-repeat">Şifre tekrar</label>
              <input id="login-repeat" type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" required />
            </div>
          )}
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-primary login-submit" disabled={busy}>
            {busy ? 'Bekleyin' : setupRequired ? 'Hesabı oluştur ve gir' : 'Giriş yap'}
          </button>
        </div>
      </form>
    </main>
  );
}

/** Sağ üstte kullanıcı: baş harfler, ad, menü. */
export function UserMenu({ user, now, onOpenUsers, onLogout }: { user: PanelUser; now: number; onOpenUsers: () => void; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    addEventListener('mousedown', onClick);
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('mousedown', onClick);
      removeEventListener('keydown', onKey);
    };
  }, [open]);

  const role = user.isBoss ? 'Patron' : user.isAdmin ? 'Yönetici' : 'Kullanıcı';
  const first = user.displayName.split(/\s+/)[0];

  return (
    <div className="user-menu" ref={box}>
      <button type="button" className="user-chip" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((v) => !v)} title={`${user.displayName} (${role})`}>
        <span className={`avatar ${user.isBoss ? 'is-boss' : ''}`} aria-hidden="true">
          {initials(user.displayName)}
          {user.isBoss && <Crown size={13} className="avatar-crown" />}
        </span>
        <span className="user-chip-text">
          <small>{shortHello(now)},</small>
          <strong>{user.isBoss ? 'Patron' : first}</strong>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="user-pop" role="menu">
          <div className="user-pop-head">
            <strong>{user.displayName}</strong>
            <span>
              {role}, kullanıcı adı: {user.username}
            </span>
          </div>
          {user.isAdmin && (
            <button type="button" role="menuitem" onClick={() => (setOpen(false), onOpenUsers())}>
              <UsersRound size={18} aria-hidden="true" /> Kullanıcılar
            </button>
          )}
          <button type="button" role="menuitem" onClick={() => (setOpen(false), setPasswordOpen(true))}>
            <KeyRound size={18} aria-hidden="true" /> Şifremi değiştir
          </button>
          <button type="button" role="menuitem" onClick={onLogout}>
            <LogOut size={18} aria-hidden="true" /> Çıkış yap
          </button>
        </div>
      )}
      {passwordOpen && <PasswordDialog onClose={() => setPasswordOpen(false)} />}
    </div>
  );
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (next !== repeat) return setError('Yeni şifreler aynı değil.');
    setBusy(true);
    setError(null);
    try {
      await postJson('/api/auth/password', { current, next });
      setDone(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} className="dialog" onClose={onClose} aria-labelledby="pw-title">
      <form onSubmit={(e) => void submit(e)}>
        <header className="dialog-head">
          <h2 id="pw-title">Şifremi değiştir</h2>
          <button type="button" className="btn btn-quiet" onClick={() => ref.current?.close()} aria-label="Kapat">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        {done ? (
          <p className="banner banner-success">Şifreniz değişti. Diğer bilgisayarlardaki oturumlarınız kapatıldı.</p>
        ) : (
          <>
            <div className="field">
              <label htmlFor="pw-current">Mevcut şifre</label>
              <input id="pw-current" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
            </div>
            <div className="field">
              <label htmlFor="pw-next">Yeni şifre</label>
              <input id="pw-next" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={6} required />
              <small>En az 6 karakter.</small>
            </div>
            <div className="field">
              <label htmlFor="pw-repeat">Yeni şifre tekrar</label>
              <input id="pw-repeat" type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" required />
            </div>
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
          </>
        )}
        <footer className="dialog-foot">
          {done ? (
            <button type="button" className="btn btn-primary" onClick={() => ref.current?.close()}>
              Tamam
            </button>
          ) : (
            <>
              <button type="button" className="btn" onClick={() => ref.current?.close()}>
                Vazgeç
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Kaydediliyor' : 'Şifreyi değiştir'}
              </button>
            </>
          )}
        </footer>
      </form>
    </dialog>
  );
}

const DISMISS_PREFIX = 'remaks-selam';

function dismissed(userId: number, key: string): boolean {
  try {
    return localStorage.getItem(`${DISMISS_PREFIX}:${userId}`) === key;
  } catch {
    return false;
  }
}

/** Sayfanın üstünde selam kartı. Kapatılınca aynı gün aynı saat diliminde tekrar çıkmaz. */
export function GreetingCard({ user, ...counts }: { user: PanelUser } & Omit<GreetingContext, 'name' | 'isBoss' | 'birthday' | 'now'>) {
  const [now, setNow] = useState(() => Date.now());
  const [hiddenKey, setHiddenKey] = useState<string | null>(null);
  /** Sohbet satırı kendi kendine ilerler; fare kartın üstündeyken okumak için durur. */
  const [chatOffset, setChatOffset] = useState(0);
  const [paused, setPaused] = useState(false);

  // Saat dilimi değişince (ör. 12'de öğle selamı) kart kendiliğinden yenilenir.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (paused) return;
    const timer = setInterval(() => setChatOffset((n) => n + 1), CHAT_ROTATE_MS);
    return () => clearInterval(timer);
  }, [paused]);

  const greeting = greetingFor({ name: user.displayName, isBoss: user.isBoss, birthday: user.birthday, now, ...counts });
  if (hiddenKey === greeting.key || dismissed(user.id, greeting.key)) return null;
  const chat = chatLine(greeting, now, chatOffset);

  const close = () => {
    try {
      localStorage.setItem(`${DISMISS_PREFIX}:${user.id}`, greeting.key);
    } catch {
      // Tarayıcı saklamaya izin vermiyorsa yalnızca bu açılışta gizlenir.
    }
    setHiddenKey(greeting.key);
  };

  return (
    <section className={`greeting ${user.isBoss ? 'is-boss' : ''}`} aria-live="polite">
      <span className="greeting-emoji" aria-hidden="true">
        {greeting.emoji}
      </span>
      <div className="greeting-text">
        <strong>{greeting.title}</strong>
        {greeting.text && <span>{greeting.text}</span>}
        {chat && (
          // Kendiliğinden değişen satır ekran okuyucuya her seferinde okunmaz.
          <p className="greeting-chat" aria-live="off" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
            <MessageCircle size={15} aria-hidden="true" />
            <span key={chat} className="greeting-chat-line">
              {chat}
            </span>
          </p>
        )}
      </div>
      <button type="button" className="btn btn-quiet greeting-close" onClick={close} aria-label="Selamı kapat" title="Kapat">
        <X size={18} aria-hidden="true" />
      </button>
    </section>
  );
}
