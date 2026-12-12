/**
 * Ürün isim şablonu (Exceller\şablon.xlsx): stok kodu → depoda kullanılan gerçek ürün adı.
 * Tarayıcı da sunucu da kullanır; bu yüzden Node modülü içe aktarmaz.
 */

import type { DatabaseSync } from 'node:sqlite';

export interface NameRow {
  code: string;
  name: string;
}

/**
 * Eşleme anahtarı: boşluklar sadeleşir, büyük harfe çevrilir, İ/ı/i farkı kalkar.
 * Pazaryerine "kitaplık" ya da "KİTAPLIK" yazılmış kod aynı ürüne bağlanır.
 */
export const nameKey = (code: string): string =>
  code
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase()
    .replace(/İ/g, 'I');

/** Stok kodunun sonundaki "_1", "_3" gibi ekler aynı ürünün başka ilanıdır (Fiyat Takip'teki kural). */
export const baseNameKey = (key: string): string => key.replace(/_\d+$/, '');

const lower = (value: string) => value.toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();

/** Excel hücresi metin, sayı, formül sonucu ya da zengin metin olabilir. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    const v = value as { result?: unknown; richText?: Array<{ text: string }>; text?: unknown };
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('').trim();
    if (v.result !== undefined) return cellText(v.result);
    if (typeof v.text === 'string') return v.text.trim();
    return '';
  }
  return String(value).trim();
}

const isCodeHeader = (h: string) => h === 'kod' || h === 'stok kodu' || h === 'ürün kodu';
const isNameHeader = (h: string) => h.includes('isim') || h.includes('ismi') || h === 'ürün adı' || h === 'gerçek isim';
const isBarcodeHeader = (h: string) => h.startsWith('barkod');

export interface NameSheet {
  name: string;
  rows: unknown[][];
}

export interface ParsedNames {
  rows: NameRow[];
  /** Kod ve isim sütunu bulunan sayfalar. */
  sheets: string[];
}

/**
 * Her sayfada ilk 30 satırda "KOD" (ya da "Stok kodu") ve "ürün ismi" başlıklı satırı arar; altındaki satırlardan
 * kod → isim listesi çıkarır. "BARKOD NO" sütunu varsa o kod da aynı isme bağlanır. Başlığı olmayan sayfalar
 * (parça listeleri) atlanır.
 */
export function parseNameSheets(sheets: NameSheet[]): ParsedNames {
  const rows: NameRow[] = [];
  const used: string[] = [];
  for (const sheet of sheets) {
    const headerIndex = sheet.rows.slice(0, 30).findIndex((row) => {
      const cells = row.map((c) => lower(cellText(c)));
      return cells.some(isCodeHeader) && cells.some(isNameHeader);
    });
    if (headerIndex < 0) continue;
    const header = sheet.rows[headerIndex]!.map((c) => lower(cellText(c)));
    const codeCol = header.findIndex(isCodeHeader);
    const nameCol = header.findIndex(isNameHeader);
    const barcodeCol = header.findIndex(isBarcodeHeader);
    used.push(sheet.name);
    for (const row of sheet.rows.slice(headerIndex + 1)) {
      const name = cellText(row[nameCol]).replace(/\s+/g, ' ');
      if (!name) continue;
      const code = cellText(row[codeCol]);
      if (code) rows.push({ code, name });
      const barcode = barcodeCol >= 0 ? cellText(row[barcodeCol]) : '';
      if (barcode && barcode !== code) rows.push({ code: barcode, name });
    }
  }
  return { rows, sheets: used };
}

/**
 * Stok kodunun ismini bulur: önce kodun kendisi, sonra "_1" gibi eki atılmış hâli.
 * Burada durur çünkü board.ts tarayıcı paketine de girer; names.ts ise veritabanı modülünü çeker.
 */
export function nameResolver(db: DatabaseSync): (rawStockCode: string) => string | null {
  const map = new Map((db.prepare('SELECT code, name FROM product_names').all() as unknown as Array<{ code: string; name: string }>).map((r) => [r.code, r.name]));
  return (raw) => {
    const key = nameKey(raw);
    if (!key) return null;
    return map.get(key) ?? map.get(baseNameKey(key)) ?? null;
  };
}
