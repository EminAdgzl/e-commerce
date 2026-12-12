import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ResetForm } from "@/components/account-forms";
import { AuthScene } from "@/components/auth-scene";

export const metadata: Metadata = { title: "Şifre yenile", robots: { index: false }, referrer: "no-referrer" };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  if (!t) notFound();
  return (
    <AuthScene title="Yeni şifre belirle">
      <ResetForm token={t} />
    </AuthScene>
  );
}
