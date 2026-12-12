import type { NextConfig } from "next";

// Tüm sayfalara eklenen güvenlik başlıkları.
const securityHeaders = [
  // Site başka bir sitenin içine gömülemez (yönetici paneline tıklama tuzağı engeli).
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
  // Dosya türü tahmini kapalı: yüklenen dosya başka türmüş gibi çalıştırılamaz.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Dışarı giden bağlantılarda tam adres (sipariş ?k= anahtarı) sızmaz.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self)" },
  // Yalnızca https üzerinden geldiğinde tarayıcı dikkate alır; http'de (geliştirme) yok sayılır.
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const config: NextConfig = {
  serverExternalPackages: ["exceljs", "nodemailer"],
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Uygulama arka plan betiği önbelleğe alınmaz: güncellemesi hemen gelsin.
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
};

export default config;
