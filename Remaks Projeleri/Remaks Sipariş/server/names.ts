import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './db.ts';
import { MARKETPLACES, type Marketplace } from './domain.ts';
import { nameKey, nameResolver, type NameRow } from './nameTemplate.ts';

export { nameResolver };

/**
 * Ürün isimleri: stok kodu → depoda kullanılan gerçek ad. Kaynak şablon Excel'i ("sablon") ya da paneldeki
 * "Ürün isimleri" sayfasında elle yazılan isimdir ("elle"). Şablon yeniden yüklenince elle yazılanlar korunur.
 * Excel'deki "İsim" sütunu ve pivot tablo buradan dolar; bulunamayan kod "Yok" yazılır.
 */

export type NameSource = 'sablon' | 'elle';

export interface ProductName {
  code: string;
  name: string;
  source: NameSource;
  updatedAt: number;
  updatedBy: string | null;
}

export interface MissingCode {
  code: string;
  productName: string;
  marketplaces: Marketplace[];
  /** Toplanacak (onay bekleyen ya da işlemdeki) adet. */
  openQty: number;
  /** Son 60 günde toplam adet. */
  qty: number;
  lastOrderAt: number | null;
}

export interface ImportResult {
  read: number;
  added: number;
  changed: number;
  removed: number;
  /** Panelde elle yazıldığı için şablondaki adla değiştirilmeyenler. */
  keptManual: number;
  /** Şablonda aynı kodun farklı isimle tekrar geçtiği satırlar; ilk isim kullanılır. */
  conflicts: Array<{ code: string; kept: string; ignored: string }>;
}

const MAX_NAME = 200;
const MAX_CODE = 100;
const MAX_IMPORT_ROWS = 50_000;
const MISSING_LOOKBACK_MS = 60 * 86_400_000;

interface NameRowDb {
  code: string;
  name: string;
  source: NameSource;
  updated_at: number;
  updated_by: string | null;
}

export function listNames(db: DatabaseSync): ProductName[] {
  return (db.prepare('SELECT * FROM product_names ORDER BY code').all() as unknown as NameRowDb[]).map((r) => ({
    code: r.code,
    name: r.name,
    source: r.source,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by,
  }));
}

/** Son 60 günde ya da hâlâ toplanacak siparişlerde geçen, ismi tanımlı olmayan stok kodları; en çok adet üstte. */
export function missingCodes(db: DatabaseSync, nowMs: number): MissingCode[] {
  const resolve = nameResolver(db);
  const rows = db
    .prepare(`
      SELECT marketplace, raw_stock_code, product_name, quantity, panel_status, order_date, first_seen_at
      FROM order_lines
      WHERE raw_stock_code <> '' AND (COALESCE(order_date, first_seen_at) > ? OR panel_status IN ('ONAY_BEKLIYOR', 'ISLEMDE'))
    `)
    .all(nowMs - MISSING_LOOKBACK_MS) as unknown as Array<{
    marketplace: Marketplace;
    raw_stock_code: string;
    product_name: string;
    quantity: number;
    panel_status: string;
    order_date: number | null;
    first_seen_at: number;
  }>;
  const byKey = new Map<string, MissingCode & { seen: Set<Marketplace>; nameAt: number }>();
  for (const r of rows) {
    if (resolve(r.raw_stock_code) !== null) continue;
    const key = nameKey(r.raw_stock_code);
    const at = r.order_date ?? r.first_seen_at;
    let item = byKey.get(key);
    if (!item) {
      item = { code: r.raw_stock_code.trim(), productName: r.product_name, marketplaces: [], openQty: 0, qty: 0, lastOrderAt: null, seen: new Set(), nameAt: at };
      byKey.set(key, item);
    }
    item.seen.add(r.marketplace);
    item.qty += r.quantity;
    if (r.panel_status === 'ONAY_BEKLIYOR' || r.panel_status === 'ISLEMDE') item.openQty += r.quantity;
    if (item.lastOrderAt === null || at > item.lastOrderAt) item.lastOrderAt = at;
    // Pazaryerindeki ürün adının en yenisi gösterilir.
    if (at >= item.nameAt && r.product_name) {
      item.productName = r.product_name;
      item.nameAt = at;
    }
  }
  return [...byKey.values()]
    .map(({ seen, nameAt: _nameAt, ...item }) => ({ ...item, marketplaces: MARKETPLACES.filter((m) => seen.has(m)) }))
    .sort((a, b) => b.openQty - a.openQty || b.qty - a.qty || a.code.localeCompare(b.code, 'tr'));
}

const text = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  // PDF'ten kopyalanan "Raﬂı" gibi birleşik harfler düz yazıya çevrilir; yoksa pivotta ayrı isim sayılırdı.
  const clean = value.normalize('NFKC').replace(/\s+/g, ' ').trim();
  return clean && clean.length <= max ? clean : null;
};

/** Panelden tek isim yazma ya da düzeltme; şablondan gelen isim düzeltilirse elle yazılmış sayılır. */
export function saveName(db: DatabaseSync, body: unknown, nowMs: number, actor: string): string | null {
  const b = (body ?? {}) as { code?: unknown; name?: unknown };
  const code = text(b.code, MAX_CODE);
  if (!code) return 'Stok kodu boş ya da çok uzun.';
  const name = text(b.name, MAX_NAME);
  if (!name) return `İsim boş olamaz ve en fazla ${MAX_NAME} karakter olabilir.`;
  db.prepare(`
    INSERT INTO product_names (code, name, source, updated_at, updated_by) VALUES (?, ?, 'elle', ?, ?)
    ON CONFLICT (code) DO UPDATE SET name = excluded.name, source = 'elle', updated_at = excluded.updated_at, updated_by = excluded.updated_by
  `).run(nameKey(code), name, nowMs, actor);
  return null;
}

/** Yalnızca elle yazılan isim silinir; şablondan gelen isim şablon yeniden yüklenince geri gelirdi. */
export function deleteName(db: DatabaseSync, body: unknown): string | null {
  const code = text((body as { code?: unknown } | null)?.code, MAX_CODE);
  if (!code) return 'Stok kodu eksik.';
  const row = db.prepare('SELECT source FROM product_names WHERE code = ?').get(nameKey(code)) as { source: NameSource } | undefined;
  if (!row) return 'Bu kodun ismi zaten tanımlı değil.';
  if (row.source !== 'elle') return 'Şablondan gelen isim silinemez; düzeltin ya da şablonda değiştirip yeniden yükleyin.';
  db.prepare('DELETE FROM product_names WHERE code = ?').run(nameKey(code));
  return null;
}

/**
 * Şablon yükleme: şablondan gelen eski isimlerin yerini yeni liste alır, panelde elle yazılan isimlere dokunulmaz.
 * Aynı kod şablonda iki kez geçerse ilk satırdaki isim kullanılır ve çakışma raporlanır.
 */
export function importNames(db: DatabaseSync, body: unknown, nowMs: number, actor: string): ImportResult | string {
  const input = (body as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(input) || input.length === 0) return 'Dosyada stok kodu ve isim bulunamadı.';
  if (input.length > MAX_IMPORT_ROWS) return `Dosyada en fazla ${MAX_IMPORT_ROWS.toLocaleString('tr-TR')} satır olabilir.`;

  const incoming = new Map<string, string>();
  const conflicts: ImportResult['conflicts'] = [];
  for (const raw of input as Array<Partial<NameRow>>) {
    const code = text(raw?.code, MAX_CODE);
    const name = text(raw?.name, MAX_NAME);
    if (!code || !name) continue;
    const key = nameKey(code);
    const kept = incoming.get(key);
    if (kept === undefined) incoming.set(key, name);
    else if (kept !== name) conflicts.push({ code, kept, ignored: name });
  }
  if (incoming.size === 0) return 'Dosyada stok kodu ve isim bulunamadı.';

  return inTransaction(db, () => {
    const existing = new Map(
      (db.prepare('SELECT code, name, source FROM product_names').all() as unknown as Array<{ code: string; name: string; source: NameSource }>).map((r) => [r.code, r]),
    );
    const result: ImportResult = { read: incoming.size, added: 0, changed: 0, removed: 0, keptManual: 0, conflicts };
    const insert = db.prepare(`INSERT INTO product_names (code, name, source, updated_at, updated_by) VALUES (?, ?, 'sablon', ?, ?)`);
    const update = db.prepare(`UPDATE product_names SET name = ?, updated_at = ?, updated_by = ? WHERE code = ?`);
    const remove = db.prepare(`DELETE FROM product_names WHERE code = ?`);
    for (const [code, name] of incoming) {
      const old = existing.get(code);
      if (!old) {
        insert.run(code, name, nowMs, actor);
        result.added++;
      } else if (old.source === 'elle') {
        if (old.name !== name) result.keptManual++;
      } else if (old.name !== name) {
        update.run(name, nowMs, actor, code);
        result.changed++;
      }
    }
    for (const [code, old] of existing) {
      if (old.source === 'sablon' && !incoming.has(code)) {
        remove.run(code);
        result.removed++;
      }
    }
    return result;
  });
}
