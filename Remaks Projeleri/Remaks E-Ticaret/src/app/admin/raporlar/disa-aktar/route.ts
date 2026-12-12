import { NextResponse, type NextRequest } from "next/server";
import { isAdmin } from "@/lib/auth";
import { reportRange, salesByCategory, salesByCity, salesByProduct, salesByPromotion } from "@/lib/reports";

const tl = (kurus: number) => (kurus / 100).toFixed(2).replace(".", ",");

/** Excel'in formül sanmaması için riskli başlangıçlar kaçırılır. */
function cell(value: string | number) {
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function GET(request: NextRequest) {
  if (!(await isAdmin("reports"))) return new NextResponse("Yetkisiz", { status: 401 });
  const params = request.nextUrl.searchParams;
  const range = reportRange(params.get("bas") ?? undefined, params.get("bit") ?? undefined);
  const report = params.get("rapor");

  let rows: (string | number)[][];
  if (report === "urunler") {
    rows = [["Ürün", "Stok kodu", "Adet", "Ciro (TL)"], ...(await salesByProduct(range)).map((r) => [r.name, r.sku, r.quantity, tl(r.revenue)])];
  } else if (report === "kategoriler") {
    rows = [["Kategori", "Adet", "Ciro (TL)"], ...(await salesByCategory(range)).map((r) => [r.name, r.quantity, tl(r.revenue)])];
  } else if (report === "iller") {
    rows = [["İl", "Sipariş", "Ciro (TL)"], ...(await salesByCity(range)).map((r) => [r.name, r.orders, tl(r.revenue)])];
  } else if (report === "kampanyalar") {
    rows = [["Kampanya", "Kupon", "Sipariş", "İndirim (TL)", "Ciro (TL)"], ...(await salesByPromotion(range)).map((r) => [r.name, r.code ?? "", r.orders, tl(r.discount), tl(r.revenue)])];
  } else {
    return new NextResponse("Rapor bulunamadı", { status: 404 });
  }

  // Başındaki işaret Türkçe karakterlerin Excel'de doğru açılmasını sağlar.
  const body = `﻿${rows.map((row) => row.map(cell).join(";")).join("\r\n")}`;
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="remaks-${report}-${range.fromText}-${range.toText}.csv"`,
    },
  });
}
