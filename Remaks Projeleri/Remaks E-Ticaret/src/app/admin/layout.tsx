import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Yönetim paneli", template: "%s | Remaks panel" },
  robots: { index: false, follow: false },
};

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
