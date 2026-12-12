import type { Metadata } from "next";
import { Outfit, Work_Sans } from "next/font/google";
import { getSiteSettings } from "@/lib/settings";
import { siteUrl } from "@/lib/site-url";
import "./globals.css";

const outfit = Outfit({ subsets: ["latin", "latin-ext"], variable: "--font-outfit" });
const work = Work_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-work" });

export async function generateMetadata(): Promise<Metadata> {
  const { seo } = await getSiteSettings();
  return {
    metadataBase: new URL(siteUrl()),
    title: { default: seo.siteTitle, template: `%s | ${seo.siteTitle}` },
    description: seo.siteDescription,
    openGraph: { type: "website", locale: "tr_TR", siteName: seo.siteTitle, title: seo.siteTitle, description: seo.siteDescription },
    twitter: { card: "summary_large_image" },
  };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" className={`${outfit.variable} ${work.variable}`}>
      <body>{children}</body>
    </html>
  );
}
