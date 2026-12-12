import { asc, inArray, sql } from "drizzle-orm";
import { MobileFilters } from "@/components/admin/mobile-filters";
import { AlertTriangle, CalendarClock, Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { OrderTable } from "@/components/admin/order-table";
import { db } from "@/db";
import { orderItems, orders } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { getOrderCounters, ORDER_TABS, parseOrderSearch, type OrderSearch } from "@/lib/orders/admin-query";
import { expireStaleOrders, STATUS_LABEL } from "@/lib/orders/service";
import { RETURN_STATUS_LABEL, returnStatusByOrder } from "@/lib/returns/service";
import { getSiteSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Siparişler" };

const FILTERS = [
  { name: "musteri", label: "Müşteri", hint: "Ad, e-posta veya telefon" },
  { name: "no", label: "Sipariş no", hint: "RMK-..." },
  { name: "urun", label: "Ürün", hint: "Ad, stok kodu veya barkod" },
  { name: "takip", label: "Kargo takip no", hint: "Takip numarası" },
];

export default async function OrdersPage({ searchParams }: { searchParams: Promise<OrderSearch> }) {
  await requireAdmin("orders");
  await expireStaleOrders();

  const params = await searchParams;
  const { tab, where, orderBy, sort, perPage, page } = parseOrderSearch(params);
  const value = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");

  const [counters, [{ total }], rows] = await Promise.all([
    getOrderCounters(),
    db.select({ total: sql<number>`count(*)::int` }).from(orders).where(where),
    db.select().from(orders).where(where).orderBy(...orderBy).limit(perPage).offset((page - 1) * perPage),
  ]);

  // Sipariş başına ayrı sorgu atılmaz: kalemler tek seferde gelir.
  const items = rows.length
    ? await db.select().from(orderItems).where(inArray(orderItems.orderId, rows.map((o) => o.id))).orderBy(asc(orderItems.id))
    : [];

  const returnStatuses = await returnStatusByOrder(rows.map((o) => o.id));
  const site = await getSiteSettings();
  const pageCount = Math.max(Math.ceil(total / perPage), 1);
  const queryWith = (changes: Record<string, string>) => {
    const search = new URLSearchParams();
    for (const [key, raw] of Object.entries(params)) {
      if (typeof raw === "string" && raw && key !== "sayfa") search.set(key, raw);
    }
    search.set("sekme", tab.key);
    for (const [key, val] of Object.entries(changes)) {
      if (val) search.set(key, val);
      else search.delete(key);
    }
    return search.toString();
  };
  const tabCount = (statuses: string[]) => statuses.reduce((sum, status) => sum + (counters.byStatus.get(status) ?? 0), 0);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">Siparişler</h1>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/siparisler?sekme=tum&sure=geciken"
            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${counters.late ? "border-danger bg-red-50 text-danger" : "border-line bg-white text-muted"}`}
          >
            <AlertTriangle aria-hidden className="size-4" />
            Geciken: <span className="price font-semibold">{counters.late}</span>
          </Link>
          <Link href="/admin/siparisler?sekme=tum&sure=bugun" className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm">
            <CalendarClock aria-hidden className="size-4 text-muted" />
            Bugün kargolanmalı: <span className="price font-semibold">{counters.dueToday}</span>
          </Link>
        </div>
      </div>

      <nav aria-label="Sipariş durumları" className="mt-4 flex overflow-x-auto rounded-t-[20px] border border-b-0 border-line bg-white">
        {ORDER_TABS.map((item) => {
          const active = item.key === tab.key;
          return (
            <Link
              key={item.key}
              href={`/admin/siparisler?sekme=${item.key}`}
              aria-current={active ? "page" : undefined}
              className={`shrink-0 border-b-2 px-4 py-2.5 text-center text-sm ${active ? "border-accent font-medium text-accent" : "border-transparent hover:bg-paper"}`}
            >
              {item.label}
              <span className="price block text-[13px] text-muted">{tabCount(item.statuses)}</span>
            </Link>
          );
        })}
      </nav>

      <MobileFilters active={["musteri", "no", "urun", "takip", "bas", "bit"].filter((key) => value(key)).length}>
        <form action="/admin/siparisler" className="grid items-end gap-2 rounded-b-[20px] max-md:rounded-[20px] border border-line bg-white p-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-[repeat(6,minmax(0,1fr))_auto]">
        <input type="hidden" name="sekme" value={tab.key} />
        {FILTERS.map((filter) => (
          <label key={filter.name} className="min-w-0 text-[12px] font-medium text-muted">
            {filter.label}
            <input name={filter.name} defaultValue={value(filter.name)} placeholder={filter.hint} className="field mt-0.5 !min-h-10 !text-[13px]" />
          </label>
        ))}
        <label className="min-w-0 text-[12px] font-medium text-muted">
          Başlangıç tarihi
          <input type="date" name="bas" defaultValue={value("bas")} className="field mt-0.5 !min-h-10 !text-[13px]" />
        </label>
        <label className="min-w-0 text-[12px] font-medium text-muted">
          Bitiş tarihi
          <input type="date" name="bit" defaultValue={value("bit")} className="field mt-0.5 !min-h-10 !text-[13px]" />
        </label>
        <div className="flex gap-2 sm:col-span-2 lg:col-span-3 lg:justify-end 2xl:col-span-1">
          <Link href={`/admin/siparisler?sekme=${tab.key}`} className="btn btn-ghost !min-h-10 !py-1 !text-[13px]">Temizle</Link>
          <button type="submit" className="btn btn-primary !min-h-10 !py-1 !text-[13px]">Filtrele</button>
        </div>
      </form>
      </MobileFilters>

      <form action="/admin/siparisler" className="mt-4 mb-1 flex flex-wrap items-center justify-between gap-3">
        {Object.entries(params).map(([key, raw]) =>
          typeof raw === "string" && !["sirala", "adet", "sayfa"].includes(key) ? <input key={key} type="hidden" name={key} value={raw} /> : null,
        )}
        <p className="price text-sm text-muted">{total} sipariş</p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="flex items-center gap-2">
            Sırala
            <AutoSubmitSelect
              name="sirala"
              defaultValue={sort}
              options={[
                { value: "yeni", label: "Yeniden eskiye" },
                { value: "eski", label: "Eskiden yeniye" },
                { value: "son-tarih", label: "Kargo tarihi yakın olan" },
              ]}
            />
          </label>
          <label className="flex items-center gap-2">
            Sayfada
            <AutoSubmitSelect
              name="adet"
              defaultValue={String(perPage)}
              options={[{ value: "20", label: "20" }, { value: "50", label: "50" }, { value: "100", label: "100" }]}
            />
          </label>
          <a href={`/admin/siparisler/disa-aktar?${queryWith({})}`} className="btn btn-ghost !min-h-11 !text-[13px]">
            <Download aria-hidden className="size-4" /> Excel ile indir
          </a>
        </div>
      </form>

      <OrderTable
        now={Date.now()}
        carriers={site.carriers.map((c) => c.name)}
        orders={rows.map((order) => ({
          id: order.id,
          number: order.number,
          createdAt: order.createdAt.toISOString(),
          shipBy: order.shipBy?.toISOString() ?? null,
          status: order.status,
          statusLabel: STATUS_LABEL[order.status],
          returnLabel: returnStatuses.has(order.id) ? RETURN_STATUS_LABEL[returnStatuses.get(order.id)!] : null,
          fullName: order.fullName,
          email: order.email,
          phone: order.phone,
          city: order.city,
          district: order.district,
          isMember: order.customerId !== null,
          note: order.note,
          subtotalKurus: order.subtotalKurus,
          discountKurus: order.discountKurus,
          shippingKurus: order.shippingKurus,
          totalKurus: order.totalKurus,
          couponCode: order.couponCode,
          carrier: order.carrier,
          trackingNumber: order.trackingNumber,
          paymentMethod: order.paymentMethod,
          billingType: order.billingType,
          billingName: order.billingName,
          billingTaxOffice: order.billingTaxOffice,
          billingTaxNumber: order.billingTaxNumber,
          invoiceNumber: order.invoiceNumber,
          items: items
            .filter((item) => item.orderId === order.id)
            .map((item) => ({
              id: item.id,
              name: item.productName,
              sku: item.sku,
              barcode: item.barcode,
              colorName: item.colorName,
              colorHex: item.colorHex,
              sizeLabel: item.sizeLabel,
              artKind: item.artKind,
              imagePath: item.imagePath,
              quantity: item.quantity,
              fromStock: item.fromStock,
              toProduce: item.toProduce,
              unitPriceKurus: item.unitPriceKurus,
            })),
        }))}
      />

      <div className="price mt-4 flex items-center justify-between gap-3 text-sm">
        <span className="text-muted">Sayfa {page} / {pageCount}</span>
        <div className="flex gap-2">
          {page > 1 && <Link href={`/admin/siparisler?${queryWith({ sayfa: String(page - 1) })}`} className="btn btn-ghost">Önceki</Link>}
          {page < pageCount && <Link href={`/admin/siparisler?${queryWith({ sayfa: String(page + 1) })}`} className="btn btn-ghost">Sonraki</Link>}
        </div>
      </div>
    </>
  );
}
