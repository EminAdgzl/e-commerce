"use client";

import { useState, useTransition } from "react";
import { saveStaffAction } from "@/app/admin/settings-actions";
import { ROLE_LABEL } from "@/lib/permissions";

type Member = { id: number; name: string; email: string; role: "manager" | "warehouse" | "marketing" | "accounting"; isActive: boolean; lastLogin: string | null };

const EMPTY = { id: null as number | null, name: "", email: "", role: "warehouse" as Member["role"], password: "", isActive: true };

const ROLE_HINT: Record<Member["role"], string> = {
  manager: "Personel hariç her şey",
  warehouse: "Sipariş, iade, ürün",
  marketing: "Ürün, kampanya, müşteri, soru-yorum, rapor",
  accounting: "Sipariş, iade, müşteri, rapor",
};

export function StaffManager({ members }: { members: Member[] }) {
  const [form, setForm] = useState(EMPTY);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    start(async () => {
      const error = await saveStaffAction(form);
      setMessage(error ? { ok: false, text: error } : { ok: true, text: "Hesap kaydedildi." });
      if (!error) setForm(EMPTY);
    });
  };

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="overflow-x-auto rounded-[20px] border border-line bg-white">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="border-b border-line bg-paper text-left text-[13px] text-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Personel</th>
              <th className="px-4 py-2.5 font-medium">Rol</th>
              <th className="px-4 py-2.5 font-medium">Son giriş</th>
              <th className="px-4 py-2.5 font-medium">Durum</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {members.map((member) => (
              <tr key={member.id}>
                <td className="px-4 py-2.5">{member.name}<span className="block text-[13px] text-muted">{member.email}</span></td>
                <td className="px-4 py-2.5">{ROLE_LABEL[member.role]}</td>
                <td className="px-4 py-2.5 text-[13px] text-muted">{member.lastLogin ?? "Hiç girmedi"}</td>
                <td className="px-4 py-2.5">{member.isActive ? "Açık" : <span className="text-danger">Kapalı</span>}</td>
                <td className="px-4 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => setForm({ id: member.id, name: member.name, email: member.email, role: member.role, password: "", isActive: member.isActive })}
                    className="underline"
                  >
                    Düzenle
                  </button>
                </td>
              </tr>
            ))}
            {members.length === 0 && <tr><td colSpan={5} className="px-4 py-10 text-center text-muted">Henüz personel yok. Yanda ilk hesabı aç.</td></tr>}
          </tbody>
        </table>
      </div>

      <form onSubmit={submit} className="space-y-3 rounded-[20px] border border-line bg-white p-5">
        <h2 className="text-lg font-medium">{form.id ? "Hesabı düzenle" : "Yeni personel"}</h2>
        <label className="block text-[13px] font-medium">Ad soyad<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="field mt-1 font-normal" /></label>
        <label className="block text-[13px] font-medium">E-posta<input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="field mt-1 font-normal" /></label>
        <label className="block text-[13px] font-medium">
          Rol
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Member["role"] })} className="field mt-1 font-normal">
            {(Object.keys(ROLE_HINT) as Member["role"][]).map((role) => <option key={role} value={role}>{ROLE_LABEL[role]}</option>)}
          </select>
          <span className="mt-1 block font-normal text-muted">{ROLE_HINT[form.role]}</span>
        </label>
        <label className="block text-[13px] font-medium">
          {form.id ? "Yeni şifre (değişmeyecekse boş bırak)" : "Şifre (en az 10 karakter)"}
          <input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="field mt-1 font-normal" />
        </label>
        {form.id && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} className="size-4 accent-brand" />
            Hesap açık
          </label>
        )}
        {message && <p role={message.ok ? "status" : "alert"} className={`text-sm font-medium ${message.ok ? "text-stock" : "text-danger"}`}>{message.text}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={pending} className="btn btn-primary flex-1">Kaydet</button>
          {form.id && <button type="button" onClick={() => setForm(EMPTY)} className="btn btn-ghost">Vazgeç</button>}
        </div>
      </form>
    </div>
  );
}
