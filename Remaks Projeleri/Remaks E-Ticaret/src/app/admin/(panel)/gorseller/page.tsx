import { and, asc, eq, exists, ilike, inArray, not, sql, type SQL } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { BulkImageUpload } from "@/components/admin/bulk-image-upload";
import { db } from "@/db";
import { productImages, products } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { imageUrl } from "@/lib/media-url";
import { normalizeTr } from "@/lib/text";

export const metadata: Metadata = { title: "Görsel merkezi" };

const PER_PAGE = 40;
const hasImage = exists(db.select({ one: sql`1` }).from(productImages).where(eq(productImages.productId, products.id)));

export default async function ImageCenterPage({ searchParams }: { searchParams: Promise<{ durum?: string; q?: string; sayfa?: string }> }) {
  await requireAdmin("products");
  const params = await searchParams;
  const tab = params.durum === "tum" || params.durum === "var" ? params.durum : "eksik";
  const q = normalizeTr(String(params.q ?? "").slice(0, 80));
  const page = Math.max(Number.parseInt(String(params.sayfa), 10) || 1, 1);

  const conditions: SQL[] = [];
  if (tab === "eksik") conditions.push(not(hasImage));
  if (tab === "var") conditions.push(hasImage);
  if (q) conditions.push(ilike(products.searchText, `%${q.replace(/[\\%_]/g, "\\$&")}%`));
  const where = conditions.length ? and(...conditions) : undefined;

  const [[counts], [{ total }], rows] = await Promise.all([
    db.select({ all: sql<number>`count(*)::int`, missing: sql<number>`count(*) filter (where not ${hasImage})::int` }).from(products),
    db.select({ total: sql<number>`count(*)::int` }).from(products).where(where),
    db.select({ id: products.id, name: products.name, status: products.status }).from(products).where(where).orderBy(asc(products.name)).limit(PER_PAGE).offset((page - 1) * PER_PAGE),
  ]);
  const images = rows.length
    ? await db.select().from(productImages).where(inArray(productImages.productId, rows.map((r) => r.id))).orderBy(asc(productImages.sortOrder))
    : [];
  const pageCount = Math.max(Math.ceil(total / PER_PAGE), 1);
  const href = (changes: Record<string, string>) => {
    const search = new URLSearchParams({ durum: tab, ...(q ? { q: String(params.q) } : {}), ...changes });
    return `/admin/gorseller?${search}`;
  };
  const tabs = [
    { key: "eksik", label: "Görseli olmayanlar", count: counts.missing },
    { key: "var", label: "Görseli olanlar", count: counts.all - counts.missing },
    { key: "tum", label: "Tümü", count: counts.all },
  ];

  return (
    <>
      <h1 className="font-display text-3xl font-semibold">Görsel merkezi</h1>
      <div className="mt-4"><BulkImageUpload /></div>

      <nav aria-label="Görsel durumu" className="mt-4 flex overflow-x-auto rounded-t-[20px] border border-b-0 border-line bg-white [scrollbar-width:none]">
        {tabs.map((item) => (
          <Link
            key={item.key}
            href={`/admin/gorseller?durum=${item.key}`}
            aria-current={item.key === tab ? "page" : undefined}
            className={`shrink-0 border-b-2 px-4 py-2.5 text-center text-sm ${item.key === tab ? "border-accent font-medium text-accent" : "border-transparent hover:bg-paper"}`}
          >
            {item.label}
            <span className="price block text-[13px] text-muted">{item.count}</span>
          </Link>
        ))}
      </nav>
      <form action="/admin/gorseller" className="flex gap-2 border border-b-0 border-line bg-white p-3">
        <input type="hidden" name="durum" value={tab} />
        <input name="q" aria-label="Ürün adı veya stok kodu" placeholder="Ürün adı veya stok kodu" defaultValue={params.q ?? ""} className="field !text-[13px]" />
        <button type="submit" className="btn btn-ghost !text-[13px]">Ara</button>
      </form>

      <ul className="divide-y divide-line rounded-b-[20px] border border-line bg-white">
        {rows.map((row) => {
          const own = images.filter((image) => image.productId === row.id);
          return (
            <li key={row.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13px]">
              <div className="min-w-0 flex-1 basis-60">
                <Link href={`/admin/urunler/${row.id}`} className="font-medium hover:underline">{row.name}</Link>
                <p className="text-muted">{own.length ? `${own.length} görsel` : "Görsel yok"}</p>
              </div>
              <div className="flex gap-1.5 overflow-x-auto">
                {own.slice(0, 8).map((image) => (
                  <span key={image.id} className="size-14 shrink-0 rounded-lg bg-paper p-0.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={imageUrl(image.path, true)} alt="" loading="lazy" className="size-full object-contain" />
                  </span>
                ))}
              </div>
              <Link href={`/admin/urunler/${row.id}`} className="btn btn-ghost !min-h-9 !py-1 !text-[13px]">Düzenle</Link>
            </li>
          );
        })}
        {rows.length === 0 && <li className="px-4 py-14 text-center text-muted">Bu sekmede ürün yok.</li>}
      </ul>

      <div className="price mt-4 flex items-center justify-between gap-3 text-sm">
        <span className="text-muted">Sayfa {page} / {pageCount}</span>
        <div className="flex gap-2">
          {page > 1 && <Link href={href({ sayfa: String(page - 1) })} className="btn btn-ghost">Önceki</Link>}
          {page < pageCount && <Link href={href({ sayfa: String(page + 1) })} className="btn btn-ghost">Sonraki</Link>}
        </div>
      </div>
    </>
  );
}
