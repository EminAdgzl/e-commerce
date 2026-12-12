// Adet için iş kuralı sınırı yok: müşteri istediği kadar alır. Bu üst değer yalnızca teknik bir
// güvenlik bariyeridir (yanlışlıkla yazılan dev sayılar ve kötü niyetli istekler tutar taşırmasın).
export const QTY_LIMIT = 9999;

// Telefonda adede dokununca açılan listede gösterilen seçenek sayısı; fazlası elle yazılır.
export const QTY_PICK_UP_TO = 100;

/** Elle yazılan adedi temizler: boş/bozuk değer 1 olur, üst bariyer aşılmaz. */
export function cleanQuantity(value: unknown) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, QTY_LIMIT);
}
