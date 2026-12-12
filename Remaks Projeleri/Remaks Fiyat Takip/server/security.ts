import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Her yanıta eklenen güvenlik başlıkları.
 * - Panel başka bir sitenin içine çerçeve olarak gömülemez (tıklama tuzağı).
 * - Tarayıcı dosya türünü tahmin etmez; adres başka sitelere gönderilmez.
 * - HTTPS ile çalışırken tarayıcı bir yıl boyunca paneli yalnızca HTTPS ile açar.
 * Betik kaynağı kısıtlanmaz: Excel ve PDF kütüphaneleri çalışırken kod üretiyor.
 */
export function securityHeaders(https: boolean): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
    'Referrer-Policy': 'no-referrer',
    ...(https && { 'Strict-Transport-Security': 'max-age=31536000' }),
  };
}

/** Windows'ta dosya değil aygıt anlamına gelen adlar (CON, NUL, COM1, CON.js...); statik dosya olarak hiç açılmaz. */
const RESERVED_WINDOWS_NAME = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\..*)?$/i;

/** Statik dosya yolunda tehlikeli parça var mı: Windows aygıt adı, NUL karakteri, alternatif veri akışı (":"). */
export function unsafeStaticPath(pathname: string): boolean {
  if (pathname.includes('\0') || pathname.includes(':')) return true;
  return pathname.split(/[\\/]/).some((part) => RESERVED_WINDOWS_NAME.test(part.replace(/[. ]+$/, '')));
}

/** Parolaları uzunluğu da zamanlamayla ele vermeden karşılaştırır. */
export function sameSecret(supplied: string, expected: string): boolean {
  const a = createHash('sha256').update(supplied).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b) && supplied.length === expected.length;
}

/**
 * Büyük istek gövdeleri (iade reddi dosyaları) için toplam bellek sınırı.
 * Her istek okuduğu kadarını ayırır, bitince geri verir; toplam sınırı aşan istek reddedilir.
 */
export interface ByteBudget {
  take(bytes: number): boolean;
  give(bytes: number): void;
  inUse(): number;
}

export function createByteBudget(limit: number): ByteBudget {
  let used = 0;
  return {
    take(bytes) {
      if (used + bytes > limit) return false;
      used += bytes;
      return true;
    },
    give(bytes) {
      used = Math.max(0, used - bytes);
    },
    inUse: () => used,
  };
}

/** Aynı anda çalışan en fazla `limit` iş; fazlası beklemeden reddedilir (ör. şifre özeti hesaplama). */
export function createGate(limit: number) {
  let running = 0;
  return {
    async run<T>(work: () => Promise<T>, busy: () => T): Promise<T> {
      if (running >= limit) return busy();
      running++;
      try {
        return await work();
      } finally {
        running--;
      }
    },
  };
}
