import type { Metadata } from "next";
import { RedeemGiftCard } from "@/components/gift-card-form";
import { requireCustomer } from "@/lib/customer-auth";
import { normalizeGiftCode } from "@/lib/gift-cards";

export const metadata: Metadata = { title: "Hediye kartını kullan", robots: { index: false } };

/** E-postadaki bağlantı buraya gelir: giriş yoksa önce giriş/kayıt, sonra kod hazır yazılı. */
export default async function RedeemPage({ searchParams }: { searchParams: Promise<{ kod?: string }> }) {
  const { kod } = await searchParams;
  const code = normalizeGiftCode(kod ?? "") ?? "";
  const customer = await requireCustomer(`/hediye-karti/kullan${code ? `?kod=${code}` : ""}`);
  return (
    <div className="wrap-read py-10">
      <h1 className="font-display text-3xl font-semibold">Merhaba {customer.firstName}, hediyen burada</h1>
      <p className="mt-1 text-[15px] text-muted">Kodu cüzdanına yükle; alışverişte sepette "Cüzdanımı kullan" diyerek harca.</p>
      <div className="mt-5">
        <RedeemGiftCard initialCode={code} />
      </div>
    </div>
  );
}
