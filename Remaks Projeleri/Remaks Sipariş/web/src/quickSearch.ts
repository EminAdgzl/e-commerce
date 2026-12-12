import type { BoardGroup, BoardLine } from '../../server/board.ts';
import { URGENCY_RANK, type Marketplace } from '../../server/domain.ts';

/**
 * Üst çubuktaki hızlı arama: sipariş no, kargo kodu, stok kodu, ürün ya da müşteri adıyla panelde açık olan siparişi bulur.
 * Sonuç sipariş başına tek satırdır; aynı siparişin birkaç kalemi tek satırda toplanır.
 */

export interface OrderHit {
  key: string;
  marketplace: Marketplace;
  orderNumber: string;
  lines: BoardLine[];
  /** Neyle eşleştiği; kullanıcıya "kargo kodu" gibi gösterilir. */
  matchedBy: MatchField;
  /** Eşleşen değer: kargo kodu ya da stok kodu aramasında hangi paketin/kalemin bulunduğu görünsün. */
  matchedText: string;
}

export type MatchField = 'siparis' | 'kargoKodu' | 'stok' | 'urun' | 'musteri';

export const MATCH_LABEL: Record<MatchField, string> = {
  siparis: 'Sipariş no',
  kargoKodu: 'Kargo kodu',
  stok: 'Stok kodu',
  urun: 'Ürün',
  musteri: 'Müşteri',
};

export const MIN_QUERY = 2;

const lower = (value: string) => value.toLocaleLowerCase('tr');

/** Kod alanlarında boşluk ve tire farkı aranmaz; "7300 123" ile "7300123" aynı sayılır. */
const compact = (value: string) => lower(value).replace(/[\s-]+/g, '');

/** Küçük puan önce gelir: tam eşleşme, sonra başlangıç, sonra içinde geçme; kodlar addan önce. */
function scoreLine(line: BoardLine, query: string, queryCompact: string): { score: number; field: MatchField; text: string } | null {
  const codes: [MatchField, string][] = [
    ['siparis', line.orderNumber],
    ['kargoKodu', line.cargoCode],
    ['stok', line.rawStockCode],
  ];
  let best: { score: number; field: MatchField; text: string } | null = null;
  const consider = (score: number, field: MatchField, text: string) => {
    if (!best || score < best.score) best = { score, field, text };
  };
  for (const [field, raw] of codes) {
    if (!raw || !queryCompact) continue;
    const value = compact(raw);
    if (value === queryCompact) consider(0, field, raw);
    else if (value.startsWith(queryCompact)) consider(1, field, raw);
    else if (value.includes(queryCompact)) consider(2, field, raw);
  }
  const names: [MatchField, string][] = [
    ['urun', `${line.displayName ?? ''} ${line.productName}`],
    ['musteri', line.customerName],
  ];
  for (const [field, raw] of names) {
    if (raw && lower(raw).includes(query)) consider(3, field, raw.trim());
  }
  return best;
}

export function searchOrders(groups: readonly BoardGroup[], rawQuery: string, limit = 8): { hits: OrderHit[]; total: number } {
  const query = lower(rawQuery.trim().replace(/\s+/g, ' '));
  if (query.length < MIN_QUERY) return { hits: [], total: 0 };
  const queryCompact = compact(query);

  // Önce eşleşen siparişler bulunur, sonra her siparişin bütün kalemleri toplanır.
  const byOrder = new Map<string, OrderHit & { score: number; urgency: number; deadline: number }>();
  for (const group of groups) {
    for (const line of group.lines) {
      const match = scoreLine(line, query, queryCompact);
      if (!match) continue;
      const key = `${line.marketplace}|${line.orderNumber}`;
      const hit = byOrder.get(key);
      if (!hit) {
        byOrder.set(key, { key, marketplace: line.marketplace, orderNumber: line.orderNumber, lines: [], matchedBy: match.field, matchedText: match.text, score: match.score, urgency: Infinity, deadline: Infinity });
      } else if (match.score < hit.score) {
        hit.score = match.score;
        hit.matchedBy = match.field;
        hit.matchedText = match.text;
      }
    }
  }
  for (const group of groups) {
    for (const line of group.lines) {
      const hit = byOrder.get(`${line.marketplace}|${line.orderNumber}`);
      if (!hit || hit.lines.some((l) => l.lineId === line.lineId)) continue;
      hit.lines.push(line);
      hit.urgency = Math.min(hit.urgency, URGENCY_RANK[line.urgency]);
      hit.deadline = Math.min(hit.deadline, line.deadlineAt ?? Infinity);
    }
  }

  const sorted = [...byOrder.values()].sort(
    (a, b) => a.score - b.score || a.urgency - b.urgency || a.deadline - b.deadline || a.orderNumber.localeCompare(b.orderNumber, 'tr'),
  );
  return {
    total: sorted.length,
    hits: sorted.slice(0, limit).map(({ score: _s, urgency: _u, deadline: _d, ...hit }) => hit),
  };
}
