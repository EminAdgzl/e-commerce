import { asc, inArray } from "drizzle-orm";
import type { Metadata } from "next";
import { PrintButton } from "@/components/admin/print-button";
import { db } from "@/db";
import { orderItems, orders } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "Kargo etiketi" };

export default async function LabelsPage({ searchParams }: { searchParams: Promise<{ ids?: string }> }) {
  await requireAdmin("orders");
  const ids = ((await searchParams).ids ?? "")
    .split(",")
    .map((id) => Number.parseInt(id, 10))
    .filter((id) => Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647)
    .slice(0, 200);

  const rows = ids.length ? await db.select().from(orders).where(inArray(orders.id, ids)).orderBy(asc(orders.id)) : [];
  const items = rows.length ? await db.select().from(orderItems).where(inArray(orderItems.orderId, rows.map((o) => o.id))) : [];

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3 print:hidden">
        <h1 className="text-2xl font-medium">{rows.length} kargo etiketi</h1>
        <PrintButton />
      </div>
      {rows.length === 0 && <p className="text-muted">Yazdırılacak sipariş seçilmedi.</p>}
      <div className="grid gap-4 md:grid-cols-2 print:block">
        {rows.map((order) => (
          <article key={order.id} className="rounded-xl border-2 border-ink bg-white p-5 print:mb-0 print:break-after-page print:rounded-none">
            <p className="text-xs font-medium text-muted">GÖNDEREN</p>
            <p className="font-medium">Remaks Mobilya</p>
            <p className="mt-3 text-xs font-medium text-muted">ALICI</p>
            <p className="font-display text-2xl font-semibold">{order.fullName}</p>
            <p className="text-lg">{order.addressLine}</p>
            <p className="text-lg font-medium">{order.district} / {order.city}</p>
            <p className="price text-lg">{order.phone}</p>
            <div className="mt-3 border-t border-ink pt-2">
              <p className="price font-medium">Sipariş: {order.number}</p>
              {order.trackingNumber && <p className="price">{order.carrier}: {order.trackingNumber}</p>}
              <ul className="mt-1 text-sm">
                {items.filter((item) => item.orderId === order.id).map((item) => (
                  <li key={item.id}>{item.quantity} x {item.productName}, {item.colorName}{item.sizeLabel && `, ${item.sizeLabel}`}</li>
                ))}
              </ul>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
