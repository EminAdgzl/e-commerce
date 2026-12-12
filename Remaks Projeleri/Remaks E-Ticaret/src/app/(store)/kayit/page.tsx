import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/account-forms";
import { AuthScene } from "@/components/auth-scene";
import { cookies } from "next/headers";
import { getCurrentCustomer, REFERRAL_COOKIE, safeReturnPath } from "@/lib/customer-auth";
import { earnRules } from "@/lib/points";
import { getSiteSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Üye ol", robots: { index: false } };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ sonra?: string }> }) {
  const returnTo = safeReturnPath((await searchParams).sonra);
  if (await getCurrentCustomer()) redirect(returnTo);
  const site = await getSiteSettings();
  const rules = site.loyalty.enabled ? earnRules(site.loyalty) : [];
  // Davet bağlantısıyla geldiyse kazanacağı ödül en üstte söylenir.
  const invited = site.loyalty.enabled && site.loyalty.referralFriendPoints > 0 && /^REMI-[A-Z0-9]{6}$/.test((await cookies()).get(REFERRAL_COOKIE)?.value ?? "");
  return (
    <AuthScene title="Üye ol">
      {invited && (
        <div className="mb-3 rounded-2xl bg-[#14532d] p-3.5 text-[15px] text-white">
          <p className="font-semibold text-[#facc15]">Bir arkadaşının davetiyle geldin</p>
          <p className="mt-0.5 text-white/85">Üye ol, ilk siparişin teslim edilince cüzdanına {site.loyalty.referralFriendPoints} RemiPara yüklensin.</p>
        </div>
      )}
      {rules.length > 0 && (
        <div className="mb-4 rounded-2xl bg-green-50 p-3.5 text-[15px] text-[#14532d]">
          <p className="font-semibold">RemiPara kazan, indirim olarak harca: 1 RemiPara = 1 TL</p>
          <ul className="mt-1 space-y-0.5">{rules.map((rule) => <li key={rule}>{rule}</li>)}</ul>
        </div>
      )}
      <RegisterForm returnTo={returnTo} />
    </AuthScene>
  );
}
