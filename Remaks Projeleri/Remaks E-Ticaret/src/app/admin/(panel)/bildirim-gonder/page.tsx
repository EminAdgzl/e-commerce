import { desc } from "drizzle-orm";
import type { Metadata } from "next";
import { PushForm } from "@/components/admin/push-form";
import { db } from "@/db";
import { pushCampaigns } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { pushConfigured, pushStats } from "@/lib/push";

export const metadata: Metadata = { title: "Uygulama bildirimi" };

export default async function PushAdminPage() {
  await requireAdmin("promotions");
  const [stats, history] = await Promise.all([pushStats(), db.select().from(pushCampaigns).orderBy(desc(pushCampaigns.createdAt)).limit(20)]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-3xl font-semibold">Uygulama bildirimi</h1>
        <p className="mt-0.5 max-w-[75ch] text-[15px] text-muted">
          Müşteriler siteyi telefonlarına uygulama olarak ekleyip bildirimleri açabilir (Hesabım sayfasında). Şu an <strong className="price text-ink">{stats.total}</strong> cihaz bildirim alıyor, <span className="price">{stats.members}</span> tanesi üye.
          Sipariş, kargo ve hediye RemiPara bildirimleri kendiliğinden gider; buradan kampanya duyurusu yaparsın.
        </p>
        {!pushConfigured() && <p className="mt-2 rounded-xl bg-red-50 p-3 text-sm font-medium text-danger">Bildirim anahtarları .env.local dosyasında yok (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY).</p>}
      </div>
      <PushForm subscribers={stats.total} members={stats.members} />
      {history.length > 0 && (
        <section className="rounded-[20px] border border-line bg-white p-4">
          <h2 className="text-lg font-semibold">Gönderilenler</h2>
          <ul className="mt-2 divide-y divide-line text-[14px]">
            {history.map((row) => (
              <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span className="min-w-0"><strong>{row.title}</strong> <span className="text-muted">· {row.body}</span></span>
                <span className="price shrink-0 text-muted">{row.recipients} cihaz · {row.createdAt.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" })}{row.createdBy ? ` · ${row.createdBy}` : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
