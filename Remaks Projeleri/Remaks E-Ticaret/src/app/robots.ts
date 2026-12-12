import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api", "/hesabim", "/odeme", "/siparis", "/sepet", "/karsilastir", "/ortak"] },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
