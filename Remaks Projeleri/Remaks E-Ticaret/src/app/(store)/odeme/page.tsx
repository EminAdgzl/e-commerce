import { asc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { CheckoutForm } from "@/components/checkout-form";
import { db } from "@/db";
import { addresses } from "@/db/schema";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { getSiteSettings, transferDiscountPercent } from "@/lib/settings";

export const metadata: Metadata = { title: "Ödeme", robots: { index: false } };

export default async function CheckoutPage() {
  const [customer, site] = await Promise.all([getCurrentCustomer(), getSiteSettings()]);
  const saved = customer
    ? await db.select().from(addresses).where(eq(addresses.customerId, customer.id)).orderBy(asc(addresses.id))
    : [];

  return (
    <div className="wrap-read pt-6">
      <h1 className="text-3xl font-medium md:text-4xl">Siparişi tamamla</h1>
      <CheckoutForm
        customer={customer ? { email: customer.email, name: `${customer.firstName} ${customer.lastName}`, phone: customer.phone ?? "" } : null}
        addresses={saved.map((a) => ({ id: a.id, title: a.title, fullName: a.fullName, phone: a.phone, city: a.city, district: a.district, line: a.line }))}
        bankTransfer={{ enabled: site.bankTransfer.enabled && site.bankTransfer.accounts.length > 0, expiryHours: site.bankTransfer.expiryHours, discountPercent: transferDiscountPercent(site) }}
        installments={site.installments}
      />
    </div>
  );
}
