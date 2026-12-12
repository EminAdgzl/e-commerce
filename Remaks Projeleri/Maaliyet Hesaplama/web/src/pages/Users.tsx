import { useCallback, useEffect, useState } from "react";
import { UserPlus, KeyRound, Copy } from "lucide-react";
import { api, ROLE_LABEL } from "../api.ts";
import { useApp, PageHeader } from "../App.tsx";
import { Badge, Button, Card, Field, Modal, Spinner, useToast } from "../ui.tsx";
import type { Role } from "../../../shared/types.ts";

interface U { id: number; username: string; full_name: string; role: Role; active: number; must_change: number; created_at: string }

export function UsersPage() {
  const { me } = useApp();
  const toast = useToast();
  const [rows, setRows] = useState<U[] | null>(null);
  const [edit, setEdit] = useState<Partial<U> | null>(null);
  const [secret, setSecret] = useState<{ user: string; pw: string } | null>(null);
  const load = useCallback(async () => setRows(await api.get<U[]>("/api/users")), []);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!edit) return;
    try {
      if (edit.id) await api.put(`/api/users/${edit.id}`, edit);
      else {
        const r = await api.post<{ gecici_sifre: string }>("/api/users", edit);
        setSecret({ user: edit.username!, pw: r.gecici_sifre });
      }
      toast("ok", "Kaydedildi"); setEdit(null); load();
    } catch (e) { toast("err", (e as Error).message); }
  };
  const reset = async (u: U) => {
    if (!confirm(`${u.full_name} için yeni geçici şifre oluşturulsun mu? Mevcut oturumu kapanır.`)) return;
    try { const r = await api.post<{ gecici_sifre: string }>(`/api/users/${u.id}/reset`); setSecret({ user: u.username, pw: r.gecici_sifre }); load(); }
    catch (e) { toast("err", (e as Error).message); }
  };
  if (!rows) return <Spinner />;
  return (
    <div className="pb-10">
      <PageHeader title="Kullanıcılar" sub="Süper Admin: her şey · Yönetici: maliyet, fiyat, toplu güncelleme, raporlar · Personel: ürün/reçete girişi ve eşleştirme"
        actions={<Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setEdit({ role: "personel", full_name: "", username: "" })}>Kullanıcı ekle</Button>} />
      <div className="px-6">
        <Card pad={false}>
          <table className="tbl">
            <thead><tr><th>Ad soyad</th><th>Kullanıcı adı</th><th>Rol</th><th>Durum</th><th>Oluşturma</th><th /></tr></thead>
            <tbody>{rows.map((u) => (
              <tr key={u.id}>
                <td className="font-medium">{u.full_name}{u.id === me.id && <span className="text-muted text-[13px]"> (siz)</span>}</td>
                <td className="num">{u.username}</td>
                <td><Badge tone={u.role === "superadmin" ? "violet" : u.role === "yonetici" ? "blue" : "slate"}>{ROLE_LABEL[u.role]}</Badge></td>
                <td>{u.active ? (u.must_change ? <Badge tone="amber">İlk giriş bekleniyor</Badge> : <Badge tone="green">Aktif</Badge>) : <Badge tone="red">Kapalı</Badge>}</td>
                <td className="num text-[13px] text-muted">{u.created_at}</td>
                <td className="text-right whitespace-nowrap">
                  <Button size="sm" onClick={() => setEdit(u)}>Düzenle</Button>{" "}
                  <Button size="sm" variant="ghost" icon={<KeyRound className="size-3.5" />} onClick={() => reset(u)}>Şifre sıfırla</Button>
                </td>
              </tr>))}
            </tbody>
          </table>
        </Card>
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Kullanıcıyı düzenle" : "Kullanıcı ekle"}
        footer={<><Button onClick={() => setEdit(null)}>Vazgeç</Button><Button variant="primary" onClick={save}>Kaydet</Button></>}>
        {edit && (
          <div className="space-y-3">
            <Field label="Ad soyad"><input className="field" value={edit.full_name ?? ""} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} /></Field>
            <Field label="Kullanıcı adı" hint="Harf, rakam, nokta, tire"><input className="field" value={edit.username ?? ""} onChange={(e) => setEdit({ ...edit, username: e.target.value })} /></Field>
            <Field label="Rol">
              <select className="field" value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value as Role })}>
                <option value="personel">Personel</option><option value="yonetici">Yönetici</option><option value="superadmin">Süper Admin</option>
              </select>
            </Field>
            {edit.id && <Field label="Durum"><select className="field" value={edit.active ? "1" : "0"} onChange={(e) => setEdit({ ...edit, active: Number(e.target.value) })}><option value="1">Aktif</option><option value="0">Kapalı</option></select></Field>}
          </div>
        )}
      </Modal>
      <Modal open={!!secret} onClose={() => setSecret(null)} title="Geçici şifre" footer={<Button variant="primary" onClick={() => setSecret(null)}>Tamam</Button>}>
        {secret && (
          <div className="space-y-3">
            <p className="text-[14px]">Bu şifre yalnızca şimdi gösteriliyor. Kullanıcıya iletin; ilk girişte değiştirmesi istenecek.</p>
            <div className="flex items-center gap-2 rounded-lg bg-slate-50 border border-line px-3 py-2.5">
              <span className="text-muted text-[14px]">{secret.user}</span><span className="num font-semibold text-[17px] flex-1">{secret.pw}</span>
              <Button size="sm" icon={<Copy className="size-3.5" />} onClick={() => navigator.clipboard?.writeText(secret.pw)}>Kopyala</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
