/** Sitenin dışarıdan görünen adresi. E-posta ve SEO bağlantıları buradan üretilir. */
export function siteUrl() {
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

/** Site yalnızca bu bilgisayarda mı açık (geliştirme)? Gerçek alan adında false döner. */
export function isLocalSite() {
  try {
    const host = new URL(siteUrl()).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");
  } catch {
    return false;
  }
}

/** Oturum çerezleri https adreste veya yayın modunda her zaman Secure gönderilir. */
export function secureCookies() {
  return process.env.NODE_ENV === "production" || siteUrl().startsWith("https://");
}

/**
 * İstemci adresi. Sunucunun önündeki nginx `X-Real-IP` başlığını gerçek adresle yazmalıdır
 * (proxy_set_header X-Real-IP $remote_addr). Yoksa X-Forwarded-For'un en sağdaki değeri,
 * yani vekilin eklediği adres kullanılır. Soldaki değerleri istemci uydurabilir.
 */
export function clientIp(headers: Headers) {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const hops = (headers.get("x-forwarded-for") ?? "").split(",").map((hop) => hop.trim()).filter(Boolean);
  return hops.at(-1) ?? null;
}

/**
 * Kullanıcının gönderdiği "dönüş" adresini site içi bir yola indirger. Adres sitenin kendi
 * kökenine göre çözülür; farklı bir alana (//, \, sekme/satır sonu hileleri dahil) gidiyorsa reddedilir.
 */
export function sameSitePath(value: unknown, fallback: string) {
  if (typeof value !== "string" || !value.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(value)) return fallback;
  try {
    const base = new URL("http://site.invalid");
    const url = new URL(value, base);
    if (url.origin !== base.origin) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
