import type { MetadataRoute } from "next";

/** Siteyi telefona uygulama gibi eklemek için (PWA). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Remaks Mobilya",
    short_name: "Remaks",
    description: "Demonte dolap, kitaplık ve raflar. Ölçüne göre bul, evine yerleştir, kapına gelsin.",
    lang: "tr",
    start_url: "/?kaynak=uygulama",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#1c1917",
    theme_color: "#1c1917",
    categories: ["shopping", "lifestyle"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Sepetim", url: "/sepet", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Ölçüye göre bul", url: "/olcuye-gore", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Siparişlerim", url: "/hesabim", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
