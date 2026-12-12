import { desc, isNull, sql } from "drizzle-orm";
import { Bell, BellOff, Building2, CheckCheck, ChevronRight, MessageCircleQuestion, ShoppingCart, Star, Undo2, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { markNotificationsRead } from "@/app/admin/settings-actions";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "Bildirimler" };

const KINDS: Record<string, { label: string; Icon: LucideIcon; className: string }> = {
  order: { label: "Sipariş", Icon: ShoppingCart, className: "bg-green-50 text-stock" },
  return: { label: "İade", Icon: Undo2, className: "bg-red-50 text-danger" },
  question: { label: "Soru", Icon: MessageCircleQuestion, className: "bg-accent-tint text-accent" },
  review: { label: "Yorum", Icon: Star, className: "bg-accent-tint text-accent" },
  wholesale: { label: "Toptan", Icon: Building2, className: "bg-[#eef2ff] text-[#4338ca]" },
};
const OTHER = { label: "Bildirim", Icon: Bell, className: "bg-paper text-muted" };

const TZ = "Europe/Istanbul";
const dayKey = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(date);

function dayLabel(key: string, today: string, yesterday: string) {
  if (key === today) return "Bugün";
  if (key === yesterday) return "Dün";
  return new Date(`${key}T12:00:00`).toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" });
}

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ filtre?: string }> }) {
  await requireAdmin();
  const params = await searchParams;
  const onlyUnread = params.filtre === "okunmamis";
  const rows = await db
    .select()
    .from(notifications)
    .where(onlyUnread ? isNull(notifications.readAt) : undefined)
    .orderBy(desc(notifications.createdAt))
    .limit(150);
  const [{ unread }] = await db.select({ unread: sql<number>`count(*)::int` }).from(notifications).where(isNull(notifications.readAt));

  const now = new Date();
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = dayKey(row.createdAt);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Bildirimler</h1>
          <p className="mt-0.5 text-[15px] text-muted">{unread > 0 ? `${unread} okunmamış bildirim var.` : "Okunmamış bildirim yok."} Bildirime tıklayınca ilgili sayfa açılır.</p>
        </div>
        {unread > 0 && (
          <form action={markNotificationsRead}>
            <button type="submit" className="btn btn-ghost min-h-11"><CheckCheck aria-hidden className="size-4" /> Tümünü okundu yap</button>
          </form>
        )}
      </div>

      <nav aria-label="Filtre" className="flex gap-1.5">
        {[
          { key: "", label: "Tümü" },
          { key: "okunmamis", label: `Okunmamış (${unread})` },
        ].map((item) => {
          const active = (item.key === "okunmamis") === onlyUnread;
          return (
            <Link
              key={item.label}
              href={item.key ? `/admin/bildirimler?filtre=${item.key}` : "/admin/bildirimler"}
              aria-current={active ? "page" : undefined}
              className={`rounded-full px-4 py-2 text-sm font-medium ${active ? "bg-ink text-white" : "border border-line bg-white hover:border-ink"}`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      {rows.length === 0 ? (
        <div className="rounded-[20px] border border-dashed border-line bg-white p-12 text-center">
          <BellOff aria-hidden className="mx-auto size-8 text-muted" />
          <p className="mt-2 font-medium">{onlyUnread ? "Okunmamış bildirim yok." : "Henüz bildirim yok."}</p>
          <p className="mt-1 text-sm text-muted">Yeni sipariş, iade, soru ve yorum geldiğinde burada görünür.</p>
        </div>
      ) : (
        [...groups.entries()].map(([key, items]) => (
          <section key={key} aria-label={dayLabel(key, today, yesterday)}>
            <h2 className="mb-2 px-1 text-[13px] font-semibold text-muted">{dayLabel(key, today, yesterday)}</h2>
            <ul className="overflow-hidden rounded-[20px] border border-line bg-white">
              {items.map((row) => {
                const kind = KINDS[row.kind] ?? OTHER;
                const unreadRow = row.readAt === null;
                return (
                  <li key={row.id} className="border-b border-line last:border-b-0">
                    <Link href={row.link} className={`group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-paper ${unreadRow ? "bg-accent-tint/30" : ""}`}>
                      <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${kind.className}`}><kind.Icon aria-hidden className="size-5" /></span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-[15px] leading-snug ${unreadRow ? "font-semibold" : "text-ink/75"}`}>{row.message}</span>
                        <span className="text-[12px] text-muted">
                          {kind.label} · {row.createdAt.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: TZ })}
                        </span>
                      </span>
                      {unreadRow && <span aria-label="Okunmadı" className="size-2.5 shrink-0 rounded-full bg-accent" />}
                      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
