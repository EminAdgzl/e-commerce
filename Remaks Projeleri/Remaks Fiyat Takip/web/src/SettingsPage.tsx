import { CheckCircle2, Download, Import, KeyRound, PlugZap, Save, Trash2, Upload, UserPlus } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { StoreView } from '../../server/credentials.ts';
import { PAGE_LABEL, PANEL_PAGES, type PanelPage } from '../../server/domain.ts';
import { api, download, fileToBase64, type PanelUser, type Session, type StoreStatus } from './api.ts';
import { ago, Confirm, Modal, Notice, Spinner, StoreLogo, useToast } from './ui.tsx';

type Tab = 'api' | 'farklar' | 'maliyet' | 'kullanicilar' | 'sifre';

export function SettingsPage({ session, status, onCredentialsChanged }: { session: Session; status: StoreStatus[]; onCredentialsChanged: () => void }) {
  const admin = session.user?.isAdmin === true;
  const tabs: Array<[Tab, string]> = [
    ...(admin ? ([['api', 'API bağlantıları'], ['farklar', 'Pazaryeri farkları']] as Array<[Tab, string]>) : []),
    ['maliyet', 'Maliyet ve taban (Excel)'],
    ...(admin ? ([['kullanicilar', 'Kullanıcılar']] as Array<[Tab, string]>) : []),
    ['sifre', 'Şifrem'],
  ];
  const [tab, setTab] = useState<Tab>(tabs[0]![0]);
  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Ayarlar</h1>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" className="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'api' && <Connections session={session} status={status} onChanged={onCredentialsChanged} />}
      {tab === 'farklar' && <Rules session={session} />}
      {tab === 'maliyet' && <CostImport />}
      {tab === 'kullanicilar' && <Users me={session.user!} />}
      {tab === 'sifre' && <Password />}
    </>
  );
}

function Connections({ session, status, onChanged }: { session: Session; status: StoreStatus[]; onChanged: () => void }) {
  const toast = useToast();
  const [stores, setStores] = useState<StoreView[] | null>(null);
  const [path, setPath] = useState('');
  const [edit, setEdit] = useState<StoreView | null>(null);
  const [importing, setImporting] = useState(false);
  const load = () =>
    api<{ stores: StoreView[]; orderPanelPath: string }>('/api/credentials').then((r) => {
      setStores(r.stores);
      setPath(r.orderPanelPath);
    });
  useEffect(() => {
    void load();
  }, []);

  async function importAll() {
    setImporting(true);
    try {
      const r = await api<{ added: string[]; stores: StoreView[] }>('/api/credentials/import', {});
      setStores(r.stores);
      toast(r.added.length ? `${r.added.length} mağaza alındı: ${r.added.join(', ')}. Ürünler çekiliyor.` : 'Alınacak yeni mağaza yok; hepsi zaten bağlı.');
      onChanged();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="stack">
      <div className="card card-pad row">
        <div style={{ flex: 1, minWidth: 260 }}>
          <strong>Sipariş panelinden al</strong>
          <p className="hint">
            Sipariş panelinde kayıtlı API bilgileri bu panele kopyalanır; burada zaten bağlı olan mağazalara dokunulmaz. Dosya: <code>{path}</code>
          </p>
        </div>
        <button type="button" className="btn btn-gold" onClick={importAll} disabled={importing || session.demo}>
          {importing ? <Spinner /> : <Import size={18} aria-hidden="true" />} Sipariş panelinden al
        </button>
      </div>
      <Notice tone="info">API bilgileri bu sunucuda şifrelenmeden data/credentials.json dosyasında durur; gizli alanlar ekrana geri getirilmez.</Notice>
      {!stores ? (
        <div className="skeleton" style={{ height: 240 }} />
      ) : (
        <div className="store-grid">
          {stores.map((s) => {
            const st = status.find((x) => x.store === s.store);
            return (
              <div key={s.store} className="card card-pad stack" style={{ gap: 10 }}>
                <div className="row">
                  <StoreLogo store={s.store} />
                  <span className="spacer" />
                  {s.configured ? <span className="badge tone-good">Bağlı</span> : <span className="badge tone-neutral">Bağlı değil</span>}
                </div>
                {s.configured && (
                  <div className="small muted">
                    Son çekim {ago(st?.lastListing?.finishedAt)} · {st?.lastListing?.count ?? 0} ilan
                    {st?.lastListing?.status === 'error' && <div className="error-text">{st.lastListing.error}</div>}
                    {st?.lastBuybox?.status === 'error' && <div className="error-text">Buybox: {st.lastBuybox.error}</div>}
                  </div>
                )}
                {!session.marketplaces[s.marketplace].write.enabled && <span className="hint">Fiyat yalnızca izlenir.</span>}
                <div>
                  <button type="button" className="btn btn-sm" onClick={() => setEdit(s)}>
                    <KeyRound size={16} aria-hidden="true" /> {s.configured ? 'Bilgileri değiştir' : 'Bilgileri gir'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {edit && (
        <CredentialForm
          view={edit}
          onClose={() => setEdit(null)}
          onSaved={(next) => {
            setStores(next);
            setEdit(null);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function CredentialForm({ view, onClose, onSaved }: { view: StoreView; onClose: () => void; onSaved: (s: StoreView[]) => void }) {
  const toast = useToast();
  const [env, setEnv] = useState(view.environment);
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(view.fields.map((f) => [f.key, f.value])));
  const [busy, setBusy] = useState<'' | 'test' | 'save' | 'delete'>('');
  const [result, setResult] = useState<{ ok: boolean; error?: string } | null>(null);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const body = { store: view.store, environment: env, values };

  return (
    <Modal
      title={<StoreLogo store={view.store} />}
      onClose={onClose}
      footer={
        <>
          {view.configured && (
            <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 size={16} aria-hidden="true" /> Sil
            </button>
          )}
          <span className="spacer" />
          <button
            type="button"
            className="btn"
            disabled={busy !== ''}
            onClick={async () => {
              setBusy('test');
              setError('');
              try {
                setResult(await api<{ ok: boolean; error?: string }>('/api/credentials/test', body));
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy('');
              }
            }}
          >
            {busy === 'test' ? <Spinner /> : <PlugZap size={18} aria-hidden="true" />} Bağlantıyı test et
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy !== ''}
            onClick={async () => {
              setBusy('save');
              setError('');
              try {
                const r = await api<{ stores: StoreView[] }>('/api/credentials', body);
                toast('Kaydedildi; ürünler çekiliyor');
                onSaved(r.stores);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy('');
              }
            }}
          >
            {busy === 'save' ? <Spinner /> : <Save size={18} aria-hidden="true" />} Kaydet
          </button>
        </>
      }
    >
      {(view.marketplace === 'trendyol' || view.marketplace === 'hepsiburada') && (
        <div className="seg" role="group" aria-label="Ortam">
          {(['live', 'test'] as const).map((e) => (
            <button key={e} type="button" className="seg-btn" aria-pressed={env === e} onClick={() => setEnv(e)}>
              {e === 'live' ? 'Canlı' : 'Test'}
            </button>
          ))}
        </div>
      )}
      {view.fields.map((f) => (
        <label key={f.key} className="field">
          <span>{f.label}</span>
          <input
            className="input"
            type={f.secret ? 'password' : 'text'}
            autoComplete="off"
            value={values[f.key] ?? ''}
            placeholder={f.secret && f.hasValue ? 'Kayıtlı (değiştirmek için yazın)' : ''}
            onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
          />
          {f.help && <span className="hint" style={{ fontWeight: 400 }}>{f.help}</span>}
        </label>
      ))}
      {result && (result.ok ? <Notice tone="good">Bağlantı başarılı.</Notice> : <Notice tone="bad">{result.error}</Notice>)}
      {error && <Notice tone="bad">{error}</Notice>}
      {confirmDelete && (
        <Confirm
          title="API bilgileri silinsin mi?"
          message="Bu mağazanın ürünleri artık çekilmez ve fiyat gönderilemez. Kayıtlı fiyat geçmişi kalır."
          confirmLabel="Sil"
          danger
          onClose={() => setConfirmDelete(false)}
          onConfirm={async () => {
            setConfirmDelete(false);
            try {
              const r = await api<{ stores: StoreView[] }>('/api/credentials/delete', { store: view.store });
              onSaved(r.stores);
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        />
      )}
    </Modal>
  );
}

function Rules({ session }: { session: Session }) {
  const toast = useToast();
  const [rules, setRules] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    api<{ rules: Record<string, number> }>('/api/catalog').then((r) => {
      setRules(Object.fromEntries(Object.entries(r.rules).map(([k, v]) => [k, String(v)])));
      setLoaded(true);
    });
  }, []);
  const stores = session.stores.filter((s) => s.configured);
  return (
    <form
      className="card card-pad stack"
      onSubmit={async (e: FormEvent) => {
        e.preventDefault();
        try {
          const payload = Object.fromEntries(stores.map((s) => [s.store, Number((rules[s.store] ?? '0').replace(',', '.')) || 0]));
          await api('/api/rules', { rules: payload });
          toast('Pazaryeri farkları kaydedildi');
        } catch (err) {
          toast((err as Error).message, true);
        }
      }}
    >
      <p className="muted">
        Toplu fiyatta "Sabit fiyat" ve "En düşüğe eşitle" seçilince her mağazaya bu yüzde eklenir. Örneğin komisyonu yüksek pazaryerine %5 yazarsanız 1.000 TL'lik fiyat orada 1.050 TL olur.
      </p>
      {!loaded ? (
        <Spinner />
      ) : (
        <div className="form-grid">
          {stores.map((s) => (
            <label key={s.store} className="field">
              <span>
                <StoreLogo store={s.store} />
              </span>
              <div className="price-edit-row">
                <input className="input input-money" inputMode="decimal" value={rules[s.store] ?? ''} placeholder="0" onChange={(e) => setRules({ ...rules, [s.store]: e.target.value })} />
                <span className="tl">%</span>
              </div>
            </label>
          ))}
        </div>
      )}
      <div>
        <button type="submit" className="btn btn-primary">
          <Save size={18} aria-hidden="true" /> Kaydet
        </button>
      </div>
    </form>
  );
}

function CostImport() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  return (
    <div className="card card-pad stack">
      <p>
        Maliyet, taban ve tavan fiyatları Excel ile toplu girilir. Şablonu indirin, <strong>Maliyet</strong>, <strong>Taban fiyat</strong>, <strong>Tavan fiyat</strong> sütunlarını doldurup geri yükleyin. Boş
        bırakılan hücre değişmez; tek bir hatalı satır varsa hiçbir şey kaydedilmez.
      </p>
      <div className="row">
        <button type="button" className="btn" onClick={() => download('/api/products/template.xlsx', 'maliyet.xlsx').catch((e: Error) => toast(e.message, true))}>
          <Download size={18} aria-hidden="true" /> Şablonu indir
        </button>
        <label className="btn btn-primary" style={{ cursor: busy ? 'progress' : 'pointer' }}>
          {busy ? <Spinner /> : <Upload size={18} aria-hidden="true" />} Excel yükle
          <input
            type="file"
            accept=".xlsx"
            className="visually-hidden"
            disabled={busy}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setBusy(true);
              setErrors([]);
              try {
                const r = await api<{ updated: number }>('/api/products/import', { file: await fileToBase64(file) });
                toast(`${r.updated} ürün güncellendi`);
              } catch (err) {
                const body = (err as { body?: { errors?: string[] } }).body;
                setErrors(body?.errors ?? [(err as Error).message]);
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
      </div>
      {errors.length > 0 && (
        <Notice tone="bad">
          <strong>Dosya kaydedilmedi:</strong>
          <ul style={{ paddingLeft: 18, listStyle: 'disc' }}>
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </Notice>
      )}
    </div>
  );
}

function Users({ me }: { me: PanelUser }) {
  const toast = useToast();
  const [users, setUsers] = useState<PanelUser[] | null>(null);
  const [edit, setEdit] = useState<Partial<PanelUser> & { password?: string } | null>(null);
  const [error, setError] = useState('');
  const load = () => api<{ users: PanelUser[] }>('/api/users').then((r) => setUsers(r.users));
  useEffect(() => {
    void load();
  }, []);

  async function save() {
    setError('');
    try {
      await api(edit!.id ? '/api/users/update' : '/api/users/create', edit);
      toast('Kullanıcı kaydedildi');
      setEdit(null);
      void load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="stack">
      <div>
        <button type="button" className="btn btn-primary" onClick={() => setEdit({ username: '', displayName: '', password: '', isAdmin: false, canUpdate: false, active: true, pages: [...PANEL_PAGES] })}>
          <UserPlus size={18} aria-hidden="true" /> Kullanıcı ekle
        </button>
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Ad</th>
              <th>Kullanıcı adı</th>
              <th>Yetki</th>
              <th>Son giriş</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(users ?? []).map((u) => (
              <tr key={u.id}>
                <td>
                  <strong>{u.displayName}</strong>
                  {!u.active && <span className="badge tone-neutral" style={{ marginLeft: 8 }}>Kapalı</span>}
                </td>
                <td className="mono">{u.username}</td>
                <td>
                  {u.isAdmin ? <span className="badge tone-gold">Yönetici</span> : u.canUpdate ? <span className="badge tone-info">Fiyat gönderebilir</span> : <span className="badge tone-neutral">Yalnızca görür</span>}
                </td>
                <td className="small muted">{ago(u.lastLoginAt)}</td>
                <td className="right">
                  <button type="button" className="btn btn-sm" onClick={() => setEdit({ ...u, password: '' })}>
                    Düzenle
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && (
        <Modal
          title={edit.id ? 'Kullanıcıyı düzenle' : 'Yeni kullanıcı'}
          onClose={() => setEdit(null)}
          footer={
            <>
              {edit.id && edit.id !== me.id && (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={async () => {
                    try {
                      await api('/api/users/delete', { id: edit.id });
                      setEdit(null);
                      void load();
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  <Trash2 size={16} aria-hidden="true" /> Sil
                </button>
              )}
              <span className="spacer" />
              <button type="button" className="btn" onClick={() => setEdit(null)}>
                Vazgeç
              </button>
              <button type="button" className="btn btn-primary" onClick={save}>
                Kaydet
              </button>
            </>
          }
        >
          <div className="form-grid">
            <label className="field">
              <span>Ad</span>
              <input className="input" value={edit.displayName ?? ''} onChange={(e) => setEdit({ ...edit, displayName: e.target.value })} />
            </label>
            <label className="field">
              <span>Kullanıcı adı</span>
              <input className="input" autoComplete="off" value={edit.username ?? ''} onChange={(e) => setEdit({ ...edit, username: e.target.value })} />
            </label>
            <label className="field">
              <span>{edit.id ? 'Yeni şifre (boşsa değişmez)' : 'Şifre'}</span>
              <input className="input" type="password" autoComplete="new-password" value={edit.password ?? ''} onChange={(e) => setEdit({ ...edit, password: e.target.value })} />
            </label>
          </div>
          <label className="check">
            <input type="checkbox" checked={edit.isAdmin === true} onChange={(e) => setEdit({ ...edit, isAdmin: e.target.checked })} />
            Yönetici (API bilgileri, kullanıcılar, pazaryeri farkları)
          </label>
          <label className="check">
            <input type="checkbox" checked={edit.isAdmin === true || edit.canUpdate === true} disabled={edit.isAdmin === true} onChange={(e) => setEdit({ ...edit, canUpdate: e.target.checked })} />
            Pazaryerlerine fiyat gönderebilir
          </label>
          <label className="check">
            <input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />
            Hesap açık
          </label>
          {!edit.isAdmin && (
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="field-label">Görebileceği sayfalar</legend>
              <div className="row">
                {PANEL_PAGES.map((p: PanelPage) => (
                  <label key={p} className="check">
                    <input
                      type="checkbox"
                      checked={(edit.pages ?? []).includes(p)}
                      onChange={(e) => setEdit({ ...edit, pages: e.target.checked ? [...(edit.pages ?? []), p] : (edit.pages ?? []).filter((x) => x !== p) })}
                    />
                    {PAGE_LABEL[p]}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {error && <Notice tone="bad">{error}</Notice>}
        </Modal>
      )}
    </div>
  );
}

function Password() {
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState('');
  return (
    <form
      className="card card-pad stack"
      style={{ maxWidth: 460 }}
      onSubmit={async (e) => {
        e.preventDefault();
        setError('');
        try {
          await api('/api/me/password', { current, next });
          setCurrent('');
          setNext('');
          toast('Şifreniz değişti; diğer oturumlarınız kapatıldı');
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <label className="field">
        <span>Mevcut şifre</span>
        <input className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
      </label>
      <label className="field">
        <span>Yeni şifre</span>
        <input className="input" type="password" autoComplete="new-password" minLength={6} value={next} onChange={(e) => setNext(e.target.value)} required />
      </label>
      {error && <span className="error-text">{error}</span>}
      <div>
        <button type="submit" className="btn btn-primary">
          <CheckCircle2 size={18} aria-hidden="true" /> Şifreyi değiştir
        </button>
      </div>
    </form>
  );
}
