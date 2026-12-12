"use client";

import { useState, useTransition } from "react";
import { addMembersAction, deleteGroupAction, removeMemberAction, saveGroupAction } from "@/app/admin/group-actions";

export function GroupForm({ group }: { group?: { id: number; name: string; description: string } }) {
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3 rounded-[20px] border border-line bg-white p-5"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const error = await saveGroupAction(group?.id ?? null, name, description);
          setMessage(error ? { ok: false, text: error } : { ok: true, text: "Grup kaydedildi." });
          if (!error && !group) {
            setName("");
            setDescription("");
          }
        });
      }}
    >
      <h2 className="text-lg font-medium">{group ? "Grubu düzenle" : "Yeni grup"}</h2>
      <label className="block text-[13px] font-medium">
        Grup adı
        <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Bayiler" className="field mt-1 font-normal" />
      </label>
      <label className="block text-[13px] font-medium">
        Not (yalnızca panelde görünür)
        <input value={description} onChange={(e) => setDescription(e.target.value)} className="field mt-1 font-normal" />
      </label>
      <button type="submit" disabled={pending} className="btn btn-primary w-full">Kaydet</button>
      {message && <p role={message.ok ? "status" : "alert"} className={`text-sm font-medium ${message.ok ? "text-stock" : "text-danger"}`}>{message.text}</p>}
    </form>
  );
}

export function DeleteGroupButton({ id, name }: { id: number; name: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (window.confirm(`"${name}" grubu silinsin mi? Üyelik kayıtları da silinir, müşteri hesapları kalır.`)) {
            start(async () => setError(await deleteGroupAction(id)));
          }
        }}
        className="text-[13px] text-danger underline"
      >
        Sil
      </button>
      {error && <p role="alert" className="mt-1 text-[13px] font-medium text-danger">{error}</p>}
    </>
  );
}

export function AddMembersForm({ groupId }: { groupId: number }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ added: number; missing: string[] } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const next = await addMembersAction(groupId, text);
          setResult(next);
          setText(next.missing.join("\n"));
        });
      }}
    >
      <label className="block text-[13px] font-medium">
        Müşteri e-postaları, her satıra bir tane
        <textarea required rows={4} value={text} onChange={(e) => setText(e.target.value)} className="field mt-1 !min-h-0 font-normal" />
      </label>
      <button type="submit" disabled={pending} className="btn btn-ghost mt-2">{pending ? "Ekleniyor" : "Gruba ekle"}</button>
      {result && (
        <div role="status" className="mt-2 text-[13px]">
          <p className="font-medium text-stock">{result.added} müşteri eklendi.</p>
          {result.missing.length > 0 && <p className="font-medium text-danger">{result.missing.length} e-posta kayıtlı müşteri değil; kutuda bıraktım.</p>}
        </div>
      )}
    </form>
  );
}

export function RemoveMemberButton({ groupId, customerId }: { groupId: number; customerId: number }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} onClick={() => start(() => removeMemberAction(groupId, customerId))} className="text-[13px] text-danger underline">
      Çıkar
    </button>
  );
}
