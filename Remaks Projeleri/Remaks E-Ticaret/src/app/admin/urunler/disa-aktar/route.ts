import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { categories, products, variants } from "@/db/schema";
import { isAdmin } from "@/lib/auth";
import { parseProductSearch } from "@/lib/products/admin-query";
import { exportCells, workbookFromRows, type ImportCells } from "@/lib/products/excel";

const MAX_ROWS = 20_000;

const SAMPLE: ImportCells = {
  sku: "ORNEK-001",
  barcode: "8680000000001",
  name: "Örnek 2 Kapaklı Dolap",
  modelCode: "ORN-2K",
  category: "Çok Amaçlı Dolap",
  colorName: "Beyaz",
  price: "2.769,90",
  stock: "10",
  stockShipDays: "2",
  productionDays: "12",
  vatRate: "10",
  material: "18 mm MDF lam",
  description: "Bu satır örnektir, silebilirsin.",
  status: "Taslak",
};

export async function GET(request: NextRequest) {
  if (!(await isAdmin("products"))) return NextResponse.redirect(new URL("/admin/giris", request.url));
  const search = Object.fromEntries(request.nextUrl.searchParams);

  let rows: ImportCells[] = [SAMPLE];
  if (search.sablon !== "1") {
    const { where, orderBy } = await parseProductSearch(search);
    const result = await db
      .select({
        sku: variants.sku,
        barcode: variants.barcode,
        name: products.name,
        modelCode: products.modelCode,
        categoryName: categories.name,
        colorName: variants.colorName,
        sizeLabel: variants.sizeLabel,
        priceKurus: variants.priceKurus,
        stock: variants.stock,
        stockShipDays: products.stockShipDays,
        productionDays: products.productionDays,
        vatRate: products.vatRate,
        material: products.material,
        description: products.description,
        status: products.status,
      })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(where)
      .orderBy(...orderBy)
      .limit(MAX_ROWS);
    rows = result.map(exportCells);
  }

  const buffer = await workbookFromRows(rows);
  const name = search.sablon === "1" ? "urun-sablonu" : `urunler-${new Date().toISOString().slice(0, 10)}`;
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
