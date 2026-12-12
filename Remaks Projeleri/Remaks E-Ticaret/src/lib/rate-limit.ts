/**
 * Basit bellek içi hız sınırı (tek sunucu süreci için). Sunucu yeniden başlayınca sıfırlanır;
 * kesin güvenlik değil, kötüye kullanımı pahalı hale getirmek içindir.
 */
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_KEYS = 50_000;

/** `key` için pencere içinde `limit` hakkı varsa true döner ve bir hak düşer. */
export function takeToken(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size >= MAX_KEYS) sweep(now);
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

function sweep(now: number) {
  for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
  // Hâlâ doluysa en eski anahtarlar atılır: bellek sınırsız büyümez.
  if (buckets.size >= MAX_KEYS) {
    let drop = Math.ceil(MAX_KEYS / 10);
    for (const key of buckets.keys()) {
      buckets.delete(key);
      if (--drop <= 0) break;
    }
  }
}
