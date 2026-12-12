import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import { MobileFilters } from "@/components/admin/mobile-filters";
import { Download, FileUp, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { ProductTable } from "@/components/admin/product-table";
import { db } from "@/db";
import { categories, orderItems, orders, productImages, products, variants } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { pickImages } from "@/lib/media-url";
import { parseProductSearch, PRODUCT_TABS, productTabCounts, type ProductSearch } from "@/lib/products/admin-query";

export const metadata: Metadata = { title: "Ürünler" };

const FILTERS = [
  { name: "ad", label: "Ürün adı", hint: "Adın bir kısmı" },
  { name: "barkod", label: "Barkod", hint: "869..." },
  { name: "sku", label: "Stok kodu", hint: "RMK..." },
  { name: "model", label: "Model kodu", hint: "Model" },
];

export default async function ProductsPage({ searchParams }: { searchParams: Promise<ProductSearch> }) {
  await requireAdmin("products");
  const params = await searchParams;
  const { tab, where, orderBy, sort, perPage, page } = await parseProductSearch(params);
  const value = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");

  const from = db
    .select({
      variantId: variants.id,
      productId: products.id,
      name: products.name,
      slug: products.slug,
      modelCode: products.modelCode,
      sku: variants.sku,
      barcode: variants.barcode,
      colorName: variants.colorName,
      colorHex: variants.colorHex,
      sizeLabel: variants.sizeLabel,
      artKind: products.artKind,
      status: products.status,
      categoryName: categories.name,
      priceKurus: variants.priceKurus,
      comparePriceKurus: variants.comparePriceKurus,
      stock: variants.stock,
      stockShipDays: products.stockShipDays,
      productionDays: products.productionDays,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId));

  const [counts, [{ total }], rows, categoryRows] = await Promise.all([
    productTabCounts(),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(where),
    from.where(where).orderBy(...orderBy).limit(perPage).offset((page - 1) * perPage),
    db.select().from(categories).orderBy(asc(categories.parentId), asc(categories.sortOrder)),
  ]);

  const productIds = [...new Set(rows.map((row) => row.productId))];
  const variantIds = rows.map((row) => row.variantId);
  const [imageRows, soldRows] = await Promise.all([
    productIds.length
      ? db
          .select({ productId: productImages.productId, path: productImages.path, colorName: productImages.colorName })
          .from(productImages)
          .where(inArray(productImages.productId, productIds))
          .orderBy(asc(productImages.sortOrder))
      : [],
    variantIds.length
      ? db
          .select({ variantId: orderItems.variantId, quantity: sql<number>`sum(${orderItems.quantity})::int` })
          .from(orderItems)
          .innerJoin(orders, eq(orders.id, orderItems.orderId))
          .where(
            and(
              inArray(orderItems.variantId, variantIds),
              inArray(orders.status, ["paid", "preparing", "shipped", "delivered"]),
              gte(orders.paidAt, new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)),
            ),
          )
          .groupBy(orderItems.variantId)
      : [],
  ]);
  const soldByVariant = new Map(soldRows.map((row) => [row.variantId, row.quantity]));

  const parentName = new Map(categoryRows.map((c) => [c.id, c.name]));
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

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">Ürünler</h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/urunler/excel" className="btn btn-ghost"><FileUp aria-hidden className="size-4" /> Excel yükle</Link>
          <Link href="/admin/urunler/yeni" className="btn btn-primary"><Plus aria-hidden className="size-4" /> Yeni ürün</Link>
        </div>
      </div>

      <nav aria-label="Ürün durumları" className="mt-4 flex overflow-x-auto rounded-t-[20px] border border-b-0 border-line bg-white [scrollbar-width:none]">
        {PRODUCT_TABS.map((item) => {
          const active = item.key === tab.key;
          return (
            <Link
              key={item.key}
              href={`/admin/urunler?sekme=${item.key}`}
              aria-current={active ? "page" : undefined}
              className={`shrink-0 border-b-2 px-4 py-2.5 text-center text-sm ${active ? "border-accent font-medium text-accent" : "border-transparent hover:bg-paper"}`}
            >
              {item.label}
              <span className="price block text-[13px] text-muted">{counts.get(item.key) ?? 0} satır</span>
            </Link>
          );
        })}
      </nav>

      <MobileFilters active={["ad", "barkod", "sku", "model", "kategori"].filter((key) => value(key)).length}>
        <form action="/admin/urunler" className="grid items-end gap-2 rounded-b-[20px] max-md:rounded-[20px] border border-line bg-white p-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-[repeat(5,minmax(0,1fr))_auto]">
        <input type="hidden" name="sekme" value={tab.key} />
        {FILTERS.map((filter) => (
          <label key={filter.name} className="min-w-0 text-[12px] font-medium text-muted">
            {filter.label}
            <input name={filter.name} defaultValue={value(filter.name)} placeholder={filter.hint} className="field mt-0.5 !min-h-10 !text-[13px]" />
          </label>
        ))}
        <label className="min-w-0 text-[12px] font-medium text-muted">
          Kategori
        <select name="kategori" defaultValue={value("kategori")} className="field mt-0.5 !min-h-10 !text-[13px]">
          <option value="">Tüm kategoriler</option>
          {categoryRows.map((category) => (
            <option key={category.id} value={category.id}>
              {category.parentId ? `${parentName.get(category.parentId)} / ${category.name}` : `${category.name} (tümü)`}
            </option>
          ))}
        </select>
        </label>
        <div className="flex gap-2 sm:col-span-2 lg:col-span-1 lg:justify-end 2xl:col-span-1">
          <Link href={`/admin/urunler?sekme=${tab.key}`} className="btn btn-ghost !min-h-10 !py-1 !text-[13px]">Temizle</Link>
          <button type="submit" className="btn btn-primary !min-h-10 !py-1 !text-[13px]">Filtrele</button>
        </div>
      </form>
      </MobileFilters>

      <form action="/admin/urunler" className="mt-4 mb-2 flex flex-wrap items-center justify-between gap-3">
        {Object.entries(params).map(([key, raw]) =>
          typeof raw === "string" && !["sirala", "adet", "sayfa"].includes(key) ? <input key={key} type="hidden" name={key} value={raw} /> : null,
        )}
        <p className="price text-sm text-muted">{total} satır. Fiyat ve stok alanından çıkınca kaydedilir.</p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="flex items-center gap-2">
            Sırala
            <AutoSubmitSelect
              name="sirala"
              defaultValue={sort}
              options={[
                { value: "yeni", label: "Yeniden eskiye" },
                { value: "ad", label: "Ürün adı" },
                { value: "fiyat-artan", label: "Fiyat artan" },
                { value: "fiyat-azalan", label: "Fiyat azalan" },
                { value: "stok-artan", label: "Stok artan" },
                { value: "stok-azalan", label: "Stok azalan" },
              ]}
            />
          </label>
          <label className="flex items-center gap-2">
            Sayfada
            <AutoSubmitSelect name="adet" defaultValue={String(perPage)} options={[{ value: "20", label: "20" }, { value: "50", label: "50" }, { value: "100", label: "100" }]} />
          </label>
          <a href={`/admin/urunler/disa-aktar?${queryWith({})}`} className="btn btn-ghost !text-[13px]">
            <Download aria-hidden className="size-4" /> Excel ile indir
          </a>
        </div>
      </form>

      <ProductTable
        rows={rows.map((row) => ({
          ...row,
          imagePath: pickImages(imageRows.filter((image) => image.productId === row.productId), row.colorName)[0]?.path ?? null,
          sold30: soldByVariant.get(row.variantId) ?? 0,
        }))}
      />

      <div className="price mt-4 flex items-center justify-between gap-3 text-sm">
        <span className="text-muted">Sayfa {page} / {pageCount}</span>
        <div className="flex gap-2">
          {page > 1 && <Link href={`/admin/urunler?${queryWith({ sayfa: String(page - 1) })}`} className="btn btn-ghost">Önceki</Link>}
          {page < pageCount && <Link href={`/admin/urunler?${queryWith({ sayfa: String(page + 1) })}`} className="btn btn-ghost">Sonraki</Link>}
        </div>
      </div>
    </>
  );
}
