import type { DatabaseSync } from 'node:sqlite';
import { MARKETPLACES, productionGroup, type Marketplace, type ProductionGroup } from './domain.ts';

/**
 * Stok kodu ve ürün adı tutarlılık kontrolü. Pazaryerinin gönderdiği ham stok kodu kullanılır (panelde
 * yapılan eşleme değil), çünkü düzeltme pazaryerinde yapılacak. Tüm statüler sayılır.
 *
 * - Aynı kod, farklı ad: bir stok kodu birden çok ürün adıyla satılmış.
 * - Aynı ad, farklı kod: bir ürün adı birden çok stok koduyla satılmış.
 * - Kodu eksik ya da hatalı: boş, yalnızca Hepsiburada kodu (HB:), "merchantSku" yazısı ya da yalnızca rakam.
 *
 * Ad karşılaştırmasında büyük/küçük harf, virgül, fazla boşluk ve Trendyol'un eklediği "one size" yok sayılır.
 */

export interface Variant {
  /** Ad ya da kod; ekranda en sık görülen yazılışı. */
  value: string;
  marketplaces: Marketplace[];
  qty: number;
  lines: number;
  lastOrderAt: number | null;
}

export interface CodeConflict {
  code: string;
  group: ProductionGroup;
  /** Aynı mağazada birden çok ad var: kod büyük olasılıkla başka bir ürüne de verilmiş. */
  sameStore: boolean;
  qty: number;
  names: Variant[];
}

export interface NameConflict {
  name: string;
  /** Aynı mağazada birden çok kod var: ürün iki kez listelenmiş olabilir. */
  sameStore: boolean;
  qty: number;
  codes: Array<Variant & { group: ProductionGroup }>;
}

export interface BadCode {
  marketplace: Marketplace;
  code: string;
  problem: string;
  productName: string;
  qty: number;
  lastOrderAt: number | null;
}

export interface SkuAudit {
  generatedAt: number;
  codeConflicts: CodeConflict[];
  nameConflicts: NameConflict[];
  badCodes: BadCode[];
}

interface Row {
  marketplace: Marketplace;
  code: string;
  name: string;
  qty: number;
  lines: number;
  last: number | null;
}

export const normalizeName = (name: string) =>
  name
    .toLocaleLowerCase('tr')
    // Canlı veride görüldü: Trendyol aynı adı "… Beyaz RMTY0000013, one size" ve "… Beyaz, RMTY0000013," diye iki türlü gönderiyor.
    .replace(/\bone size\b/g, ' ')
    .replace(/[,;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const normalizeCode = (code: string) => code.trim().toLocaleUpperCase('en');

export function codeProblem(code: string): string | null {
  const trimmed = code.trim();
  if (!trimmed) return 'Stok kodu boş';
  if (trimmed.startsWith('HB:')) return 'Yalnızca Hepsiburada kodu geliyor (satıcı stok kodu boş)';
  if (trimmed.toLowerCase() === 'merchantsku') return 'Stok kodu yerine "merchantSku" yazılmış';
  if (/^\d+$/.test(trimmed)) return 'Yalnızca rakam: barkod girilmiş olabilir';
  return null;
}

/** Değerleri birleştirir; en çok kalemde görülen yazılış gösterilir. */
class Bucket {
  private spellings = new Map<string, number>();
  marketplaces = new Set<Marketplace>();
  qty = 0;
  lines = 0;
  last: number | null = null;

  add(spelling: string, row: Row) {
    this.spellings.set(spelling, (this.spellings.get(spelling) ?? 0) + row.lines);
    this.marketplaces.add(row.marketplace);
    this.qty += row.qty;
    this.lines += row.lines;
    if (row.last !== null && (this.last === null || row.last > this.last)) this.last = row.last;
  }

  variant(): Variant {
    const value = [...this.spellings].sort((a, b) => b[1] - a[1])[0]![0];
    return {
      value,
      marketplaces: MARKETPLACES.filter((m) => this.marketplaces.has(m)),
      qty: this.qty,
      lines: this.lines,
      lastOrderAt: this.last,
    };
  }
}

function nested(map: Map<string, Map<string, Bucket>>, outer: string, inner: string): Bucket {
  let byInner = map.get(outer);
  if (!byInner) map.set(outer, (byInner = new Map()));
  let bucket = byInner.get(inner);
  if (!bucket) byInner.set(inner, (bucket = new Bucket()));
  return bucket;
}

/** Aynı mağazada iki farklı değer var mı. */
const sameStore = (rows: Row[], key: (r: Row) => string) => {
  const seen = new Map<Marketplace, string>();
  for (const r of rows) {
    const k = key(r);
    const before = seen.get(r.marketplace);
    if (before !== undefined && before !== k) return true;
    seen.set(r.marketplace, k);
  }
  return false;
};

/** Çok satılan önce; eşitlikte alfabetik, böylece sıra her seferinde aynı. */
const byQty = (a: Variant, b: Variant) => b.qty - a.qty || a.value.localeCompare(b.value, 'tr');

export function buildSkuAudit(db: DatabaseSync, nowMs: number): SkuAudit {
  const rows = (
    db
      .prepare(`
        SELECT marketplace, raw_stock_code AS code, product_name AS name, SUM(quantity) AS qty, COUNT(*) AS lines,
               MAX(order_date) AS last
        FROM order_lines
        GROUP BY marketplace, raw_stock_code, product_name
      `)
      .all() as unknown as Row[]
  ).map((r) => ({ ...r, qty: Number(r.qty), lines: Number(r.lines) }));

  const valid = rows.filter((r) => codeProblem(r.code) === null && r.name.trim() !== '');

  // Kod → ad
  const namesByCode = new Map<string, Map<string, Bucket>>();
  const rowsByCode = new Map<string, Row[]>();
  const codeSpelling = new Map<string, Bucket>();
  for (const r of valid) {
    const code = normalizeCode(r.code);
    nested(namesByCode, code, normalizeName(r.name)).add(r.name.trim(), r);
    const codeRows = rowsByCode.get(code);
    if (codeRows) codeRows.push(r);
    else rowsByCode.set(code, [r]);
    let spelling = codeSpelling.get(code);
    if (!spelling) codeSpelling.set(code, (spelling = new Bucket()));
    spelling.add(r.code.trim(), r);
  }
  const codeConflicts: CodeConflict[] = [];
  for (const [code, names] of namesByCode) {
    if (names.size < 2) continue;
    const variants = [...names.values()].map((b) => b.variant()).sort(byQty);
    const display = codeSpelling.get(code)!.variant().value;
    codeConflicts.push({
      code: display,
      group: productionGroup(display),
      sameStore: sameStore(rowsByCode.get(code)!, (r) => normalizeName(r.name)),
      qty: variants.reduce((s, v) => s + v.qty, 0),
      names: variants,
    });
  }

  // Ad → kod
  const codesByName = new Map<string, Map<string, Bucket>>();
  const rowsByName = new Map<string, Row[]>();
  const nameSpelling = new Map<string, Bucket>();
  for (const r of valid) {
    const name = normalizeName(r.name);
    nested(codesByName, name, normalizeCode(r.code)).add(r.code.trim(), r);
    const nameRows = rowsByName.get(name);
    if (nameRows) nameRows.push(r);
    else rowsByName.set(name, [r]);
    let spelling = nameSpelling.get(name);
    if (!spelling) nameSpelling.set(name, (spelling = new Bucket()));
    spelling.add(r.name.trim(), r);
  }
  const nameConflicts: NameConflict[] = [];
  for (const [name, codes] of codesByName) {
    if (codes.size < 2) continue;
    const variants = [...codes.values()]
      .map((b) => {
        const v = b.variant();
        return { ...v, group: productionGroup(v.value) };
      })
      .sort(byQty);
    nameConflicts.push({
      name: nameSpelling.get(name)!.variant().value,
      sameStore: sameStore(rowsByName.get(name)!, (r) => normalizeCode(r.code)),
      qty: variants.reduce((s, v) => s + v.qty, 0),
      codes: variants,
    });
  }

  const badCodes: BadCode[] = [];
  const badBuckets = new Map<string, { row: Row; problem: string; qty: number; last: number | null }>();
  for (const r of rows) {
    const problem = codeProblem(r.code);
    if (!problem) continue;
    const key = `${r.marketplace}\u0000${r.code}\u0000${normalizeName(r.name)}`;
    const current = badBuckets.get(key);
    if (current) {
      current.qty += r.qty;
      if (r.last !== null && (current.last === null || r.last > current.last)) current.last = r.last;
    } else badBuckets.set(key, { row: r, problem, qty: r.qty, last: r.last });
  }
  for (const { row, problem, qty, last } of badBuckets.values()) {
    badCodes.push({ marketplace: row.marketplace, code: row.code, problem, productName: row.name, qty, lastOrderAt: last });
  }

  // Aynı mağazadaki çakışmalar daha kesin hatadır; önce onlar, sonra en çok satılan.
  const bySeverity = <T extends { sameStore: boolean; qty: number }>(a: T, b: T) => Number(b.sameStore) - Number(a.sameStore) || b.qty - a.qty;
  return {
    generatedAt: nowMs,
    codeConflicts: codeConflicts.sort(bySeverity),
    nameConflicts: nameConflicts.sort(bySeverity),
    badCodes: badCodes.sort((a, b) => b.qty - a.qty),
  };
}
