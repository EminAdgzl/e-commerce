import { and, desc, eq, gte, sql } from "drizzle-orm";
import { CheckCircle2, Clock, Dices, Gift, Hourglass, Settings2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db";
import { coupons, customers, orders, promotionRedemptions, promotions, wheelSpins } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { formatTry } from "@/lib/money";

export const metadata: Metadata = { title: "Çark sonuçları" };

const DAY_MS = 24 * 60 * 60 * 1000;
const LIMIT = 300;

const TABS = [
  { key: "tum", label: "Tümü" },
  { key: "kullanildi", label: "Kullanılan" },
  { key: "bekliyor", label: "Kullanılmayı bekleyen" },
  { key: "bitti", label: "Süresi dolan" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const dateTime = (date: Date) => date.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" });

/** Çarkı kim çevirdi, ne çıktı, kodu kullandı mı: kampanya listesinden ayrı tutulur. */
export default async function WheelResultsPage({ searchParams }: { searchParams: Promise<{ durum?: string }> }) {
  await requireAdmin("promotions");
  const params = await searchParams;
  const tab: Tab = TABS.some((item) => item.key === params.durum) ? (params.durum as Tab) : "tum";
  const now = new Date();

  const used = sql`${coupons.usedCount} > 0`;
  const expired = sql`${promotions.endsAt} is not null and ${promotions.endsAt} <= now()`;
  const filter =
    tab === "kullanildi" ? used : tab === "bekliyor" ? sql`not (${used}) and not (${expired})` : tab === "bitti" ? sql`not (${used}) and ${expired}` : undefined;

  const [rows, [stats]] = await Promise.all([
    db
      .select({
        id: wheelSpins.id,
        at: wheelSpins.createdAt,
        email: wheelSpins.email,
        firstName: customers.firstName,
        lastName: customers.lastName,
        prize: wheelSpins.prizeLabel,
        code: coupons.code,
        usedCount: coupons.usedCount,
        endsAt: promotions.endsAt,
        orderId: sql<number | null>`(select ${promotionRedemptions.orderId} from ${promotionRedemptions} where ${promotionRedemptions.couponId} = ${coupons.id} limit 1)`,
        orderNumber: sql<string | null>`(select ${orders.number} from ${promotionRedemptions} join ${orders} on ${orders.id} = ${promotionRedemptions.orderId} where ${promotionRedemptions.couponId} = ${coupons.id} limit 1)`,
        discountKurus: sql<number | null>`(select sum(${promotionRedemptions.discountKurus})::int from ${promotionRedemptions} where ${promotionRedemptions.couponId} = ${coupons.id})`,
      })
      .from(wheelSpins)
      .leftJoin(customers, eq(customers.id, wheelSpins.customerId))
      .leftJoin(coupons, eq(coupons.id, wheelSpins.couponId))
      .leftJoin(promotions, eq(promotions.id, coupons.promotionId))
      .where(filter)
      .orderBy(desc(wheelSpins.createdAt))
      .limit(LIMIT),
    db
      .select({
        today: sql<number>`count(*) filter (where ${wheelSpins.createdAt} >= ${new Date(now.getTime() - DAY_MS).toISOString()}::timestamptz)::int`,
        month: sql<number>`count(*) filter (where ${wheelSpins.createdAt} >= ${new Date(now.getTime() - 30 * DAY_MS).toISOString()}::timestamptz)::int`,
        total: sql<number>`count(*)::int`,
        used: sql<number>`count(*) filter (where ${coupons.usedCount} > 0)::int`,
      })
      .from(wheelSpins)
      .leftJoin(coupons, eq(coupons.id, wheelSpins.couponId)),
  ]);
  const [given] = await db
    .select({ sum: sql<number>`coalesce(sum(${promotionRedemptions.discountKurus}), 0)::int` })
    .from(promotionRedemptions)
    .innerJoin(wheelSpins, eq(wheelSpins.couponId, promotionRedemptions.couponId))
    .where(and(gte(promotionRedemptions.createdAt, new Date(now.getTime() - 30 * DAY_MS))));

  const cards = [
    { label: "Son 24 saatte çevrilen", value: String(stats.today), Icon: Dices },
    { label: "Son 30 günde çevrilen", value: String(stats.month), Icon: Clock },
    { label: "Siparişte kullanılan kod", value: `${stats.used} / ${stats.total}`, Icon: CheckCircle2 },
    { label: "Son 30 günde verilen indirim", value: formatTry(given?.sum ?? 0), Icon: Gift },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Çark sonuçları</h1>
          <p className="mt-0.5 max-w-[70ch] text-[15px] text-muted">Her çevirmede müşteriye özel, tek kullanımlık bir kod üretilir. Bu kodlar kampanya listende görünmez, hepsi burada.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/vitrin#cark" className="btn btn-ghost min-h-11"><Settings2 aria-hidden className="size-4" /> Çark ödüllerini düzenle</Link>
          <Link href="/admin/kampanyalar" className="btn btn-ghost min-h-11">Kampanyalara dön</Link>
        </div>
      </div>

      <section aria-label="Özet" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(({ label, value, Icon }) => (
          <div key={label} className="flex items-center gap-3 rounded-[20px] border border-line bg-white p-4">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent-tint text-accent"><Icon aria-hidden className="size-5" /></span>
            <span>
              <span className="price block font-display text-2xl leading-none font-semibold">{value}</span>
              <span className="text-[13px] text-muted">{label}</span>
            </span>
          </div>
        ))}
      </section>

      <nav aria-label="Durum" className="flex flex-wrap gap-1.5">
        {TABS.map((item) => (
          <Link
            key={item.key}
            href={item.key === "tum" ? "/admin/kampanyalar/cark" : `/admin/kampanyalar/cark?durum=${item.key}`}
            aria-current={item.key === tab ? "page" : undefined}
            className={`rounded-full px-4 py-2 text-sm font-medium ${item.key === tab ? "bg-ink text-white" : "border border-line bg-white hover:border-ink"}`}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      <div className="overflow-x-auto rounded-[20px] border border-line bg-white">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="border-b border-line bg-paper/60 text-left text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Tarih</th>
              <th className="px-4 py-3 font-medium">Müşteri</th>
              <th className="px-4 py-3 font-medium">Çıkan ödül</th>
              <th className="px-4 py-3 font-medium">Kod</th>
              <th className="px-4 py-3 font-medium">Durum</th>
              <th className="px-4 py-3 text-right font-medium">Sipariş</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => {
              const isUsed = (row.usedCount ?? 0) > 0;
              const isExpired = !isUsed && row.endsAt !== null && row.endsAt.getTime() <= now.getTime();
              const name = [row.firstName, row.lastName].filter(Boolean).join(" ");
              return (
                <tr key={row.id} className="hover:bg-paper/60">
                  <td className="price px-4 py-3 whitespace-nowrap text-muted">{dateTime(row.at)}</td>
                  <td className="px-4 py-3">
                    <span className="block font-medium">{name || "Üye"}</span>
                    <span className="text-[13px] text-muted">{row.email}</span>
                  </td>
                  <td className="px-4 py-3 font-medium">{row.prize}</td>
                  <td className="price px-4 py-3">{row.code ?? "-"}</td>
                  <td className="px-4 py-3">
                    {row.code === null ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#14532d] px-2.5 py-1 text-xs font-medium text-white">RemiPara cüzdana yüklendi</span>
                    ) : isUsed ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-1 text-xs font-medium text-stock"><CheckCircle2 aria-hidden className="size-3.5" /> Kullanıldı</span>
                    ) : isExpired ? (
                      <span className="rounded-full bg-paper px-2.5 py-1 text-xs font-medium text-muted">Süresi doldu</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent-tint px-2.5 py-1 text-xs font-medium text-made">
                        <Hourglass aria-hidden className="size-3.5" /> {row.endsAt ? `${row.endsAt.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })} tarihine kadar` : "Bekliyor"}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {row.orderId ? (
                      <Link href={`/admin/siparisler/${row.orderId}`} className="price font-medium underline">
                        {row.orderNumber}
                        {row.discountKurus ? <span className="block text-[13px] font-normal text-muted no-underline">{formatTry(row.discountKurus)} indirim</span> : null}
                      </Link>
                    ) : (
                      <span className="text-muted">-</span>
                    )}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-12 text-center text-muted">Bu sekmede çark sonucu yok.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {rows.length === LIMIT && <p className="text-[13px] text-muted">Son {LIMIT} sonuç gösteriliyor.</p>}
    </div>
  );
}
