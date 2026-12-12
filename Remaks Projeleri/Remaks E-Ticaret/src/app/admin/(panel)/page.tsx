import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CalendarClock, CheckCircle2, MessageCircleQuestion, PackageCheck, PackagePlus, PanelsTopLeft, Percent, Tags, Undo2, Wallet } from "lucide-react";
import Link from "next/link";
import { ProductVisual } from "@/components/product-visual";
import { SalesChart } from "@/components/admin/sales-chart";
import { statusClass } from "@/components/order-view";
import { db } from "@/db";
import { customers, orderItems, orders, products, promotionRedemptions, returnRequests, variants } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { formatTry } from "@/lib/money";
import { can } from "@/lib/permissions";
import { getOrderCounters, startOfIstanbulDay } from "@/lib/orders/admin-query";
import { expireStaleOrders, STATUS_LABEL } from "@/lib/orders/service";

const SOLD = ["paid", "preparing", "shipped", "delivered"] as const;
const RANGES = [7, 30, 90];
const LOW_STOCK = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

const sold = inArray(orders.status, [...SOLD]);

async function periodTotals(from: Date, to: Date) {
  const [row] = await db
    .select({
      revenue: sql<string>`coalesce(sum(${orders.totalKurus}), 0)`,
      count: sql<number>`count(*)::int`,
      discount: sql<string>`coalesce(sum(${orders.discountKurus}), 0)`,
    })
    .from(orders)
    .where(and(sold, gte(orders.paidAt, from), lt(orders.paidAt, to)));
  return { revenue: Number(row.revenue), count: row.count, discount: Number(row.discount) };
}

/** Önceki döneme göre değişim; önceki dönem boşsa oran söylenmez. */
function Change({ now, before }: { now: number; before: number }) {
  if (before === 0) return <span className="text-[13px] text-muted">Önceki dönemde veri yok</span>;
  const percent = Math.round(((now - before) / before) * 100);
  const up = percent >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`flex items-center gap-0.5 text-[13px] font-medium ${up ? "text-stock" : "text-danger"}`}>
      <Icon aria-hidden className="size-4" />
      %{Math.abs(percent)} {up ? "arttı" : "azaldı"}
    </span>
  );
}

function Card({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-[20px] border border-line bg-white p-5 ${className ?? ""}`}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-medium">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ gun?: string; yetki?: string }> }) {
  const admin = await requireAdmin();
  await expireStaleOrders();
  // Ciro yalnızca rapor yetkisi olana görünür; depo bekleyen işlerini görür.
  const seesMoney = can(admin.role, "reports");

  const params = await searchParams;
  const noPermission = params.yetki === "yok";
  const requested = Number(params.gun);
  const range = RANGES.includes(requested) ? requested : 30;

  const today = startOfIstanbulDay();
  const tomorrow = new Date(today.getTime() + DAY_MS);
  const yesterday = new Date(today.getTime() - DAY_MS);
  const from = new Date(tomorrow.getTime() - range * DAY_MS);
  const previousFrom = new Date(from.getTime() - range * DAY_MS);

  const [todayTotals, yesterdayTotals, period, previous, counters] = await Promise.all([
    periodTotals(today, tomorrow),
    periodTotals(yesterday, today),
    periodTotals(from, tomorrow),
    periodTotals(previousFrom, from),
    getOrderCounters(),
  ]);

  const day = sql<string>`to_char(${orders.paidAt} at time zone 'Europe/Istanbul', 'YYYY-MM-DD')`;
  const [daily, topProducts, lowStock, recent, promos, [{ newCustomers }]] = await Promise.all([
    db
      .select({ date: day, revenue: sql<string>`sum(${orders.totalKurus})`, count: sql<number>`count(*)::int` })
      .from(orders)
      .where(and(sold, gte(orders.paidAt, from), lt(orders.paidAt, tomorrow)))
      .groupBy(day),
    db
      .select({
        name: orderItems.productName,
        artKind: sql<string>`min(${orderItems.artKind})`,
        colorHex: sql<string>`min(${orderItems.colorHex})`,
        imagePath: sql<string | null>`min(${orderItems.imagePath})`,
        quantity: sql<number>`sum(${orderItems.quantity})::int`,
        revenue: sql<string>`sum(${orderItems.unitPriceKurus} * ${orderItems.quantity} - ${orderItems.discountKurus})`,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(and(sold, gte(orders.paidAt, from)))
      .groupBy(orderItems.productName)
      .orderBy(sql`sum(${orderItems.unitPriceKurus} * ${orderItems.quantity} - ${orderItems.discountKurus}) desc`)
      .limit(6),
    db
      .select({ id: products.id, name: products.name, sku: variants.sku, colorName: variants.colorName, stock: variants.stock })
      .from(variants)
      .innerJoin(products, and(eq(products.id, variants.productId), eq(products.status, "active")))
      .where(sql`${variants.stock} between 1 and ${LOW_STOCK}`)
      .orderBy(asc(variants.stock), asc(products.name))
      .limit(6),
    db
      .select()
      .from(orders)
      .where(inArray(orders.status, [...SOLD, "cancelled"]))
      .orderBy(desc(orders.createdAt))
      .limit(6),
    db
      .select({
        name: promotionRedemptions.promotionName,
        uses: sql<number>`count(*)::int`,
        total: sql<string>`sum(${promotionRedemptions.discountKurus})`,
      })
      .from(promotionRedemptions)
      .innerJoin(orders, eq(orders.id, promotionRedemptions.orderId))
      .where(and(sold, gte(orders.paidAt, from)))
      .groupBy(promotionRedemptions.promotionName)
      .orderBy(sql`sum(${promotionRedemptions.discountKurus}) desc`)
      .limit(5),
    db.select({ newCustomers: sql<number>`count(*)::int` }).from(customers).where(gte(customers.createdAt, from)),
  ]);

  const dailyByDate = new Map(daily.map((row) => [row.date, row]));
  const points = Array.from({ length: range }, (_, index) => {
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(from.getTime() + index * DAY_MS + DAY_MS / 2));
    const row = dailyByDate.get(date);
    return { date, revenueKurus: Number(row?.revenue ?? 0), orders: row?.count ?? 0 };
  });

  const average = period.count ? Math.round(period.revenue / period.count) : 0;
  const previousAverage = previous.count ? Math.round(previous.revenue / previous.count) : 0;
  const newOrders = counters.byStatus.get("paid") ?? 0;
  const preparing = counters.byStatus.get("preparing") ?? 0;
  const [{ pendingReturns }] = await db
    .select({ pendingReturns: sql<number>`count(*)::int` })
    .from(returnRequests)
    .where(inArray(returnRequests.status, ["requested", "received"]));

  const todo = [
    { label: "İşleme alınacak", value: newOrders, href: "/admin/siparisler?sekme=yeni", Icon: Wallet, alert: false },
    { label: "Kargoya verilecek", value: preparing, href: "/admin/siparisler?sekme=hazirlanan", Icon: PackageCheck, alert: false },
    { label: "Bugün kargolanmalı", value: counters.dueToday, href: "/admin/siparisler?sekme=tum&sure=bugun", Icon: CalendarClock, alert: false },
    { label: "Geciken", value: counters.late, href: "/admin/siparisler?sekme=tum&sure=geciken", Icon: AlertTriangle, alert: counters.late > 0 },
    { label: "İade bekleyen", value: pendingReturns, href: "/admin/iadeler", Icon: Undo2, alert: false },
  ];

  // Yetkiye göre en sık yapılan işler: personel nereden başlayacağını aramasın.
  const quickActions = [
    { label: "Siparişleri hazırla", href: "/admin/siparisler?sekme=yeni", Icon: PackageCheck, permission: "orders" as const },
    { label: "Yeni ürün ekle", href: "/admin/urunler/yeni", Icon: PackagePlus, permission: "products" as const },
    { label: "Fiyat ve stok güncelle", href: "/admin/urunler", Icon: Tags, permission: "products" as const },
    { label: "Kampanya oluştur", href: "/admin/kampanyalar/yeni", Icon: Percent, permission: "promotions" as const },
    { label: "Soruları cevapla", href: "/admin/soru-yorum", Icon: MessageCircleQuestion, permission: "content" as const },
    { label: "Vitrini düzenle", href: "/admin/vitrin", Icon: PanelsTopLeft, permission: "settings" as const },
  ].filter((action) => can(admin.role, action.permission));

  return (
    <div className="space-y-5">
      {noPermission && <p role="alert" className="rounded-2xl bg-accent-tint p-3 text-sm font-medium">Bu sayfa için yetkin yok. Gerekiyorsa işletme sahibinden iste.</p>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Merhaba {admin.name.split(" ")[0]}</h1>
          <p className="mt-0.5 text-[15px] text-muted">
            {new Intl.DateTimeFormat("tr-TR", { dateStyle: "full", timeZone: "Europe/Istanbul" }).format(new Date())}.{" "}
            {todo.some((item) => item.value > 0) ? "Bekleyen işlerin aşağıda." : "Bekleyen iş yok, her şey yolunda."}
          </p>
        </div>
        <nav aria-label="Dönem" className="flex rounded-full border border-line bg-white p-1">
          {RANGES.map((value) => (
            <Link
              key={value}
              href={`/admin?gun=${value}`}
              aria-current={value === range ? "page" : undefined}
              className={`rounded-full px-3.5 py-1.5 text-sm ${value === range ? "bg-brand font-medium text-white" : "hover:bg-paper"}`}
            >
              {value} gün
            </Link>
          ))}
        </nav>
      </div>

      <section aria-label="Bekleyen işler" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {todo.map(({ label, value, href, Icon, alert }) => (
          <Link
            key={label}
            href={href}
            className={`group flex items-center gap-3 rounded-[20px] border p-4 transition-all hover:-translate-y-0.5 hover:shadow-lg hover:shadow-black/5 ${
              alert ? "border-danger bg-red-50 text-danger" : value > 0 ? "border-line bg-white hover:border-ink" : "border-line bg-white/60 text-ink/60"
            }`}
          >
            <span className={`flex size-11 shrink-0 items-center justify-center rounded-2xl ${alert ? "bg-white" : value > 0 ? "bg-accent-tint text-accent" : "bg-paper text-muted"}`}>
              {value === 0 && !alert ? <CheckCircle2 aria-hidden className="size-5" /> : <Icon aria-hidden className="size-5" />}
            </span>
            <span>
              <span className="price block font-display text-2xl leading-none font-semibold">{value}</span>
              <span className="text-[13px]">{label}</span>
            </span>
          </Link>
        ))}
      </section>

      {quickActions.length > 0 && (
        <section aria-label="Hızlı işlemler" className="flex flex-wrap gap-2">
          {quickActions.map(({ label, href, Icon }) => (
            <Link key={href} href={href} className="flex min-h-11 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-medium transition-colors hover:border-ink">
              <Icon aria-hidden className="size-4 text-accent" />
              {label}
            </Link>
          ))}
        </section>
      )}

      {seesMoney && (
      <>
      <section aria-label="Satış özeti" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-[20px] bg-brand p-5 text-white">
          <p className="text-sm text-white/75">Bugünkü satış</p>
          <p className="price mt-1 font-display text-3xl font-semibold">{formatTry(todayTotals.revenue)}</p>
          <p className="price mt-1 text-[13px] text-white/75">{todayTotals.count} sipariş, dün {formatTry(yesterdayTotals.revenue)}</p>
        </div>
        <div className="rounded-[20px] border border-line bg-white p-5">
          <p className="text-sm text-muted">Son {range} gün ciro</p>
          <p className="price mt-1 font-display text-3xl font-semibold">{formatTry(period.revenue)}</p>
          <Change now={period.revenue} before={previous.revenue} />
        </div>
        <div className="rounded-[20px] border border-line bg-white p-5">
          <p className="text-sm text-muted">Son {range} gün sipariş</p>
          <p className="price mt-1 font-display text-3xl font-semibold">{period.count}</p>
          <Change now={period.count} before={previous.count} />
        </div>
        <div className="rounded-[20px] border border-line bg-white p-5">
          <p className="text-sm text-muted">Ortalama sepet</p>
          <p className="price mt-1 font-display text-3xl font-semibold">{formatTry(average)}</p>
          <Change now={average} before={previousAverage} />
        </div>
      </section>

      <Card title={`Günlük ciro, son ${range} gün`}>
        <SalesChart points={points} />
      </Card>
      </>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-2">
        {seesMoney && (
        <Card title="En çok kazandıranlar" action={<Link href="/admin/urunler" className="text-sm underline">Ürünler</Link>}>
          {topProducts.length === 0 ? (
            <p className="text-sm text-muted">Bu dönemde satış yok.</p>
          ) : (
            <ol className="divide-y divide-line">
              {topProducts.map((product) => (
                <li key={product.name} className="flex items-center gap-3 py-2">
                  <span className="size-12 shrink-0 rounded-lg bg-paper p-1">
                    <ProductVisual
                      images={product.imagePath ? [{ path: product.imagePath, colorName: null }] : []}
                      colorName={null}
                      kind={product.artKind}
                      colorHex={product.colorHex}
                      thumbnail
                      className="size-full"
                    />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{product.name}</span>
                  <span className="price shrink-0 text-right text-sm">
                    <span className="block font-medium">{formatTry(Number(product.revenue))}</span>
                    <span className="text-[13px] text-muted">{product.quantity} adet</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>
        )}

        <Card title="Son siparişler" action={<Link href="/admin/siparisler?sekme=tum" className="text-sm underline">Tümü</Link>}>
          {recent.length === 0 ? (
            <p className="text-sm text-muted">Henüz sipariş yok.</p>
          ) : (
            <ul className="divide-y divide-line">
              {recent.map((order) => (
                <li key={order.id}>
                  <Link href={`/admin/siparisler/${order.id}`} className="flex items-center gap-3 py-2 hover:bg-paper">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{order.fullName}</span>
                      <span className="price text-[13px] text-muted">{order.number}</span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${statusClass(order.status)}`}>{STATUS_LABEL[order.status]}</span>
                    <span className="price w-24 shrink-0 text-right text-sm font-medium">{formatTry(order.totalKurus)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={`Stoğu azalanlar (en fazla ${LOW_STOCK} adet)`}>
          {lowStock.length === 0 ? (
            <p className="text-sm text-muted">Stoğu azalan ürün yok.</p>
          ) : (
            <ul className="divide-y divide-line">
              {lowStock.map((row) => (
                <li key={row.sku} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <Link href={`/admin/urunler/${row.id}`} className="min-w-0 truncate font-medium hover:underline">{row.name}, {row.colorName}</Link>
                  <span className="price shrink-0 font-semibold text-made">{row.stock} adet</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {seesMoney && (
        <Card title="Kampanya etkisi" action={<Link href="/admin/kampanyalar" className="text-sm underline">Kampanyalar</Link>}>
          <p className="price mb-2 text-sm text-muted">
            Son {range} günde {formatTry(period.discount)} indirim verildi, {newCustomers} yeni üye geldi.
          </p>
          {promos.length === 0 ? (
            <p className="text-sm text-muted">Bu dönemde kampanya kullanılmadı.</p>
          ) : (
            <ul className="divide-y divide-line">
              {promos.map((promo) => (
                <li key={promo.name} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 truncate font-medium">{promo.name}</span>
                  <span className="price shrink-0 text-right">
                    <span className="block">{formatTry(Number(promo.total))}</span>
                    <span className="text-[13px] text-muted">{promo.uses} sipariş</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        )}
      </div>
    </div>
  );
}
