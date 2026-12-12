import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/admin/print-button";
import { db } from "@/db";
import { products, variants } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { qrSvg } from "@/lib/qr";
import { siteUrl } from "@/lib/site-url";

export const metadata: Metadata = { title: "Kurulum etiketi" };

/**
 * Koliye yapıştırılacak QR etiketleri (A4, 3 sütun). Panelin menüsü olmadan açılır; yazdırınca yalnızca
 * etiketler çıkar. Okutulan kod ürünün kurulum sayfasını açar.
 */
export default async function AssemblyLabelPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ adet?: string }> }) {
  await requireAdmin("products");
  const id = Number.parseInt((await params).id, 10);
  const count = Math.min(Math.max(Number.parseInt((await searchParams).adet ?? "12", 10) || 12, 1), 60);
  const [product] = Number.isInteger(id) ? await db.select().from(products).where(eq(products.id, id)).limit(1) : [];
  if (!product) notFound();
  const [variant] = await db.select({ sku: variants.sku }).from(variants).where(eq(variants.productId, product.id)).limit(1);
  const url = `${siteUrl()}/kurulum/${product.slug}`;
  const svg = qrSvg(url);

  return (
    <main className="min-h-dvh bg-paper p-6 print:bg-white print:p-0">
      <style>{`@page { size: A4; margin: 10mm; } @media print { .no-print { display: none !important; } }`}</style>
      <div className="no-print mx-auto mb-6 flex max-w-[190mm] flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Kurulum etiketi</h1>
          <p className="text-sm text-muted">{product.name}. Kod şu sayfayı açar: <a href={url} target="_blank" rel="noreferrer" className="underline">{url}</a></p>
        </div>
        <form className="flex items-center gap-2">
          <label className="text-sm font-medium">
            Adet
            <input name="adet" type="number" min={1} max={60} defaultValue={count} className="field ml-2 !inline-block w-20" />
          </label>
          <button type="submit" className="btn btn-ghost">Güncelle</button>
          <PrintButton />
        </form>
      </div>
      <div className="mx-auto grid max-w-[190mm] grid-cols-3 gap-[4mm] bg-white print:max-w-none">
        {Array.from({ length: count }, (_, index) => (
          <div key={index} className="flex break-inside-avoid items-center gap-[3mm] rounded-[3mm] border border-dashed border-[#a8a29e] p-[3mm]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`} alt="Kurulum QR kodu" className="size-[26mm] shrink-0" />
            <div className="min-w-0 text-[8pt] leading-tight">
              <p className="font-bold text-[9pt]">Kurulum videosu</p>
              <p className="mt-[1mm]">Telefonunla okut: video, şema ve ipuçları.</p>
              <p className="mt-[1.5mm] line-clamp-2 font-medium">{product.name}</p>
              {variant && <p className="mt-[1mm] text-[7pt] text-[#57534e]">{variant.sku}</p>}
              <p className="mt-[1mm] font-display text-[8pt] font-semibold text-[#a16207]">REMAKS</p>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
