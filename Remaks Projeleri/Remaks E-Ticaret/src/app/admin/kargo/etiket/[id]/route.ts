import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { shipments } from "@/db/schema";
import { getAdmin } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { labelSvg } from "@/lib/shipping/basitkargo";

/** Kargo etiketi: Basit Kargo'dan SVG olarak alınır, yazdırılabilir bir sayfada açılır. Yalnızca sipariş yetkisi olan personel. */
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdmin();
  if (!admin || !can(admin.role, "orders")) return new NextResponse("Yetkisiz", { status: 401 });
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return new NextResponse("Bulunamadı", { status: 404 });
  const [row] = await db.select().from(shipments).where(eq(shipments.id, id)).limit(1);
  if (!row || row.cancelledAt) return new NextResponse("Bulunamadı", { status: 404 });
  let svg: string;
  try {
    svg = await labelSvg(row.providerOrderId);
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : "Etiket alınamadı", { status: 502 });
  }
  if (typeof svg !== "string" || !svg.includes("<svg")) return new NextResponse("Etiket alınamadı", { status: 502 });
  // SVG içindeki betikler çalışmasın diye img olarak gösterilir.
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Kargo etiketi ${row.barcode ?? ""}</title>
<style>@page{margin:0}body{margin:0;display:flex;justify-content:center}img{max-width:100%;height:auto}@media print{button{display:none}}</style></head>
<body><img alt="Kargo etiketi" src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}"><button onclick="print()" style="position:fixed;top:12px;right:12px;padding:10px 16px">Yazdır</button>
<script>window.addEventListener("load",()=>setTimeout(()=>print(),300))</script></body></html>`;
  return new NextResponse(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'" },
  });
}
