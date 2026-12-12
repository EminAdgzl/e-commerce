"use client";

import { Send } from "lucide-react";
import { useState, useTransition } from "react";
import { sendPushAction } from "@/app/admin/push-actions";

const PAGES = [
  { url: "/", label: "Ana sayfa" },
  { url: "/kampanyalar", label: "Kampanyalar" },
  { url: "/arama?indirim=1", label: "İndirimdekiler" },
  { url: "/hesabim/puanlarim", label: "RemiPara cüzdanı" },
];

export function PushForm({ subscribers, members }: { subscribers: number; members: number }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("/kampanyalar");
  const [membersOnly, setMembersOnly] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const target = membersOnly ? members : subscribers;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <form
        className="space-y-3 rounded-[20px] border border-line bg-white p-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!confirm(`${target} cihaza bildirim gönderilsin mi?`)) return;
          startTransition(async () => {
            setError(null);
            setResult(null);
            const response = await sendPushAction({ title, body, url, membersOnly });
            if ("error" in response) setError(response.error);
            else {
              setResult(`${response.recipients} cihaza gönderiliyor.`);
              setTitle("");
              setBody("");
            }
          });
        }}
      >
        <label className="block text-sm font-medium">
          Başlık <span className="price font-normal text-muted">{title.length}/60</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} placeholder="Hafta sonu kargo bedava" className="field mt-1" />
        </label>
        <label className="block text-sm font-medium">
          Metin <span className="price font-normal text-muted">{body.length}/160</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={160} rows={3} placeholder="Pazar akşamına kadar bütün siparişlerde kargo bizden." className="field mt-1" />
        </label>
        <label className="block text-sm font-medium">
          Dokununca açılacak sayfa
          <select value={PAGES.some((page) => page.url === url) ? url : "ozel"} onChange={(e) => setUrl(e.target.value === "ozel" ? "/" : e.target.value)} className="field mt-1">
            {PAGES.map((page) => <option key={page.url} value={page.url}>{page.label}</option>)}
            <option value="ozel">Başka bir sayfa</option>
          </select>
          {!PAGES.some((page) => page.url === url) && <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="/urun/..." className="field mt-2" />}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={membersOnly} onChange={(e) => setMembersOnly(e.target.checked)} className="size-4 accent-brand" />
          Yalnızca üye olan müşteriler ({members} cihaz)
        </label>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-danger">{error}</p>}
        {result && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm font-medium text-stock">{result}</p>}
        <button type="submit" disabled={pending || target === 0} className="btn btn-primary min-h-12 w-full"><Send aria-hidden className="size-4" /> {target === 0 ? "Henüz bildirim açan yok" : `${target} cihaza gönder`}</button>
      </form>
      <div>
        <p className="mb-2 text-sm font-medium text-muted">Telefonda böyle görünür</p>
        <div className="rounded-[22px] bg-[#1c1917] p-3">
          <div className="flex gap-3 rounded-2xl bg-white/95 p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icon-192.png" alt="" className="size-10 rounded-xl" />
            <div className="min-w-0">
              <p className="text-[12px] text-muted">Remaks · şimdi</p>
              <p className="truncate text-[15px] font-semibold">{title || "Başlık"}</p>
              <p className="line-clamp-3 text-[14px] text-ink/80">{body || "Bildirim metni"}</p>
            </div>
          </div>
        </div>
        <p className="mt-3 text-[13px] text-muted">Çok sık bildirim müşteriyi rahatsız eder ve bildirimleri kapatır. Haftada 1-2 bildirim yeterli.</p>
      </div>
    </div>
  );
}
