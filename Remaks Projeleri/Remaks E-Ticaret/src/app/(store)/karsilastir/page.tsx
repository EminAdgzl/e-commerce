import { asc, inArray } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ProductVisual } from "@/components/product-visual";
import { CompareButton, FavoriteButton } from "@/components/store-lists";
import { db } from "@/db";
import { categories, packages, products } from "@/db/schema";
import { availabilityOf, desiOf } from "@/lib/availability";
import { listCardsByIds } from "@/lib/catalog";
import { formatTry } from "@/lib/money";

export const metadata: Metadata = { title: "Ürün karşılaştırma", robots: { index: false } };

const MAX = 4;

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ ids?: string }> }) {
  const ids = String((await searchParams).ids ?? "")
    .split(",")
    .map((value) => Number.parseInt(value, 10))
    .filter((value) => Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647)
    .slice(0, MAX);

  const cards = await listCardsByIds(ids);
  const shown = cards.map((card) => card.id);
  const [details, categoryRows, packageRows] = shown.length
    ? await Promise.all([
        db.select().from(products).where(inArray(products.id, shown)),
        db.select().from(categories),
        db.select().from(packages).where(inArray(packages.productId, shown)).orderBy(asc(packages.id)),
      ])
    : [[], [], []];

  const rows = cards.map((card) => {
    const product = details.find((p) => p.id === card.id)!;
    const stock = card.variants.reduce((sum, v) => sum + v.stock, 0);
    const parcels = packageRows.filter((p) => p.productId === card.id);
    return { card, product, stock, parcels };
  });

  const line = (label: string, value: (row: (typeof rows)[number]) => React.ReactNode) => (
    <tr>
      <th scope="row" className="w-40 bg-paper px-3 py-2.5 text-left text-[13px] font-medium text-muted">{label}</th>
      {rows.map((row) => <td key={row.card.id} className="px-3 py-2.5 align-top text-[15px]">{value(row) ?? <span className="text-muted">Belirtilmemiş</span>}</td>)}
    </tr>
  );

  return (
    <div className="wrap-read pt-5">
      <h1 className="text-3xl font-medium">Ürün karşılaştırma</h1>
      {rows.length === 0 ? (
        <div className="stage mt-4 p-10 text-center">
          <p className="font-medium">Karşılaştıracak ürün seçmedin.</p>
          <p className="mt-1 text-muted">Ürün kartlarındaki Karşılaştır düğmesiyle en fazla {MAX} ürün ekleyebilirsin.</p>
          <Link href="/arama" className="btn btn-primary mt-4">Ürünlere göz at</Link>
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-[20px] border border-line bg-white">
          <table className="w-full min-w-[720px] table-fixed divide-y divide-line">
            <thead>
              <tr>
                <td className="w-40" />
                {rows.map(({ card }) => (
                  <th key={card.id} scope="col" className="p-3 text-left align-top font-normal">
                    <div className="relative">
                      <Link href={`/urun/${card.slug}`} className="block aspect-square rounded-xl bg-paper p-2">
                        <ProductVisual images={card.images} colorName={card.variants[0]?.colorName ?? null} kind={card.artKind} colorHex={card.variants[0]?.colorHex ?? "#8f9498"} thumbnail className="block size-full" />
                      </Link>
                      <FavoriteButton productId={card.id} name={card.name} className="absolute top-2 right-2" />
                    </div>
                    <Link href={`/urun/${card.slug}`} className="mt-2 block font-medium hover:underline">{card.name}</Link>
                    <CompareButton productId={card.id} label />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {line("Fiyat", ({ card }) => <span className="price font-display text-lg font-semibold">{formatTry(Math.min(...card.variants.map((v) => v.priceKurus)))}</span>)}
              {line("Teslim", ({ card, stock }) => availabilityOf(stock, card.stockShipDays, card.productionDays).label)}
              {line("Kategori", ({ product }) => categoryRows.find((c) => c.id === product.categoryId)?.name)}
              {line("Ölçü (G x D x Y)", ({ product }) => (product.widthCm && product.depthCm && product.heightCm ? <span className="price">{product.widthCm} x {product.depthCm} x {product.heightCm} cm</span> : null))}
              {line("Renkler", ({ card }) => [...new Set(card.variants.map((v) => v.colorName))].join(", "))}
              {line("Kapak", ({ product }) => (product.doorCount === null ? null : <span className="price">{product.doorCount}</span>))}
              {line("Raf", ({ product }) => (product.shelfCount === null ? null : <span className="price">{product.shelfCount}</span>))}
              {line("Malzeme", ({ product }) => product.material || null)}
              {line("Kullanım alanı", ({ product }) => product.usageAreas.join(", ") || null)}
              {line("Kargo", ({ parcels }) => (parcels.length ? <span className="price">{parcels.length} koli, {parcels.reduce((sum, p) => sum + desiOf(p.widthCm, p.depthCm, p.heightCm, p.weightGrams), 0)} desi</span> : null))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
