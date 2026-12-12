import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './db.ts';

/**
 * Elle girilen stok (üretim planı). Arayüz reports.ts'ten tarih yardımcıları aldığı için veritabanına
 * yazan kod ayrı dosyadadır; tarayıcı paketine Node modülleri girmesin.
 */

const MAX_CODE_LENGTH = 120;

/** Elle girilen stok. quantity null ise kayıt silinir. Hata metni döner, başarıda null. */
export function saveStock(db: DatabaseSync, body: unknown, nowMs: number): string | null {
  if (typeof body !== 'object' || body === null) return 'Geçersiz istek';
  const { sku, quantity } = body as Record<string, unknown>;
  if (typeof sku !== 'string' || !sku.trim() || sku.length > MAX_CODE_LENGTH) return 'Geçersiz stok kodu';
  if (quantity === null) {
    db.prepare('DELETE FROM stock_levels WHERE sku = ?').run(sku);
    return null;
  }
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 0 || quantity > 1_000_000) {
    return 'Stok 0 ile 1.000.000 arasında tam sayı olmalı';
  }
  db.prepare(`
    INSERT INTO stock_levels (sku, quantity, updated_at) VALUES (?, ?, ?)
    ON CONFLICT (sku) DO UPDATE SET quantity = excluded.quantity, updated_at = excluded.updated_at
  `).run(sku, quantity, nowMs);
  return null;
}

export const MAX_STOCK_ROWS = 5000;

export interface BulkStockResult {
  saved: number;
  errors: Array<{ sku: string; error: string }>;
}

/**
 * Excel'den toplu stok. Önce tüm satırlar denetlenir; hatalı satır varsa hiçbiri yazılmaz, böylece
 * yarım yüklenmiş bir dosya stokları karışık bırakmaz. Hepsi geçerliyse tek işlemde yazılır.
 */
export function saveStockBulk(db: DatabaseSync, body: unknown, nowMs: number): BulkStockResult | string {
  if (typeof body !== 'object' || body === null || !Array.isArray((body as Record<string, unknown>).items)) return 'Geçersiz istek';
  const items = (body as { items: unknown[] }).items;
  if (items.length === 0) return 'Dosyada stok satırı yok';
  if (items.length > MAX_STOCK_ROWS) return `Tek seferde en fazla ${MAX_STOCK_ROWS} satır yüklenebilir`;
  const errors: BulkStockResult['errors'] = [];
  const valid: Array<{ sku: string; quantity: number }> = [];
  for (const item of items) {
    const { sku, quantity } = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
    const code = typeof sku === 'string' ? sku.trim() : '';
    if (!code || code.length > MAX_CODE_LENGTH) errors.push({ sku: String(sku ?? ''), error: 'Geçersiz stok kodu' });
    else if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 0 || quantity > 1_000_000) {
      errors.push({ sku: code, error: 'Stok 0 ile 1.000.000 arasında tam sayı olmalı' });
    } else valid.push({ sku: code, quantity });
  }
  if (errors.length > 0) return { saved: 0, errors };
  const upsert = db.prepare(`
    INSERT INTO stock_levels (sku, quantity, updated_at) VALUES (?, ?, ?)
    ON CONFLICT (sku) DO UPDATE SET quantity = excluded.quantity, updated_at = excluded.updated_at
  `);
  inTransaction(db, () => {
    for (const { sku, quantity } of valid) upsert.run(sku, quantity, nowMs);
  });
  return { saved: valid.length, errors: [] };
}
