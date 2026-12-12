import type { Metadata } from "next";
import Link from "next/link";
import { setPriceAlertAction } from "../../engagement-actions";
import { ProductCard } from "@/components/product-card";
import { listCardsByIds } from "@/lib/catalog";
import { requireCustomer } from "@/lib/customer-auth";
import { listFavorites } from "@/lib/engagement";

export const metadata: Metadata = { title: "Favorilerim" };

export default async function FavoritesPage() {
  const customer = await requireCustomer("/hesabim/favorilerim");
  const rows = await listFavorites(customer.id);
  const cards = await listCardsByIds(rows.map((row) => row.productId));

  return (
    <>
      <h1 className="font-display text-2xl font-semibold">Favorilerim</h1>
      {cards.length === 0 ? (
        <div className="stage mt-4 p-10 text-center">
          <p className="font-medium">Henüz favori ürünün yok.</p>
          <p className="mt-1 text-muted">Ürünlerdeki kalbe dokun, fiyatı düşünce sana haber verelim.</p>
          <Link href="/" className="btn btn-primary mt-4">Ürünlere göz at</Link>
        </div>
      ) : (
        <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-8 xl:grid-cols-3">
          {cards.map((product) => {
            const alert = rows.find((row) => row.productId === product.id)?.notifyPrice ?? false;
            return (
              <li key={product.id}>
                <ProductCard product={product} />
                <form action={setPriceAlertAction} className="mt-1">
                  <input type="hidden" name="productId" value={product.id} />
                  <input type="hidden" name="on" value={alert ? "0" : "1"} />
                  <button type="submit" className="min-h-11 text-[13px] underline">
                    {alert ? "Fiyat alarmını kapat" : "Fiyat alarmını aç"}
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
