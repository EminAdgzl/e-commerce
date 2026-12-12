import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ReturnActions } from "@/components/admin/return-actions";
import { ProductVisual } from "@/components/product-visual";
import { db } from "@/db";
import { orderItems, orders, returnItems, returnRequests } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { formatTry } from "@/lib/money";
import { refundableProvider } from "@/lib/returns/refund";
import { RETURN_REASON_LABEL, RETURN_STATUS_LABEL } from "@/lib/returns/service";

export const metadata: Metadata = { title: "İadeler" };

const TABS = [
  { key: "requested", label: "Onay bekleyen" },
  { key: "approved", label: "Ürün beklenen" },
  { key: "received", label: "Para iadesi bekleyen" },
  { key: "refunded", label: "Tamamlanan" },
  { key: "rejected", label: "Reddedilen" },
] as const;

const PER_PAGE = 30;

export default async function ReturnsPage({ searchParams }: { searchParams: Promise<{ sekme?: string; sayfa?: string }> }) {
  await requireAdmin("returns");
  const params = await searchParams;
  const tab = TABS.find((t) => t.key === params.sekme) ?? TABS[0];
  const page = Math.max(Number.parseInt(String(params.sayfa), 10) || 1, 1);

  const counts = await db.select({ status: returnRequests.status, count: sql<number>`count(*)::int` }).from(returnRequests).groupBy(returnRequests.status);
  const countOf = new Map<string, number>(counts.map((row) => [row.status, row.count]));

  const rows = await db
    .select({ request: returnRequests, order: orders })
    .from(returnRequests)
    .innerJoin(orders, eq(orders.id, returnRequests.orderId))
    .where(eq(returnRequests.status, tab.key))
    .orderBy(tab.key === "requested" ? asc(returnRequests.createdAt) : desc(returnRequests.updatedAt))
    .limit(PER_PAGE)
    .offset((page - 1) * PER_PAGE);

  const items = rows.length
    ? await db
        .select({ returnId: returnItems.returnId, quantity: returnItems.quantity, item: orderItems })
        .from(returnItems)
        .innerJoin(orderItems, eq(orderItems.id, returnItems.orderItemId))
        .where(inArray(returnItems.returnId, rows.map((r) => r.request.id)))
    : [];
  const onlineRefundable = new Set<number>();
  if (tab.key === "received") {
    for (const { order } of rows) {
      if (await refundableProvider(order.id)) onlineRefundable.add(order.id);
    }
  }
  const pageCount = Math.max(Math.ceil((countOf.get(tab.key) ?? 0) / PER_PAGE), 1);

  return (
    <>
      <h1 className="font-display text-3xl font-semibold">İadeler</h1>
      <nav aria-label="İade durumları" className="mt-4 flex overflow-x-auto rounded-t-[20px] border border-b-0 border-line bg-white [scrollbar-width:none]">
        {TABS.map((item) => {
          const active = item.key === tab.key;
          return (
            <Link
              key={item.key}
              href={`/admin/iadeler?sekme=${item.key}`}
              aria-current={active ? "page" : undefined}
              className={`shrink-0 border-b-2 px-4 py-2.5 text-center text-sm ${active ? "border-accent font-medium text-accent" : "border-transparent hover:bg-paper"}`}
            >
              {item.label}
              <span className="price block text-[13px] text-muted">{countOf.get(item.key) ?? 0}</span>
            </Link>
          );
        })}
      </nav>

      <div className="overflow-x-auto rounded-b-[20px] border border-line bg-white">
        <table className="w-full min-w-[1000px] text-[13px]">
          <thead className="border-b border-line bg-paper text-left text-muted">
            <tr>
              <th className="w-[190px] px-3 py-2.5 font-medium">İade</th>
              <th className="w-[180px] px-3 py-2.5 font-medium">Müşteri</th>
              <th className="px-3 py-2.5 font-medium">Ürünler</th>
              <th className="w-[210px] px-3 py-2.5 font-medium">Neden</th>
              <th className="w-[120px] px-3 py-2.5 font-medium">Tutar</th>
              <th className="w-[230px] px-3 py-2.5 font-medium">İşlem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line align-top">
            {rows.map(({ request, order }) => (
              <tr key={request.id}>
                <td className="px-3 py-3">
                  <p className="price font-medium">{request.number}</p>
                  <p className="text-muted">{request.createdAt.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" })}</p>
                  <Link href={`/admin/siparisler/${order.id}`} className="price underline">{order.number}</Link>
                  <p className="mt-1 text-muted">{RETURN_STATUS_LABEL[request.status]}</p>
                </td>
                <td className="px-3 py-3">
                  <p className="font-medium">{order.fullName}</p>
                  <p className="text-muted">{order.email}</p>
                  <p className="price text-muted">{order.phone}</p>
                </td>
                <td className="px-3 py-3">
                  <ul className="space-y-2">
                    {items.filter((i) => i.returnId === request.id).map(({ item, quantity }) => (
                      <li key={item.id} className="flex gap-2">
                        <span className="size-12 shrink-0 rounded-lg bg-paper p-1">
                          <ProductVisual images={item.imagePath ? [{ path: item.imagePath, colorName: null }] : []} colorName={null} kind={item.artKind} colorHex={item.colorHex} thumbnail className="size-full" />
                        </span>
                        <span>
                          <span className="block font-medium">{quantity} x {item.productName}</span>
                          <span className="text-muted">{item.colorName}{item.sizeLabel && `, ${item.sizeLabel} cm`}, {item.sku}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </td>
                <td className="px-3 py-3">
                  <p className="font-medium">{RETURN_REASON_LABEL[request.reason]}</p>
                  {request.note && <p className="mt-1">{request.note}</p>}
                  {request.adminNote && <p className="mt-1 text-muted">Not: {request.adminNote}</p>}
                  {request.restockedAt && <p className="mt-1 text-stock">Stoğa eklendi</p>}
                </td>
                <td className="price px-3 py-3 font-medium">{formatTry(request.refundKurus ?? request.proposedRefundKurus)}</td>
                <td className="px-3 py-3">
                  <ReturnActions key={request.status} id={request.id} status={request.status} proposedKurus={request.proposedRefundKurus} canRefundOnline={onlineRefundable.has(order.id)} />
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="px-4 py-14 text-center text-muted">Bu sekmede iade talebi yok.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="price mt-4 flex items-center justify-between gap-3 text-sm">
        <span className="text-muted">Sayfa {page} / {pageCount}</span>
        <div className="flex gap-2">
          {page > 1 && <Link href={`/admin/iadeler?sekme=${tab.key}&sayfa=${page - 1}`} className="btn btn-ghost">Önceki</Link>}
          {page < pageCount && <Link href={`/admin/iadeler?sekme=${tab.key}&sayfa=${page + 1}`} className="btn btn-ghost">Sonraki</Link>}
        </div>
      </div>
    </>
  );
}
