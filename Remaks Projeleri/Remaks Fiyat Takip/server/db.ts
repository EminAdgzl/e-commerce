import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Tablolar. Fiyatlar kuruş (INTEGER) tutulur.
 * - listings: pazaryerinden okunan son hali (her çekimde güncellenir).
 * - price_history: fiyat değiştikçe bir satır (çekimde ya da panelden gönderimde).
 * - products: stok kodu başına elle girilen maliyet, taban ve tavan fiyat.
 * - sku_map: pazaryerindeki stok kodunu başka bir ana koda bağlama (yanlış yazılmış kodlar).
 * - price_jobs / price_job_items: panelden gönderilen fiyat değişiklikleri ve sonuçları.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE listings (
    store TEXT NOT NULL,
    listing_key TEXT NOT NULL,
    stock_code TEXT NOT NULL,
    barcode TEXT NOT NULL,
    title TEXT NOT NULL,
    image_url TEXT NOT NULL,
    product_url TEXT NOT NULL,
    sale_price INTEGER,
    list_price INTEGER,
    quantity INTEGER,
    on_sale INTEGER NOT NULL CHECK (on_sale IN (0, 1)),
    status TEXT NOT NULL,
    vat_rate REAL,
    commission_rate REAL,
    locked INTEGER NOT NULL CHECK (locked IN (0, 1)),
    lock_reason TEXT NOT NULL,
    ref TEXT NOT NULL,
    first_seen_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    PRIMARY KEY (store, listing_key)
  ) STRICT;
  CREATE INDEX listings_stock ON listings (stock_code);

  CREATE TABLE price_history (
    id INTEGER PRIMARY KEY,
    store TEXT NOT NULL,
    listing_key TEXT NOT NULL,
    at INTEGER NOT NULL,
    sale_price INTEGER,
    list_price INTEGER,
    source TEXT NOT NULL CHECK (source IN ('cekim', 'panel'))
  ) STRICT;
  CREATE INDEX price_history_listing ON price_history (store, listing_key, at);

  CREATE TABLE buybox (
    store TEXT NOT NULL,
    listing_key TEXT NOT NULL,
    checked_at INTEGER NOT NULL,
    our_rank INTEGER,
    buybox_price INTEGER,
    our_price INTEGER,
    seller_count INTEGER,
    has_multiple INTEGER,
    competitors TEXT NOT NULL,
    PRIMARY KEY (store, listing_key)
  ) STRICT;

  CREATE TABLE buybox_history (
    id INTEGER PRIMARY KEY,
    store TEXT NOT NULL,
    listing_key TEXT NOT NULL,
    at INTEGER NOT NULL,
    our_rank INTEGER,
    buybox_price INTEGER,
    our_price INTEGER
  ) STRICT;
  CREATE INDEX buybox_history_listing ON buybox_history (store, listing_key, at);

  CREATE TABLE products (
    sku TEXT PRIMARY KEY,
    cost INTEGER,
    min_price INTEGER,
    max_price INTEGER,
    note TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL,
    updated_by TEXT NOT NULL DEFAULT ''
  ) STRICT;

  CREATE TABLE sku_map (
    store TEXT NOT NULL,
    stock_code TEXT NOT NULL,
    master_sku TEXT NOT NULL CHECK (length(trim(master_sku)) > 0),
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (store, stock_code)
  ) STRICT;

  CREATE TABLE store_rules (
    store TEXT PRIMARY KEY,
    markup_pct REAL NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE sync_runs (
    id INTEGER PRIMARY KEY,
    store TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('ilan', 'buybox')),
    started_at INTEGER NOT NULL,
    finished_at INTEGER,
    status TEXT NOT NULL CHECK (status IN ('running', 'ok', 'error')),
    item_count INTEGER,
    error TEXT
  ) STRICT;
  CREATE INDEX sync_runs_store ON sync_runs (store, kind, id DESC);

  CREATE TABLE price_jobs (
    id INTEGER PRIMARY KEY,
    created_at INTEGER NOT NULL,
    created_by TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('gonderiliyor', 'bekliyor', 'tamamlandi', 'kismi', 'basarisiz')),
    finished_at INTEGER
  ) STRICT;

  CREATE TABLE price_job_items (
    id INTEGER PRIMARY KEY,
    job_id INTEGER NOT NULL REFERENCES price_jobs(id),
    store TEXT NOT NULL,
    listing_key TEXT NOT NULL,
    stock_code TEXT NOT NULL,
    title TEXT NOT NULL,
    old_sale INTEGER,
    old_list INTEGER,
    new_sale INTEGER NOT NULL,
    new_list INTEGER,
    batch_id TEXT,
    status TEXT NOT NULL CHECK (status IN ('gonderilmedi', 'iletildi', 'basarili', 'hata', 'belirsiz', 'dogrulandi', 'yansimadi')),
    message TEXT NOT NULL DEFAULT '',
    sent_at INTEGER,
    updated_at INTEGER NOT NULL,
    change_ref TEXT NOT NULL
  ) STRICT;
  CREATE INDEX price_job_items_job ON price_job_items (job_id);
  CREATE INDEX price_job_items_open ON price_job_items (status, store);

  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    is_admin INTEGER NOT NULL CHECK (is_admin IN (0, 1)),
    can_update INTEGER NOT NULL CHECK (can_update IN (0, 1)),
    active INTEGER NOT NULL CHECK (active IN (0, 1)),
    pages TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_login_at INTEGER
  ) STRICT;

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  ) STRICT;
  `,
  // Rekabet kuralları (Prapazar'daki "Rekabet Analizi Ekle" alanları) ve genel ayarlar.
  `
  CREATE TABLE competition_rules (
    store TEXT NOT NULL,
    listing_key TEXT NOT NULL,
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    min_price INTEGER NOT NULL CHECK (min_price > 0),
    max_price INTEGER,
    step INTEGER NOT NULL CHECK (step >= 0),
    target TEXT NOT NULL CHECK (target IN ('alti', 'esit', 'ustu')),
    use_buybox INTEGER NOT NULL CHECK (use_buybox IN (0, 1)),
    min_rating REAL,
    excluded TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL,
    updated_by TEXT NOT NULL,
    last_run_at INTEGER,
    last_result TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (store, listing_key)
  ) STRICT;

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    updated_by TEXT NOT NULL
  ) STRICT;
  `,
  // Stok gönderimi (2026-11-26): iş kalemi fiyat ya da stok olabilir. Stok kaleminde new_sale gönderim anındaki
  // fiyattır (İdefix stokla birlikte fiyat ister), değişen değer new_qty'dir.
  `
  ALTER TABLE price_job_items ADD COLUMN kind TEXT NOT NULL DEFAULT 'fiyat' CHECK (kind IN ('fiyat', 'stok'));
  ALTER TABLE price_job_items ADD COLUMN old_qty INTEGER;
  ALTER TABLE price_job_items ADD COLUMN new_qty INTEGER;
  `,
  // Ürün gönderimi (2026-12-04): Trendyol'daki ürünü başka pazaryerlerinde açma.
  // - catalog_cache: pazaryeri kategori ağacı ve kategori özellikleri (24 saat).
  // - category_map: kaynak kategoriye karşılık seçilen hedef kategori (sonraki ürünlerde önerilir).
  // - attribute_defaults: hedef kategoride elle seçilen özellik değeri (sonraki ürünlerde önerilir).
  // - product_uploads: gönderilen her ürün ve pazaryerinin sonucu.
  `
  CREATE TABLE catalog_cache (
    key TEXT PRIMARY KEY,
    json TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE category_map (
    source_marketplace TEXT NOT NULL,
    source_category TEXT NOT NULL,
    target_marketplace TEXT NOT NULL,
    target_category TEXT NOT NULL,
    target_path TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (source_marketplace, source_category, target_marketplace)
  ) STRICT;

  CREATE TABLE attribute_defaults (
    marketplace TEXT NOT NULL,
    category TEXT NOT NULL,
    attribute TEXT NOT NULL,
    value_id TEXT NOT NULL,
    value_text TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (marketplace, category, attribute)
  ) STRICT;

  CREATE TABLE product_uploads (
    id INTEGER PRIMARY KEY,
    created_at INTEGER NOT NULL,
    created_by TEXT NOT NULL,
    source_store TEXT NOT NULL,
    source_key TEXT NOT NULL,
    store TEXT NOT NULL,
    stock_code TEXT NOT NULL,
    barcode TEXT NOT NULL,
    title TEXT NOT NULL,
    payload TEXT NOT NULL,
    batch_id TEXT,
    status TEXT NOT NULL CHECK (status IN ('gonderilmedi', 'iletildi', 'basarili', 'hata', 'belirsiz')),
    message TEXT NOT NULL DEFAULT '',
    sent_at INTEGER,
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX product_uploads_open ON product_uploads (status, store);
  `,
];

export function openDb(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

function migrate(db: DatabaseSync): void {
  const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  for (let v = version; v < MIGRATIONS.length; v++) {
    inTransaction(db, () => {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

export function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
