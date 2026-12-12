import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Ödeme sonucu", robots: { index: false } };

export default function UnverifiedPaymentPage() {
  return (
    <div className="mx-auto max-w-lg px-4 pt-12 text-center">
      <h1 className="text-3xl font-medium">Ödeme sonucunu doğrulayamadık.</h1>
      <p className="mt-3 text-muted">
        Tekrar ödeme yapmadan önce kartını ve e-postanı kontrol et. Ödemen alındıysa siparişini kısa süre içinde onaylayacağız.
      </p>
      <Link href="/" className="btn btn-primary mt-5">Ana sayfaya dön</Link>
    </div>
  );
}
