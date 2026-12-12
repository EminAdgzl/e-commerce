import { PasswordForm, ProfileForm } from "@/components/account-forms";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { customers } from "@/db/schema";
import { requireCustomer } from "@/lib/customer-auth";
import { getSiteSettings } from "@/lib/settings";

export default async function ProfilePage() {
  const customer = await requireCustomer("/hesabim/bilgilerim");
  const [[extra], site] = await Promise.all([db.select({ birthDate: customers.birthDate }).from(customers).where(eq(customers.id, customer.id)), getSiteSettings()]);
  return (
    <>
      <h1 className="font-display text-2xl font-semibold">Bilgilerim</h1>
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <section className="rounded-[20px] border border-line bg-white p-5">
          <ProfileForm
            customer={{
              firstName: customer.firstName,
              lastName: customer.lastName,
              email: customer.email,
              phone: customer.phone,
              marketing: customer.marketingConsentAt !== null,
              birthDate: extra?.birthDate ?? null,
            }}
            birthdayGift={site.loyalty.enabled ? site.loyalty.birthdayPoints : 0}
          />
        </section>
        <section className="rounded-[20px] border border-line bg-white p-5" aria-labelledby="sifre">
          <h2 id="sifre" className="mb-3 text-xl font-medium">Şifre değiştir</h2>
          <PasswordForm />
        </section>
      </div>
    </>
  );
}
