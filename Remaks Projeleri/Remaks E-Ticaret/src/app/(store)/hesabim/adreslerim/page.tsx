import { asc, eq } from "drizzle-orm";
import { AddressForm } from "@/components/account-forms";
import { db } from "@/db";
import { addresses } from "@/db/schema";
import { requireCustomer } from "@/lib/customer-auth";
import { deleteAddressAction } from "../../actions";

export default async function AddressesPage() {
  const customer = await requireCustomer("/hesabim/adreslerim");
  const rows = await db.select().from(addresses).where(eq(addresses.customerId, customer.id)).orderBy(asc(addresses.id));

  return (
    <>
      <h1 className="font-display text-2xl font-semibold">Adreslerim</h1>
      {rows.length > 0 && (
        <ul className="mt-4 grid gap-3 md:grid-cols-2">
          {rows.map((address) => (
            <li key={address.id} className="stage p-4 text-[15px]">
              <p className="font-medium">{address.title}</p>
              <p>{address.fullName}, {address.phone}</p>
              <p className="text-muted">{address.line}</p>
              <p className="text-muted">{address.district} / {address.city}</p>
              <form action={deleteAddressAction}>
                <input type="hidden" name="id" value={address.id} />
                <button type="submit" className="mt-1 min-h-11 text-sm text-danger underline">Adresi sil</button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <section className="mt-6 rounded-[20px] border border-line bg-white p-5" aria-labelledby="yeni-adres">
        <h2 id="yeni-adres" className="mb-3 text-xl font-medium">Yeni adres ekle</h2>
        <AddressForm />
      </section>
    </>
  );
}
