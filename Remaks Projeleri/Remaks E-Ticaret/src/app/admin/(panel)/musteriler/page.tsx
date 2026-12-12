import { and, desc, eq, gt, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { Gift, Search, ShoppingBag, UserPlus, Users, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GiftWalletButton } from "@/components/admin/gift-wallet-button";
import { db } from "@/db";
import { customerGroupMembers, customerGroups, customers, orders, walletGifts } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { giftTotals } from "@/lib/gift-lots";
import { formatTry } from "@/lib/money";
import { formatPoints } from "@/lib/points";

export const metadata: Metadata = { title: "Müşteriler" };

const PER_PAGE = 30;
const PAID = sql`${orders.status} in ('paid','preparing','shipped','delivered')`;
const dateOf = (date: Date) => date.toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Istanbul" });
const dateTime = (date: Date) => date.toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const initials = (first: string, last: string, email: string) => (`${first[0] ?? ""}${last[0] ?? ""}`.trim() || email[0] || "?").toLocaleUpperCase("tr");

type View = "liste" | "hediyeler";

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; sayfa?: string; gorunum?: string }> }) {
  await requireAdmin("customers");
  const params = await searchParams;
  const view: View = params.gorunum === "hediyeler" ? "hediyeler" : "liste";
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const page = Math.max(Number.parseInt(String(params.sayfa), 10) || 1, 1);
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const where = q ? or(ilike(customers.email, like), ilike(customers.firstName, like), ilike(customers.lastName, like)) : undefined;
  const monthAgo = new Date(Date.now() - 30 * 86_400_000);

  const [[stats], [giftStats]] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)::int`,
        fresh: sql<number>`count(*) filter (where ${customers.createdAt} >= ${monthAgo})::int`,
        wallet: sql<number>`coalesce(sum(${customers.pointsKurus}), 0)::int`,
      })
      .from(customers),
    db
      .select({
        active: sql<number>`coalesce(sum(${walletGifts.remainingKurus}) filter (where ${walletGifts.expiredAt} is null and ${walletGifts.expiresAt} > now()), 0)::int`,
        given30: sql<number>`coalesce(sum(${walletGifts.amountKurus}) filter (where ${walletGifts.createdAt} >= ${monthAgo}), 0)::int`,
        count30: sql<number>`count(*) filter (where ${walletGifts.createdAt} >= ${monthAgo})::int`,
      })
      .from(walletGifts),
  ]);

  const tabHref = (target: View) => (target === "liste" ? "/admin/musteriler" : "/admin/musteriler?gorunum=hediyeler");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Müşteriler</h1>
          <p className="mt-0.5 text-[15px] text-muted">Üyeler, harcamaları ve RemiPara bakiyeleri. &quot;Hediye ver&quot; ile cüzdana 7 gün geçerli hediye yükle.</p>
        </div>
      </div>

      <section aria-label="Özet" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { Icon: Users, label: "Toplam üye", value: stats.total.toLocaleString("tr-TR"), tone: "bg-[#eef2ff] text-[#4338ca]" },
          { Icon: UserPlus, label: "Son 30 günde katılan", value: stats.fresh.toLocaleString("tr-TR"), tone: "bg-green-50 text-stock" },
          { Icon: Wallet, label: "Cüzdanlardaki RemiPara", value: formatPoints(stats.wallet), tone: "bg-[#fef9c3] text-[#854d0e]" },
          { Icon: Gift, label: `30 günde verilen hediye (${giftStats.count30})`, value: formatPoints(giftStats.given30), tone: "bg-accent-tint text-accent", hint: `Aktif: ${formatPoints(giftStats.active)}` },
        ].map(({ Icon, label, value, tone, hint }) => (
          <div key={label} className="flex items-center gap-3 rounded-[20px] border border-line bg-white p-4">
            <span className={`flex size-11 shrink-0 items-center justify-center rounded-2xl ${tone}`}><Icon aria-hidden className="size-5" /></span>
            <span className="min-w-0">
              <span className="price block truncate font-display text-xl leading-tight font-semibold">{value}</span>
              <span className="block truncate text-[13px] text-muted">{label}{hint ? ` · ${hint}` : ""}</span>
            </span>
          </div>
        ))}
      </section>

      <nav aria-label="Görünüm" className="flex flex-wrap gap-1.5">
        {(
          [
            { key: "liste", label: "Müşteri listesi" },
            { key: "hediyeler", label: "Hediye RemiPara geçmişi" },
          ] as const
        ).map((tab) => (
          <Link key={tab.key} href={tabHref(tab.key)} aria-current={view === tab.key ? "page" : undefined} className={`rounded-full px-4 py-2 text-sm font-medium ${view === tab.key ? "bg-ink text-white" : "border border-line bg-white hover:border-ink"}`}>
            {tab.label}
          </Link>
        ))}
      </nav>

      {view === "liste" ? <CustomerList q={q} page={page} where={where} /> : <GiftHistory />}
    </div>
  );
}

async function CustomerList({ q, page, where }: { q: string; page: number; where: ReturnType<typeof or> | undefined }) {
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(customers).where(where);
  const rows = await db
    .select({
      id: customers.id,
      email: customers.email,
      firstName: customers.firstName,
      lastName: customers.lastName,
      createdAt: customers.createdAt,
      marketing: customers.marketingConsentAt,
      pointsKurus: customers.pointsKurus,
      orderCount: sql<number>`count(${orders.id}) filter (where ${PAID})::int`,
      spent: sql<string>`coalesce(sum(${orders.totalKurus}) filter (where ${PAID}), 0)`,
      lastOrder: sql<Date | null>`max(${orders.createdAt}) filter (where ${PAID})`,
    })
    .from(customers)
    .leftJoin(orders, eq(orders.customerId, customers.id))
    .where(where)
    .groupBy(customers.id)
    .orderBy(desc(customers.createdAt))
    .limit(PER_PAGE)
    .offset((page - 1) * PER_PAGE);
  const ids = rows.map((row) => row.id);
  const [memberships, gifts] = await Promise.all([
    ids.length
      ? db
          .select({ customerId: customerGroupMembers.customerId, name: customerGroups.name })
          .from(customerGroupMembers)
          .innerJoin(customerGroups, eq(customerGroups.id, customerGroupMembers.groupId))
          .where(inArray(customerGroupMembers.customerId, ids))
      : Promise.resolve([]),
    giftTotals(ids),
  ]);
  const pageCount = Math.max(Math.ceil(total / PER_PAGE), 1);
  const href = (target: number) => `/admin/musteriler?${new URLSearchParams({ ...(q ? { q } : {}), sayfa: String(target) })}`;

  return (
    <>
      <form className="flex flex-wrap gap-2" action="/admin/musteriler">
        <label className="relative w-full max-w-sm">
          <span className="sr-only">Müşteri ara</span>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <input name="q" defaultValue={q} placeholder="Ad, soyad veya e-posta ara" className="field pl-9" />
        </label>
        <button type="submit" className="btn btn-ghost">Ara</button>
        {q && <Link href="/admin/musteriler" className="btn btn-ghost">Temizle</Link>}
      </form>

      <div className="overflow-x-auto rounded-[20px] border border-line bg-white">
        <table className="w-full min-w-[920px] text-sm">
          <thead className="border-b border-line bg-paper/60 text-left text-[12px] text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Müşteri</th>
              <th className="px-4 py-3 font-medium">Üyelik</th>
              <th className="px-4 py-3 font-medium">Grup</th>
              <th className="px-4 py-3 text-right font-medium">Sipariş / harcama</th>
              <th className="px-4 py-3 text-right font-medium">RemiPara</th>
              <th className="px-4 py-3 text-right font-medium"><span className="sr-only">İşlem</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => {
              const gift = Math.min(gifts.get(row.id) ?? 0, row.pointsKurus);
              const groupNames = memberships.filter((m) => m.customerId === row.id).map((m) => m.name);
              return (
                <tr key={row.id} className="hover:bg-paper/50">
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-3">
                      <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#1c1917] text-[13px] font-semibold text-[#e0a93b]">{initials(row.firstName, row.lastName, row.email)}</span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{`${row.firstName} ${row.lastName}`.trim() || "İsimsiz"}</span>
                        <span className="block truncate text-[13px] text-muted">{row.email}</span>
                      </span>
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="block">{dateOf(row.createdAt)}</span>
                    <span className={`text-[12px] ${row.marketing ? "text-stock" : "text-muted"}`}>{row.marketing ? "E-posta izni var" : "İzin yok"}</span>
                  </td>
                  <td className="px-4 py-3">
                    {groupNames.length ? (
                      <span className="flex flex-wrap gap-1">{groupNames.map((name) => <span key={name} className="rounded-full bg-paper px-2 py-0.5 text-[12px]">{name}</span>)}</span>
                    ) : (
                      <span className="text-muted">-</span>
                    )}
                  </td>
                  <td className="price px-4 py-3 text-right">
                    <span className="block font-medium">{formatTry(Number(row.spent))}</span>
                    {row.orderCount > 0 ? (
                      <Link href={`/admin/siparisler?sekme=tum&musteri=${encodeURIComponent(row.email)}`} className="inline-flex items-center gap-1 text-[12px] text-accent underline-offset-2 hover:underline">
                        <ShoppingBag aria-hidden className="size-3.5" /> {row.orderCount} sipariş{row.lastOrder ? ` · son ${dateOf(new Date(row.lastOrder))}` : ""}
                      </Link>
                    ) : (
                      <span className="text-[12px] text-muted">Sipariş yok</span>
                    )}
                  </td>
                  <td className="price px-4 py-3 text-right">
                    <span className="block font-medium">{formatPoints(row.pointsKurus)}</span>
                    {gift > 0 && <span className="text-[12px] font-semibold text-[#854d0e]">{formatPoints(gift)} hediye</span>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <GiftWalletButton target="customer" id={row.id} name={`${row.firstName} ${row.lastName}`.trim() || row.email} />
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-muted">{q ? "Bu aramaya uyan müşteri yok." : "Henüz müşteri yok."}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="price flex items-center justify-between gap-3 text-sm">
        <span className="text-muted">{total} müşteri, sayfa {page} / {pageCount}</span>
        <div className="flex gap-2">
          {page > 1 && <Link href={href(page - 1)} className="btn btn-ghost">Önceki</Link>}
          {page < pageCount && <Link href={href(page + 1)} className="btn btn-ghost">Sonraki</Link>}
        </div>
      </div>
    </>
  );
}

/** Kime, ne zaman, ne kadar hediye RemiPara verildi; kalanı ve durumu. */
async function GiftHistory() {
  const rows = await db
    .select({
      gift: walletGifts,
      email: customers.email,
      firstName: customers.firstName,
      lastName: customers.lastName,
    })
    .from(walletGifts)
    .innerJoin(customers, eq(customers.id, walletGifts.customerId))
    .orderBy(desc(walletGifts.id))
    .limit(300);
  const now = Date.now();
  const [active] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(walletGifts)
    .where(and(isNull(walletGifts.expiredAt), gt(walletGifts.expiresAt, new Date()), gt(walletGifts.remainingKurus, 0)));

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Son 300 hediye. Aktif hediye: {active.n}. Hediye 7 gün geçerli; süresi dolunca kalan cüzdandan silinir.</p>
      <div className="overflow-x-auto rounded-[20px] border border-line bg-white">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="border-b border-line bg-paper/60 text-left text-[12px] text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Tarih</th>
              <th className="px-4 py-3 font-medium">Müşteri</th>
              <th className="px-4 py-3 text-right font-medium">Tutar</th>
              <th className="px-4 py-3 text-right font-medium">Kalan</th>
              <th className="px-4 py-3 font-medium">Durum</th>
              <th className="px-4 py-3 font-medium">Kaynak / not</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map(({ gift, email, firstName, lastName }) => {
              const expired = gift.expiredAt !== null || gift.expiresAt.getTime() <= now;
              const used = !expired && gift.remainingKurus === 0;
              const daysLeft = Math.max(Math.ceil((gift.expiresAt.getTime() - now) / 86_400_000), 0);
              return (
                <tr key={gift.id} className="hover:bg-paper/50">
                  <td className="price px-4 py-3 whitespace-nowrap text-muted">{dateTime(gift.createdAt)}</td>
                  <td className="px-4 py-3">
                    <span className="block font-medium">{`${firstName} ${lastName}`.trim() || "Üye"}</span>
                    <span className="text-[13px] text-muted">{email}</span>
                  </td>
                  <td className="price px-4 py-3 text-right font-semibold">{formatPoints(gift.amountKurus)}</td>
                  <td className="price px-4 py-3 text-right">{expired ? <span className="text-muted">-</span> : formatPoints(gift.remainingKurus)}</td>
                  <td className="px-4 py-3">
                    {expired ? (
                      <span className="rounded-full bg-paper px-2.5 py-1 text-xs font-medium text-muted">Süresi doldu</span>
                    ) : used ? (
                      <span className="rounded-full bg-green-50 px-2.5 py-1 text-xs font-medium text-stock">Tamamı kullanıldı</span>
                    ) : (
                      <span className="rounded-full bg-[#fef9c3] px-2.5 py-1 text-xs font-semibold text-[#854d0e]">{daysLeft} gün kaldı</span>
                    )}
                    {gift.source === "admin" && <span className="mt-1 block text-[12px] text-muted">{gift.seenAt ? "Müşteri gördü" : "Henüz görmedi"}</span>}
                  </td>
                  <td className="px-4 py-3">
                    <span className="block">{gift.source === "wheel" ? "Çark ödülü" : `Panel: ${gift.createdBy ?? "-"}`}</span>
                    {gift.message && gift.source === "admin" && <span className="text-[13px] text-muted">“{gift.message}”</span>}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-muted">Henüz hediye RemiPara verilmedi. Müşteri listesinden &quot;Hediye ver&quot; ile başlayabilirsin.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
