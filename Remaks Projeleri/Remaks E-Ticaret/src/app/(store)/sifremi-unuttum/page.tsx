import type { Metadata } from "next";
import { ForgotForm } from "@/components/account-forms";
import { AuthScene } from "@/components/auth-scene";

export const metadata: Metadata = { title: "Şifremi unuttum", robots: { index: false } };

export default function ForgotPage() {
  return (
    <AuthScene title="Şifremi unuttum" intro="E-postanı yaz, şifreni yenilemen için bağlantı gönderelim.">
      <ForgotForm />
    </AuthScene>
  );
}
