import { Crown, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PAGE_LABELS, PANEL_PAGES, type PanelPage } from '../../server/domain.ts';
import { initials } from './greetings.ts';
import { postJson, type PanelUser } from './Auth.tsx';
import { useFeedback } from './feedback.tsx';
import { formatFull } from './view.ts';

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

interface Draft {
  id: number | null;
  displayName: string;
  username: string;
  password: string;
  isAdmin: boolean;
  isBoss: boolean;
  birthDay: string;
  birthMonth: string;
  active: boolean;
  pages: PanelPage[];
}

/** Yeni kullanıcıda hiçbir sayfa işaretli gelmez; yönetici bilerek seçer. */
const EMPTY: Draft = { id: null, displayName: '', username: '', password: '', isAdmin: false, isBoss: false, birthDay: '', birthMonth: '', active: true, pages: [] };

const pagesText = (u: PanelUser) =>
  u.isAdmin || u.pages.length === PANEL_PAGES.length ? 'Hepsi' : u.pages.map((p) => PAGE_LABELS[p]).join(', ');

const toDraft = (u: PanelUser): Draft => ({
  id: u.id,
  displayName: u.displayName,
  username: u.username,
  password: '',
  isAdmin: u.isAdmin,
  isBoss: u.isBoss,
  birthMonth: u.birthday ? String(Number(u.birthday.slice(0, 2))) : '',
  birthDay: u.birthday ? String(Number(u.birthday.slice(3))) : '',
  active: u.active,
  pages: u.pages,
});

const birthdayText = (b: string | null) => (b ? `${Number(b.slice(3))} ${MONTHS[Number(b.slice(0, 2)) - 1]}` : '');

export function UsersPage({ me }: { me: PanelUser }) {
  const [users, setUsers] = useState<PanelUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { confirm } = useFeedback();

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/users');
      if (!response.ok) throw new Error();
      setUsers(((await response.json()) as { users: PanelUser[] }).users);
    } catch {
      setError('Kullanıcı listesi alınamadı.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    if ((draft.birthDay === '') !== (draft.birthMonth === '')) return setFormError('Doğum günü için hem gün hem ay seçin ya da ikisini de boş bırakın.');
    if (!draft.isAdmin && draft.pages.length === 0) return setFormError('Kullanıcının görebileceği en az bir sayfa seçin.');
    setBusy(true);
    setFormError(null);
    const birthday = draft.birthDay ? `${draft.birthMonth.padStart(2, '0')}-${draft.birthDay.padStart(2, '0')}` : null;
    try {
      const result = await postJson<{ users: PanelUser[] }>(draft.id === null ? '/api/users' : '/api/users/update', {
        id: draft.id,
        displayName: draft.displayName,
        username: draft.username,
        password: draft.password,
        isAdmin: draft.isAdmin,
        isBoss: draft.isBoss,
        birthday,
        active: draft.active,
        pages: draft.pages,
      });
      setUsers(result.users);
      setNotice(draft.id === null ? `${draft.displayName} eklendi. Kullanıcı adını ve şifreyi kendisine iletin.` : `${draft.displayName} güncellendi.`);
      setDraft(null);
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (user: PanelUser) => {
    const ok = await confirm({ title: `${user.displayName} silinsin mi?`, body: 'Bu kullanıcı panele bir daha giremez.', confirmLabel: 'Kullanıcıyı sil', tone: 'danger' });
    if (!ok) return;
    try {
      const result = await postJson<{ users: PanelUser[] }>('/api/users/delete', { id: user.id });
      setUsers(result.users);
      setNotice(`${user.displayName} silindi.`);
      setDraft(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Kullanıcılar</h1>
          <p className="page-sub">Panele kimlerin girebileceğini ve hangi sayfaları göreceğini buradan yönetirsiniz. API bağlantılarını ve bu sayfayı yalnızca yöneticiler görür.</p>
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setDraft({ ...EMPTY });
              setFormError(null);
              setNotice(null);
            }}
          >
            <Plus size={18} aria-hidden="true" /> Yeni kullanıcı
          </button>
        </div>
      </header>

      {error && (
        <p className="banner banner-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p className="banner banner-success">{notice}</p>}

      {draft && (
        <form className="card user-form" onSubmit={(e) => void save(e)}>
          <div className="card-head">
            <h2 className="card-title">{draft.id === null ? 'Yeni kullanıcı' : `${draft.displayName || 'Kullanıcı'} düzenleniyor`}</h2>
          </div>
          <div className="user-form-grid">
            <div className="field">
              <label htmlFor="u-name">Ad soyad</label>
              <input id="u-name" value={draft.displayName} onChange={(e) => set('displayName', e.target.value)} required maxLength={40} />
              <small>Selamlarken ilk adı kullanılır.</small>
            </div>
            <div className="field">
              <label htmlFor="u-user">Kullanıcı adı</label>
              <input id="u-user" value={draft.username} onChange={(e) => set('username', e.target.value)} required maxLength={32} autoCapitalize="none" spellCheck={false} autoComplete="off" />
              <small>Girişte yazılır; boşluk olmadan.</small>
            </div>
            <div className="field">
              <label htmlFor="u-pass">{draft.id === null ? 'Şifre' : 'Yeni şifre'}</label>
              <input
                id="u-pass"
                type="password"
                value={draft.password}
                onChange={(e) => set('password', e.target.value)}
                required={draft.id === null}
                minLength={6}
                autoComplete="new-password"
              />
              <small>{draft.id === null ? 'En az 6 karakter.' : 'Boş bırakırsanız şifre değişmez.'}</small>
            </div>
            <div className="field">
              <span className="field-label" id="u-birth">
                Doğum günü <span className="muted">(isteğe bağlı)</span>
              </span>
              <div className="birth-row" role="group" aria-labelledby="u-birth">
                <select aria-label="Gün" value={draft.birthDay} onChange={(e) => set('birthDay', e.target.value)}>
                  <option value="">Gün</option>
                  {Array.from({ length: 31 }, (_, i) => (
                    <option key={i + 1} value={String(i + 1)}>
                      {i + 1}
                    </option>
                  ))}
                </select>
                <select aria-label="Ay" value={draft.birthMonth} onChange={(e) => set('birthMonth', e.target.value)}>
                  <option value="">Ay</option>
                  {MONTHS.map((m, i) => (
                    <option key={m} value={String(i + 1)}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <small>O gün panel kutlama mesajı gösterir.</small>
            </div>
          </div>
          <div className="user-form-checks">
            <label className="check check-box">
              <input type="checkbox" checked={draft.isAdmin} onChange={(e) => set('isAdmin', e.target.checked)} disabled={draft.id === me.id} />
              <span>
                Yönetici
                <small>Kullanıcıları ve API bağlantılarını yönetir.</small>
              </span>
            </label>
            <label className="check check-box">
              <input type="checkbox" checked={draft.isBoss} onChange={(e) => set('isBoss', e.target.checked)} />
              <span>
                Patron
                <small>Özel karşılama ve günün kısa özeti.</small>
              </span>
            </label>
            <label className="check check-box">
              <input type="checkbox" checked={draft.active} onChange={(e) => set('active', e.target.checked)} disabled={draft.id === me.id} />
              <span>
                Hesap açık
                <small>Kapatılan kullanıcı giriş yapamaz.</small>
              </span>
            </label>
          </div>
          <fieldset className="page-picks">
            <legend>Görebileceği sayfalar</legend>
            {draft.isAdmin ? (
              <p className="muted">Yönetici bütün sayfaları görür.</p>
            ) : (
              <>
                <div className="page-pick-row">
                  {PANEL_PAGES.map((p) => (
                    <label key={p} className="page-pick">
                      <input
                        type="checkbox"
                        checked={draft.pages.includes(p)}
                        onChange={(e) =>
                          set('pages', PANEL_PAGES.filter((q) => (q === p ? e.target.checked : draft.pages.includes(q))))
                        }
                      />
                      <span>{PAGE_LABELS[p]}</span>
                    </label>
                  ))}
                </div>
                <small className="muted">İşaretlenmeyen sayfa menüde görünmez, verisi de bu kullanıcıya gönderilmez.</small>
              </>
            )}
          </fieldset>
          {formError && (
            <p className="field-error" role="alert">
              {formError}
            </p>
          )}
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Kaydediliyor' : draft.id === null ? 'Kullanıcıyı ekle' : 'Değişiklikleri kaydet'}
            </button>
            <button type="button" className="btn" onClick={() => setDraft(null)}>
              Vazgeç
            </button>
          </div>
        </form>
      )}

      {users && (
        <div className="table-wrap">
          <table className="plain users-table">
            <thead>
              <tr>
                <th>Kullanıcı</th>
                <th>Kullanıcı adı</th>
                <th>Yetki</th>
                <th>Sayfalar</th>
                <th>Doğum günü</th>
                <th>Son giriş</th>
                <th>
                  <span className="sr-only">İşlemler</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className={u.active ? undefined : 'is-off'}>
                  <td>
                    <span className="user-cell">
                      <span className={`avatar avatar-light ${u.isBoss ? 'is-boss' : ''}`} aria-hidden="true">
                        {initials(u.displayName)}
                      </span>
                      <strong>{u.displayName}</strong>
                      {u.id === me.id && <span className="tag tag-muted">Siz</span>}
                    </span>
                  </td>
                  <td>
                    <code>{u.username}</code>
                  </td>
                  <td>
                    <span className="user-roles">
                      {u.isAdmin && (
                        <span className="tag tag-info">
                          <ShieldCheck size={14} aria-hidden="true" /> Yönetici
                        </span>
                      )}
                      {u.isBoss && (
                        <span className="tag tag-gold">
                          <Crown size={14} aria-hidden="true" /> Patron
                        </span>
                      )}
                      {!u.isAdmin && !u.isBoss && <span className="tag tag-muted">Kullanıcı</span>}
                      {!u.active && <span className="tag tag-danger">Kapalı</span>}
                    </span>
                  </td>
                  <td className="user-pages">{pagesText(u)}</td>
                  <td>{birthdayText(u.birthday) || <span className="muted">Yok</span>}</td>
                  <td>{u.lastLoginAt ? formatFull(u.lastLoginAt) : <span className="muted">Hiç girmedi</span>}</td>
                  <td className="user-actions">
                    <button
                      type="button"
                      className="btn btn-quiet"
                      onClick={() => {
                        setDraft(toDraft(u));
                        setFormError(null);
                        setNotice(null);
                        scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      <Pencil size={16} aria-hidden="true" /> Düzenle
                    </button>
                    {u.id !== me.id && (
                      <button type="button" className="btn btn-quiet btn-danger" onClick={() => void remove(u)}>
                        <Trash2 size={16} aria-hidden="true" /> Sil
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
