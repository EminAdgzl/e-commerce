import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/account-forms";
import { AuthScene } from "@/components/auth-scene";
import { getCurrentCustomer, safeReturnPath } from "@/lib/customer-auth";

export const metadata: Metadata = { title: "Giriş yap", robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ sonra?: string; yenilendi?: string }> }) {
  const params = await searchParams;
  const returnTo = safeReturnPath(params.sonra);
  if (await getCurrentCustomer()) redirect(returnTo);
  return (
    <AuthScene title="Giriş yap">
      <LoginForm returnTo={returnTo} notice={params.yenilendi ? "Şifren yenilendi, yeni şifrenle giriş yap." : undefined} />
    </AuthScene>
  );
}
