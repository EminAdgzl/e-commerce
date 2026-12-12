import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  Calculator, Layers, Package, Store, BarChart3, Settings as SettingsIcon, Users, History, LogOut, KeyRound,
} from "lucide-react";
import { api, ApiError, canDo, ROLE_LABEL } from "./api.ts";
import type { Me, Meta } from "./api.ts";
import { Button, Field, Modal, Spinner, cx, useToast } from "./ui.tsx";
import type { Role } from "../../shared/types.ts";
import { ProductsPage } from "./pages/Products.tsx";
import { MaterialsPage } from "./pages/Materials.tsx";
import { KoliPage } from "./pages/Koli.tsx";
import { MarketplacesPage } from "./pages/Marketplaces.tsx";
import { ReportsPage } from "./pages/Reports.tsx";
import { SettingsPage } from "./pages/Settings.tsx";
import { UsersPage } from "./pages/Users.tsx";
import { AuditPage } from "./pages/Audit.tsx";
import { mountPanelSwitcher } from "./panel-gecis.ts";

interface AppCtx { me: Me; meta: Meta; reloadMeta: () => Promise<void>; go: (route: string) => void }
const Ctx = createContext<AppCtx>(null!);
export const useApp = () => useContext(Ctx);

const NAV: { id: string; label: string; icon: ReactNode; min: Role }[] = [
  { id: "urunler", label: "Ürünler & Fiyat", icon: <Calculator className="size-[18px]" />, min: "personel" },
  { id: "hammadde", label: "Hammaddeler", icon: <Layers className="size-[18px]" />, min: "personel" },
  { id: "koli", label: "Koliler", icon: <Package className="size-[18px]" />, min: "personel" },
  { id: "pazaryeri", label: "Pazaryerleri", icon: <Store className="size-[18px]" />, min: "personel" },
  { id: "raporlar", label: "Raporlar", icon: <BarChart3 className="size-[18px]" />, min: "personel" },
  { id: "ayarlar", label: "Ayarlar", icon: <SettingsIcon className="size-[18px]" />, min: "personel" },
  { id: "kullanicilar", label: "Kullanıcılar", icon: <Users className="size-[18px]" />, min: "superadmin" },
  { id: "gecmis", label: "Değişiklik Geçmişi", icon: <History className="size-[18px]" />, min: "yonetici" },
];

function useHashRoute(): [string, (r: string) => void] {
  const read = () => window.location.hash.replace(/^#\/?/, "") || "urunler";
  const [r, setR] = useState(read);
  useEffect(() => {
    const h = () => setR(read());
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, []);
  return [r, (x: string) => { window.location.hash = "/" + x; }];
}

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [route, go] = useHashRoute();

  const loadMe = useCallback(async () => {
    try { setMe(await api.get<Me>("/api/me")); } catch { setMe(null); }
  }, []);
  const reloadMeta = useCallback(async () => { setMeta(await api.get<Meta>("/api/meta")); }, []);

  useEffect(() => { loadMe(); }, [loadMe]);
  useEffect(() => { if (me) reloadMeta(); }, [me, reloadMeta]);
  useEffect(() => {
    const h = () => { setMe(null); setMeta(null); };
    window.addEventListener("remaks:logout", h);
    return () => window.removeEventListener("remaks:logout", h);
  }, []);
  // Sağ alttaki Remaks panelleri düğmesi; yalnızca giriş yapılmışken.
  const signedIn = Boolean(me && !me.must_change);
  useEffect(() => (signedIn ? mountPanelSwitcher("maliyet") : undefined), [signedIn]);

  if (me === undefined) return <Spinner />;
  if (me === null) return <Login onDone={loadMe} />;
  if (me.must_change) return <ForcePassword me={me} onDone={loadMe} />;
  if (!meta) return <Spinner label="Veriler hazırlanıyor…" />;

  const page = route.split("/")[0];
  const nav = NAV.filter((n) => canDo(me, n.min));
  const logout = async () => { await api.post("/api/logout"); setMe(null); setMeta(null); };

  return (
    <Ctx.Provider value={{ me, meta, reloadMeta, go }}>
      <div className="flex h-full">
        <aside className="w-[232px] shrink-0 bg-nav text-stone-300 flex flex-col">
          <div className="px-5 pt-5 pb-4">
            <div className="flex items-center gap-2.5">
              <img src="/brand/emblem.png" alt="" className="h-9 w-auto" />
              <div>
                <img src="/brand/wordmark.png" alt="Remaks" className="h-[18px] w-auto" />
                <div className="text-[13px] text-stone-400 leading-tight mt-1 tracking-wide">Maliyet & Fiyat</div>
              </div>
            </div>
          </div>
          <nav className="flex-1 px-3 space-y-0.5" aria-label="Ana menü">
            {nav.map((n) => (
              <a key={n.id} href={`#/${n.id}`} aria-current={page === n.id ? "page" : undefined}
                className={cx("flex items-center gap-2.5 px-3 py-2 rounded-lg text-[15px] transition-colors duration-150 border-l-2",
                  page === n.id ? "bg-nav-2 text-white border-gold" : "border-transparent hover:bg-nav-2/60 hover:text-white")}>
                {n.icon}{n.label}
              </a>
            ))}
          </nav>
          <div className="p-3 border-t border-white/10">
            <div className="px-2 pb-2">
              <div className="text-white text-[14px] font-medium truncate">{me.full_name}</div>
              <div className="text-[13px] text-stone-400">{ROLE_LABEL[me.role]} · {me.username}</div>
            </div>
            <div className="flex gap-1">
              <PasswordButton />
              <button onClick={logout} className="flex-1 flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[14px] hover:bg-nav-2 cursor-pointer">
                <LogOut className="size-4" /> Çıkış
              </button>
            </div>
          </div>
        </aside>
        <main className="flex-1 min-w-0 overflow-auto scroll-thin">
          {page === "urunler" && <ProductsPage route={route} />}
          {page === "hammadde" && <MaterialsPage />}
          {page === "koli" && <KoliPage />}
          {page === "pazaryeri" && <MarketplacesPage />}
          {page === "raporlar" && <ReportsPage />}
          {page === "ayarlar" && <SettingsPage />}
          {page === "kullanicilar" && canDo(me, "superadmin") && <UsersPage />}
          {page === "gecmis" && canDo(me, "yonetici") && <AuditPage />}
        </main>
      </div>
    </Ctx.Provider>
  );
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 px-6 pt-6 pb-5">
      <div>
        <h1 className="text-[26px] font-semibold text-ink tracking-tight">{title}</h1>
        {sub && <p className="text-muted text-[14px] mt-0.5">{sub}</p>}
      </div>
      <div className="flex items-center gap-2">{actions}</div>
    </div>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr("");
    try { await api.post("/api/login", { username: u, password: p }); onDone(); }
    catch (x) { setErr((x as ApiError).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="min-h-full grid place-items-center bg-nav p-4">
      <form onSubmit={submit} className="w-full max-w-sm bg-white rounded-2xl shadow-2xl p-7">
        <div className="flex flex-col items-center text-center mb-7 -mt-1">
          <div className="rounded-xl bg-nav px-6 py-4 mb-3 flex items-center gap-3">
            <img src="/brand/emblem.png" alt="" className="h-10 w-auto" />
            <img src="/brand/wordmark.png" alt="Remaks" className="h-6 w-auto" />
          </div>
          <div className="text-muted text-[14px] tracking-wide">Maliyet & Fiyat Sistemi</div>
        </div>
        <div className="space-y-3.5">
          <Field label="Kullanıcı adı"><input className="field" autoFocus autoComplete="username" value={u} onChange={(e) => setU(e.target.value)} /></Field>
          <Field label="Şifre"><input className="field" type="password" autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} /></Field>
          {err && <p role="alert" className="text-bad text-[14px]">{err}</p>}
          <Button variant="primary" className="w-full h-10" loading={busy} type="submit">Giriş yap</Button>
        </div>
        <p className="text-[13px] text-muted mt-5">İlk giriş bilgileri proje klasöründeki <span className="font-mono">ILK_GIRIS_BILGILERI.txt</span> dosyasındadır.</p>
      </form>
    </div>
  );
}

function PasswordForm({ onDone, intro }: { onDone: () => void; intro?: ReactNode }) {
  const [o, setO] = useState(""), [n, setN] = useState(""), [n2, setN2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const toast = useToast();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    if (n !== n2) return setErr("Yeni şifreler aynı değil");
    if (n.length < 8) return setErr("Yeni şifre en az 8 karakter olmalı");
    setBusy(true);
    try { await api.post("/api/me/password", { old: o, new: n }); toast("ok", "Şifreniz değiştirildi"); onDone(); }
    catch (x) { setErr((x as ApiError).message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-3.5">
      {intro}
      <Field label="Mevcut şifre"><input className="field" type="password" autoComplete="current-password" value={o} onChange={(e) => setO(e.target.value)} /></Field>
      <Field label="Yeni şifre" hint="En az 8 karakter"><input className="field" type="password" autoComplete="new-password" value={n} onChange={(e) => setN(e.target.value)} /></Field>
      <Field label="Yeni şifre (tekrar)"><input className="field" type="password" autoComplete="new-password" value={n2} onChange={(e) => setN2(e.target.value)} /></Field>
      {err && <p role="alert" className="text-bad text-[14px]">{err}</p>}
      <Button variant="primary" className="w-full" loading={busy} type="submit">Şifreyi değiştir</Button>
    </form>
  );
}

function ForcePassword({ me, onDone }: { me: Me; onDone: () => void }) {
  return (
    <div className="min-h-full grid place-items-center bg-nav p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-2xl p-7">
        <h1 className="font-semibold text-[19px] mb-1">Hoş geldiniz, {me.full_name}</h1>
        <p className="text-muted text-[14px] mb-5">Güvenliğiniz için ilk girişte size verilen geçici şifreyi değiştirmeniz gerekiyor.</p>
        <PasswordForm onDone={onDone} />
      </div>
    </div>
  );
}

function PasswordButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} title="Şifre değiştir" className="flex items-center justify-center rounded-lg px-2 py-1.5 hover:bg-nav-2 cursor-pointer" aria-label="Şifre değiştir">
        <KeyRound className="size-4" />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Şifre değiştir">
        <PasswordForm onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}
