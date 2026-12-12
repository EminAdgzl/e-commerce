import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductForm } from "@/components/admin/product-form";
import { db } from "@/db";
import { auditLogs, packages, priceHistory, productImages, products, stockMovements, variants } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { formatTry, kurusToInput } from "@/lib/money";
import { getCategoryOptions } from "../categories";

export const metadata: Metadata = { title: "Ürünü düzenle" };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ kaydedildi?: string }>;
};

const HISTORY_LIMIT = 50;

/** Kim, neyi, ne zaman: panel kayıtları, fiyat geçmişi ve stok hareketleri tek listede. */
async function productHistory(productId: number, variantRows: { id: number; sku: string }[]) {
  const skuOf = new Map(variantRows.map((row) => [row.id, row.sku]));
  const ids = variantRows.map((row) => row.id);
  const [logs, prices, stocks] = await Promise.all([
    db.select().from(auditLogs).where(and(eq(auditLogs.entity, "product"), eq(auditLogs.entityId, productId))).orderBy(desc(auditLogs.id)).limit(HISTORY_LIMIT),
    ids.length ? db.select().from(priceHistory).where(inArray(priceHistory.variantId, ids)).orderBy(desc(priceHistory.id)).limit(HISTORY_LIMIT) : [],
    ids.length ? db.select().from(stockMovements).where(inArray(stockMovements.variantId, ids)).orderBy(desc(stockMovements.id)).limit(HISTORY_LIMIT) : [],
  ]);
  return [
    ...logs.map((row) => ({ key: `a${row.id}`, at: row.createdAt, text: row.action, who: row.actor })),
    ...prices.map((row) => ({ key: `f${row.id}`, at: row.createdAt, text: `${skuOf.get(row.variantId)}: fiyat ${formatTry(row.priceKurus)}`, who: null })),
    ...stocks.map((row) => ({ key: `s${row.id}`, at: row.createdAt, text: `${skuOf.get(row.variantId)}: stok ${row.delta > 0 ? "+" : ""}${row.delta}, ${row.reason}`, who: null })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, HISTORY_LIMIT);
}

export default async function EditProductPage({ params, searchParams }: Props) {
  await requireAdmin("products");
  const id = Number.parseInt((await params).id, 10);
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647) notFound();

  const [product] = await db.select().from(products).where(eq(products.id, id)).limit(1);
  if (!product) notFound();

  const [imageRows, variantRows, packageRows, categoryOptions] = await Promise.all([
    db.select().from(productImages).where(eq(productImages.productId, id)).orderBy(asc(productImages.sortOrder)),
    db.select().from(variants).where(eq(variants.productId, id)).orderBy(asc(variants.sortOrder), asc(variants.id)),
    db.select().from(packages).where(eq(packages.productId, id)).orderBy(asc(packages.id)),
    getCategoryOptions(),
  ]);
  const history = await productHistory(id, variantRows);

  return (
    <>
      {/* Kayıttan sonra sunucudaki güncel değerlerle form yeniden başlasın. */}
      <ProductForm
        key={product.updatedAt.toISOString()}
        saved={(await searchParams).kaydedildi === "1"}
        storeSlug={product.slug}
        categories={categoryOptions}
        values={{
          id: product.id,
          name: product.name,
          categoryId: String(product.categoryId),
          description: product.description,
          artKind: product.artKind,
          material: product.material,
          modelCode: product.modelCode ?? "",
          doorCount: product.doorCount?.toString() ?? "",
          shelfCount: product.shelfCount?.toString() ?? "",
          usageAreas: product.usageAreas,
          isFlatPack: product.isFlatPack,
          widthCm: product.widthCm?.toString() ?? "",
          depthCm: product.depthCm?.toString() ?? "",
          heightCm: product.heightCm?.toString() ?? "",
          stockShipDays: String(product.stockShipDays),
          productionDays: String(product.productionDays),
          vatRate: String(product.vatRate),
          status: product.status,
          seoTitle: product.seoTitle ?? "",
          seoDescription: product.seoDescription ?? "",
          videoUrl: product.videoUrl ?? "",
          assemblyDocPath: product.assemblyDocPath,
          assemblyMinutes: product.assemblyMinutes ? String(product.assemblyMinutes) : "",
          assemblyPeople: product.assemblyPeople ? String(product.assemblyPeople) : "",
          variants: variantRows.map((row) => ({
            key: `v${row.id}`,
            id: row.id,
            sku: row.sku,
            barcode: row.barcode ?? "",
            colorName: row.colorName,
            colorHex: row.colorHex,
            sizeLabel: row.sizeLabel ?? "",
            price: kurusToInput(row.priceKurus),
            comparePrice: row.comparePriceKurus ? kurusToInput(row.comparePriceKurus) : "",
            stock: String(row.stock),
          })),
          images: imageRows.map((row) => ({ path: row.path, colorName: row.colorName ?? "", cutout: row.cutout ?? null })),
          packages: packageRows.map((row) => ({
            key: `p${row.id}`,
            label: row.label,
            widthCm: String(row.widthCm),
            depthCm: String(row.depthCm),
            heightCm: String(row.heightCm),
            weightKg: String(row.weightGrams / 1000).replace(".", ","),
          })),
        }}
      />

      <section className="-mt-16 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-line bg-white p-4">
        <div>
          <h2 className="text-lg font-bold">Kurulum etiketi (QR)</h2>
          <p className="text-sm text-muted">Koliye yapıştır; müşteri okutunca kurulum videosu, şema ve ipuçları açılır.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/kurulum/${product.slug}`} target="_blank" rel="noreferrer" className="btn btn-ghost min-h-11">Kurulum sayfası</a>
          <a href={`/admin/kurulum-etiketi/${product.id}`} target="_blank" rel="noreferrer" className="btn btn-primary min-h-11">Etiket yazdır</a>
        </div>
      </section>

      <section className="mb-20 rounded-[20px] border border-line bg-white p-4">
        <h2 className="text-lg font-bold">Değişiklik geçmişi</h2>
        {history.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Henüz kayıt yok.</p>
        ) : (
          <ol className="mt-2 max-h-80 divide-y divide-line overflow-y-auto text-[13px]">
            {history.map((row) => (
              <li key={row.key} className="flex flex-wrap justify-between gap-x-4 py-2">
                <span>{row.text}{row.who && <span className="text-muted">, {row.who}</span>}</span>
                <span className="price text-muted">{row.at.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" })}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
