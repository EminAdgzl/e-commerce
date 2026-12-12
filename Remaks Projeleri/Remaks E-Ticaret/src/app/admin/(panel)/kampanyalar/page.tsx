import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { ArrowRight, CalendarRange, Dices, Pencil, Plus, Power, Sparkles, Ticket, Truck, Zap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DeletePromotionButton } from "@/components/admin/delete-promotion-button";
import { togglePromotion } from "../../promotion-actions";
import { db } from "@/db";
import { coupons, promotionRedemptions, promotions, wheelSpins } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { formatTry } from "@/lib/money";

export const metadata: Metadata = { title: "Kampanyalar" };

const DAY_MS = 24 * 60 * 60 * 1000;

function describePromotion(p: { discountType: string; value: number; buyQuantity: number; getQuantity: number; maxDiscountKurus: number | null }) {
  if (p.discountType === "percent") return `%${p.value} indirim${p.maxDiscountKurus ? `, en fazla ${formatTry(p.maxDiscountKurus)}` : ""}`;
  if (p.discountType === "fixed") return `${formatTry(p.value)} indirim`;
  if (p.discountType === "free_shipping") return "Ücretsiz kargo";
  if (p.discountType === "gift") return "Hediye ürün";
  if (p.discountType === "bundle") return `Takımı tamamla: sette %${p.value} indirim`;
  return `${p.buyQuantity + p.getQuantity} al ${p.buyQuantity} öde${p.value < 100 ? ` (%${p.value})` : ""}`;
}

type Status = "yayinda" | "planli" | "bitti" | "kapali";

function statusOf(p: { isActive: boolean; startsAt: Date | null; endsAt: Date | null }, now: number): Status {
  if (!p.isActive) return "kapali";
  if (p.endsAt && p.endsAt.getTime() <= now) return "bitti";
  if (p.startsAt && p.startsAt.getTime() > now) return "planli";
  return "yayinda";
}

const STATUS: Record<Status, { label: string; className: string }> = {
  yayinda: { label: "Yayında", className: "bg-green-50 text-stock" },
  planli: { label: "Planlandı", className: "bg-accent-tint text-made" },
  bitti: { label: "Bitti", className: "bg-paper text-muted" },
  kapali: { label: "Kapalı", className: "bg-paper text-muted" },
};

const TABS: { key: "tum" | Status; label: string }[] = [
  { key: "tum", label: "Tümü" },
  { key: "yayinda", label: "Yayında" },
  { key: "planli", label: "Planlanan" },
  { key: "bitti", label: "Biten" },
  { key: "kapali", label: "Kapalı" },
];

const day = (date: Date) => date.toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Istanbul" });

function period(p: { startsAt: Date | null; endsAt: Date | null }) {
  if (!p.startsAt && !p.endsAt) return "Süresiz";
  if (p.startsAt && p.endsAt) return `${day(p.startsAt)} – ${day(p.endsAt)}`;
  return p.endsAt ? `${day(p.endsAt)} tarihine kadar` : `${day(p.startsAt as Date)} itibarıyla`;
}

// Çarkın her çevirmede ürettiği kişiye özel kampanyalar bu listeye girmez; "Çark sonuçları" sayfasındadır.
const isWheelPromotion = sql`exists(select 1 from ${wheelSpins} join ${coupons} on ${coupons.id} = ${wheelSpins.couponId} where ${coupons.promotionId} = ${promotions.id})`;

export default async function PromotionsPage({ searchParams }: { searchParams: Promise<{ durum?: string }> }) {
  await requireAdmin("promotions");
  const params = await searchParams;
  const tab = TABS.find((item) => item.key === params.durum)?.key ?? "tum";
  const now = Date.now();

  const rows = await db
    .select({
      promotion: promotions,
      uses: sql<number>`count(${promotionRedemptions.id})::int`,
      total: sql<string>`coalesce(sum(${promotionRedemptions.discountKurus}), 0)`,
    })
    .from(promotions)
    .leftJoin(promotionRedemptions, eq(promotionRedemptions.promotionId, promotions.id))
    .where(sql`not ${isWheelPromotion}`)
    .groupBy(promotions.id)
    .orderBy(desc(promotions.createdAt), desc(promotions.id));

  const ids = rows.map((row) => row.promotion.id);
  const [codes, [wheel]] = await Promise.all([
    ids.length
      ? db.select({ promotionId: coupons.promotionId, code: coupons.code }).from(coupons).where(inArray(coupons.promotionId, ids)).orderBy(coupons.id)
      : Promise.resolve([] as { promotionId: number; code: string }[]),
    db
      .select({ today: sql<number>`count(*)::int` })
      .from(wheelSpins)
      .where(and(gte(wheelSpins.createdAt, new Date(now - DAY_MS)))),
  ]);
  const codesOf = new Map<number, string[]>();
  for (const { promotionId, code } of codes) codesOf.set(promotionId, [...(codesOf.get(promotionId) ?? []), code]);

  const withStatus = rows.map((row) => ({ ...row, status: statusOf(row.promotion, now) }));
  const counts = Object.fromEntries(TABS.map((item) => [item.key, item.key === "tum" ? withStatus.length : withStatus.filter((row) => row.status === item.key).length]));
  const shown = tab === "tum" ? withStatus : withStatus.filter((row) => row.status === tab);
  const discountGiven = withStatus.reduce((sum, row) => sum + Number(row.total), 0);

  const summary = [
    { label: "Yayında", value: String(counts.yayinda), Icon: Zap },
    { label: "Planlanan", value: String(counts.planli), Icon: CalendarRange },
    { label: "Toplam kullanım", value: String(withStatus.reduce((sum, row) => sum + row.uses, 0)), Icon: Ticket },
    { label: "Toplam verilen indirim", value: formatTry(discountGiven), Icon: Sparkles },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Kampanyalar ve kuponlar</h1>
          <p className="mt-0.5 text-[15px] text-muted">Açtığın kampanyalar. Çarktan çıkan kişiye özel kodlar ayrı sayfada.</p>
        </div>
        <Link href="/admin/kampanyalar/yeni" className="btn btn-primary min-h-11"><Plus aria-hidden className="size-4" /> Yeni kampanya</Link>
      </div>

      <section aria-label="Özet" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {summary.map(({ label, value, Icon }) => (
          <div key={label} className="flex items-center gap-3 rounded-[20px] border border-line bg-white p-4">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent-tint text-accent"><Icon aria-hidden className="size-5" /></span>
            <span>
              <span className="price block font-display text-2xl leading-none font-semibold">{value}</span>
              <span className="text-[13px] text-muted">{label}</span>
            </span>
          </div>
        ))}
      </section>

      <Link href="/admin/kampanyalar/cark" className="group flex items-center gap-4 rounded-[20px] bg-[#1c1917] p-4 text-white transition-transform hover:-translate-y-0.5 md:p-5">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-[#e0a93b]"><Dices aria-hidden className="size-6" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Çark sonuçları</span>
          <span className="block text-[14px] text-white/70">Kim çevirdi, ne çıktı, kodunu kullandı mı. Son 24 saatte {wheel?.today ?? 0} çevirme.</span>
        </span>
        <ArrowRight aria-hidden className="size-5 shrink-0 text-[#e0a93b] transition-transform group-hover:translate-x-1" />
      </Link>

      <nav aria-label="Durum" className="flex flex-wrap gap-1.5">
        {TABS.map((item) => (
          <Link
            key={item.key}
            href={item.key === "tum" ? "/admin/kampanyalar" : `/admin/kampanyalar?durum=${item.key}`}
            aria-current={item.key === tab ? "page" : undefined}
            className={`flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium ${item.key === tab ? "bg-ink text-white" : "border border-line bg-white hover:border-ink"}`}
          >
            {item.label}
            <span className={`price rounded-full px-1.5 text-xs ${item.key === tab ? "bg-white/20" : "bg-paper text-muted"}`}>{counts[item.key]}</span>
          </Link>
        ))}
      </nav>

      {shown.length === 0 ? (
        <div className="rounded-[20px] border border-dashed border-line bg-white p-10 text-center">
          <p className="font-medium">{withStatus.length === 0 ? "Henüz kampanya açmadın." : "Bu sekmede kampanya yok."}</p>
          <p className="mt-1 text-sm text-muted">Yüzde indirim, kargo bedava veya &quot;3 al 2 öde&quot; gibi bir kampanya kurabilirsin.</p>
          <Link href="/admin/kampanyalar/yeni" className="btn btn-primary mt-4 min-h-11"><Plus aria-hidden className="size-4" /> İlk kampanyayı oluştur</Link>
        </div>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
          {shown.map(({ promotion, uses, total, status }) => {
            const list = codesOf.get(promotion.id) ?? [];
            const TypeIcon = promotion.discountType === "free_shipping" ? Truck : promotion.kind === "coupon" ? Ticket : Zap;
            return (
              <li key={promotion.id} className={`flex flex-col rounded-[20px] border bg-white p-5 ${status === "yayinda" ? "border-line" : "border-line/70 opacity-90"}`}>
                <div className="flex items-start justify-between gap-3">
                  <span className="flex min-w-0 items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-paper text-accent"><TypeIcon aria-hidden className="size-5" /></span>
                    <span className="min-w-0">
                      <Link href={`/admin/kampanyalar/${promotion.id}`} className="block font-semibold leading-snug hover:underline">{promotion.name}</Link>
                      <span className="text-[13px] text-muted">{promotion.kind === "coupon" ? "Kuponla" : "Otomatik, sepete kendiliğinden"} · {period(promotion)}</span>
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS[status].className}`}>{STATUS[status].label}</span>
                </div>

                <p className="mt-3 font-display text-xl font-semibold">{describePromotion(promotion)}</p>
                {promotion.minCartKurus ? <p className="text-[13px] text-muted">Sepet en az {formatTry(promotion.minCartKurus)}</p> : null}

                {list.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {list.slice(0, 4).map((code) => (
                      <span key={code} className="price rounded-lg border border-dashed border-accent/50 bg-accent-tint px-2 py-1 text-xs font-semibold text-made">{code}</span>
                    ))}
                    {list.length > 4 && <span className="rounded-lg bg-paper px-2 py-1 text-xs text-muted">+{list.length - 4} kod</span>}
                  </div>
                )}

                <div className="mt-4 grid grid-cols-2 gap-2 rounded-2xl bg-paper p-3 text-sm">
                  <span>
                    <span className="block text-[12px] text-muted">Kullanım</span>
                    <span className="price font-semibold">{uses} sipariş</span>
                  </span>
                  <span>
                    <span className="block text-[12px] text-muted">Verilen indirim</span>
                    <span className="price font-semibold">{formatTry(Number(total))}</span>
                  </span>
                </div>

                <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                  <Link href={`/admin/kampanyalar/${promotion.id}`} className="btn btn-ghost !min-h-10"><Pencil aria-hidden className="size-4" /> Düzenle</Link>
                  <form action={togglePromotion}>
                    <input type="hidden" name="id" value={promotion.id} />
                    <input type="hidden" name="active" value={promotion.isActive ? "0" : "1"} />
                    <button type="submit" className="btn btn-ghost !min-h-10"><Power aria-hidden className="size-4" /> {promotion.isActive ? "Kapat" : "Aç"}</button>
                  </form>
                  <span className="ml-auto text-sm"><DeletePromotionButton id={promotion.id} name={promotion.name} /></span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
