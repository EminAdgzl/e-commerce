import type { AnswerTemplate } from '../../server/templates.ts';

/** Listede bir öğeyi from konumundan to konumuna taşır (yeni dizi döner). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item === undefined) return next;
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

/** En çok kullanılan üstte; eşit kullanımda mevcut sıra korunur. */
export const byUse = (list: readonly AnswerTemplate[]): AnswerTemplate[] =>
  list
    .map((t, i) => ({ t, i }))
    .sort((a, b) => b.t.useCount - a.t.useCount || a.i - b.i)
    .map(({ t }) => t);
