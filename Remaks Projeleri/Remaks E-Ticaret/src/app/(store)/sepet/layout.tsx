import type { Metadata } from "next";

export const metadata: Metadata = { title: "Sepetim", robots: { index: false } };

export default function CartLayout({ children }: { children: React.ReactNode }) {
  return children;
}
