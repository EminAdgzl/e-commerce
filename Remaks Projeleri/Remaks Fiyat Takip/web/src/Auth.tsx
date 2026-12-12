import { LogIn } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, type PanelUser } from './api.ts';
import { Spinner } from './ui.tsx';

export function Auth({ setup, onDone }: { setup: boolean; onDone: (user: PanelUser) => void }) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<{ user: PanelUser }>(setup ? '/api/setup' : '/api/login', setup ? { username, displayName, password } : { username, password });
      onDone(r.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-wrap">
      <form className="auth-card" onSubmit={submit} aria-labelledby="auth-title">
        <div className="auth-logo">
          <img src="/brand/emblem.png" alt="" width={26} height={29} />
          <img src="/brand/wordmark.png" alt="Remaks" width={100} height={20} />
          <span className="brand-tag">Fiyat</span>
        </div>
        <h1 id="auth-title" style={{ fontSize: 22 }}>
          {setup ? 'Yönetici hesabını oluşturun' : 'Giriş yapın'}
        </h1>
        {setup && <p className="muted">İlk hesap yöneticidir; diğer kullanıcıları sonra Ayarlar'dan eklersiniz.</p>}
        <label className="field">
          <span>Kullanıcı adı</span>
          <input className="input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
        </label>
        {setup && (
          <label className="field">
            <span>Adınız</span>
            <input className="input" autoComplete="name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required />
          </label>
        )}
        <label className="field">
          <span>Şifre</span>
          <input className="input" type="password" autoComplete={setup ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={setup ? 6 : 1} />
        </label>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-gold" disabled={busy}>
          {busy ? <Spinner /> : <LogIn size={18} aria-hidden="true" />} {setup ? 'Oluştur ve gir' : 'Giriş yap'}
        </button>
      </form>
    </main>
  );
}
