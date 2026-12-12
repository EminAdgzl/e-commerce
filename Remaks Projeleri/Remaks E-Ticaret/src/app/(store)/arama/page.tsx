import type { Metadata } from "next";
import { after } from "next/server";
import { Listing, type RawParams } from "@/components/listing";
import { listProducts } from "@/lib/catalog";
import { recordSearch } from "@/lib/interest";

// Arama ve filtre sonuçları dizine girmez (sonsuz sayıda adres üretir); kanonik adres tüm ürünler sayfasıdır.
export async function generateMetadata({ searchParams }: { searchParams: Promise<RawParams> }): Promise<Metadata> {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 60) : "";
  const filtered = Object.keys(params).some((key) => key !== "sirala");
  return {
    title: q ? `"${q}" araması` : "Tüm ürünler",
    description: q
      ? `${q} için demonte dolap, kitaplık, raf ve daha fazlası. Ölçüsü, rengi ve fiyatı belli; stoktakiler 2 iş gününde kargoda.`
      : "Remaks'ın bütün demonte mobilyaları: dolap, kitaplık, TV ünitesi, ayakkabılık, banyo ve mutfak rafları. Ölçüne, rengine ve bütçene göre filtrele.",
    alternates: { canonical: "/arama" },
    robots: filtered ? { index: false, follow: true } : undefined,
  };
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  // Yalnızca sonuç getiren, ilk sayfadaki düz arama sayılır: arama kutusundaki "Popüler aramalar" buradan.
  if (q && !params.sayfa && Object.keys(params).length === 1) {
    after(async () => {
      const { total } = await listProducts({ q, page: 1, perPage: 1 });
      if (total > 0) await recordSearch(q);
    });
  }
  const title = q
    ? `"${q}" için sonuçlar`
    : typeof params.alan === "string"
      ? `${params.alan} için ürünler`
      : typeof params.renk === "string"
        ? `${params.renk} renkli ürünler`
    : params.indirim === "1"
      ? "İndirimdeki ürünler"
      : params.stok === "1"
        ? "Stoktaki ürünler"
        : "Tüm ürünler";

  return (
    <div className="wrap pt-5">
      <h1 className="text-3xl font-medium">{title}</h1>
      <Listing basePath="/arama" params={params} emptyText="Aramana uyan ürün bulamadık." />
    </div>
  );
}
