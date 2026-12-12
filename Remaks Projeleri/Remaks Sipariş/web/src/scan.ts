import { matchOrderNumbers, parseOrderNumbers, type CargoRow } from './cargoView.ts';

/**
 * İş ekranlarının ortak düzeni (Etiket yazdır, Kargo değiştir, Paket böl): üstte numara okutma kutusu,
 * iş durumuna göre sekmeler, tablo ve altta hep görünen tek ana düğmeli işlem çubuğu.
 */

export interface ScanOutcome {
  /** Seçime yeni eklenen paketler. */
  added: number;
  /** Zaten seçili olduğu için değişmeyenler. */
  already: number;
  /** Bulunan ama şu an seçilemeyen siparişler ve sebebi. */
  blocked: Array<{ orderNumber: string; reason: string }>;
  /** Açık siparişlerde olmayan numaralar. */
  missing: string[];
}

/** Okutulan ya da yapıştırılan numaraların seçime etkisi; tek satırlık özet metni. */
export function scanSummary(outcome: ScanOutcome): { tone: 'ok' | 'warn' | 'bad'; text: string } {
  const parts: string[] = [];
  if (outcome.added > 0) parts.push(`${outcome.added} paket eklendi`);
  if (outcome.already > 0) parts.push(`${outcome.already} paket zaten seçiliydi`);
  if (outcome.blocked.length > 0) parts.push(`${outcome.blocked.length} sipariş şu an seçilemez`);
  if (outcome.missing.length > 0) parts.push(`${outcome.missing.length} numara bulunamadı`);
  const tone = outcome.added + outcome.already === 0 ? 'bad' : outcome.blocked.length + outcome.missing.length > 0 ? 'warn' : 'ok';
  return { tone, text: parts.length > 0 ? `${parts.join(', ')}.` : 'Numara okunamadı.' };
}

/**
 * Numaraları açık paketlerde arar. Seçilebilenlerin anahtarlarını ve özeti döner; seçimi silmez, ekler.
 * blockReason: paket şu an seçilemiyorsa sebebi (kilit, paketlenmemiş...), seçilebiliyorsa null.
 */
export function scanRows(
  rows: CargoRow[],
  text: string,
  selected: ReadonlySet<string>,
  blockReason: (row: CargoRow) => string | null,
): { keys: string[]; outcome: ScanOutcome } | null {
  const numbers = parseOrderNumbers(text);
  if (numbers.length === 0) return null;
  const { matched, missing } = matchOrderNumbers(rows, numbers);
  const free = matched.filter((r) => blockReason(r) === null);
  const blocked = matched.filter((r) => blockReason(r) !== null).map((r) => ({ orderNumber: r.orderNumber, reason: blockReason(r)! }));
  const fresh = free.filter((r) => !selected.has(r.key));
  return {
    keys: free.map((r) => r.key),
    outcome: { added: fresh.length, already: free.length - fresh.length, blocked, missing },
  };
}
