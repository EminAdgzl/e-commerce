import { asc, inArray } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { orderItems, orders } from "@/db/schema";
import { isAdmin } from "@/lib/auth";
import { parseOrderSearch } from "@/lib/orders/admin-query";
import { STATUS_LABEL } from "@/lib/orders/service";

const MAX_ORDERS = 5000;

const HEADERS = [
  "Sipariş no", "Tarih", "Durum", "Alıcı", "E-posta", "Telefon", "İl", "İlçe", "Adres", "Ürün", "Stok kodu", "Barkod", "Renk", "Ölçü",
  "Adet", "Stoktan", "Üretilecek", "Birim fiyat", "Satır indirimi", "Kupon", "Kargo ücreti", "Sipariş toplamı", "Kargo firması", "Takip no", "Son kargo tarihi",
];

const money = (kurus: number) => (kurus / 100).toFixed(2).replace(".", ",");
const date = (value: Date | null) =>
  value ? value.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" }) : "";

/** Excel'in hücreyi formül sanmasını önler, ayraç ve tırnakları kaçırır. */
function cell(value: unknown) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function GET(request: NextRequest) {
  if (!(await isAdmin("orders"))) return NextResponse.redirect(new URL("/admin/giris", request.url));

  const { where, orderBy } = parseOrderSearch(Object.fromEntries(request.nextUrl.searchParams));
  const rows = await db.select().from(orders).where(where).orderBy(...orderBy).limit(MAX_ORDERS);
  const items = rows.length
    ? await db.select().from(orderItems).where(inArray(orderItems.orderId, rows.map((o) => o.id))).orderBy(asc(orderItems.id))
    : [];

  const lines = [HEADERS.map(cell).join(";")];
  for (const order of rows) {
    for (const item of items.filter((i) => i.orderId === order.id)) {
      lines.push(
        [
          order.number, date(order.createdAt), STATUS_LABEL[order.status], order.fullName, order.email, order.phone, order.city, order.district,
          order.addressLine, item.productName, item.sku, item.barcode, item.colorName, item.sizeLabel, item.quantity, item.fromStock, item.toProduce,
          money(item.unitPriceKurus), money(item.discountKurus), order.couponCode, money(order.shippingKurus), money(order.totalKurus),
          order.carrier, order.trackingNumber, date(order.shipBy),
        ].map(cell).join(";"),
      );
    }
  }

  const stamp = new Date().toISOString().slice(0, 10);
  // Başındaki işaret (BOM) olmadan Excel Türkçe karakterleri bozar.
  return new NextResponse(`﻿${lines.join("\r\n")}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="siparisler-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
