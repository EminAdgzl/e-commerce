// SQLite veritabanı (Node'un dahili node:sqlite modülü — kurulum gerektirmez)
import { DatabaseSync } from "node:sqlite";
import type { Koli, Marketplace, Material, RecipeItem, Settings, Tariff } from "../shared/types.ts";
import { DB_PATH } from "./paths.ts";

export { ROOT, DATA_DIR, DB_PATH } from "./paths.ts";

export const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('superadmin','yonetici','personel')),
  pass_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  must_change INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS materials (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  unit TEXT NOT NULL CHECK (unit IN ('m2','m','adet')),
  price REAL NOT NULL CHECK (price >= 0),
  category TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS koli (
  code TEXT PRIMARY KEY,
  name TEXT, dims_mm TEXT, desi REAL, price REAL
);
CREATE TABLE IF NOT EXISTS models (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'uretim' CHECK (kind IN ('uretim','fason')),
  alis_fiyati REAL,
  paketleme_orani REAL,
  iade_orani REAL,
  hedef_marj REAL,
  packages TEXT NOT NULL DEFAULT '[]',
  excel_toplam REAL,
  excel_karsiz REAL,
  source TEXT NOT NULL DEFAULT '',
  import_notes TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_by TEXT
);
CREATE TABLE IF NOT EXISTS recipe_items (
  id INTEGER PRIMARY KEY,
  model_id INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  sort INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('parca','metal','hirdavat','koli','diger')),
  material_id INTEGER REFERENCES materials(id) ON DELETE SET NULL,
  unit TEXT NOT NULL CHECK (unit IN ('m2','m','adet')),
  en REAL, boy REAL, miktar REAL,
  adet REAL NOT NULL DEFAULT 1,
  unit_price REAL NOT NULL DEFAULT 0,
  bant_m REAL NOT NULL DEFAULT 0,
  koli_code TEXT
);
CREATE INDEX IF NOT EXISTS ix_items_model ON recipe_items(model_id);
CREATE INDEX IF NOT EXISTS ix_items_material ON recipe_items(material_id);
CREATE TABLE IF NOT EXISTS marketplaces (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  commission_default REAL NOT NULL,
  commission_vat_included INTEGER NOT NULL DEFAULT 1,
  service_fee REAL NOT NULL DEFAULT 0,
  service_fee_pct REAL NOT NULL DEFAULT 0,
  carrier TEXT NOT NULL,
  barem TEXT NOT NULL DEFAULT '[]',
  hedef_marj REAL,
  notes TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tariffs (marketplace_code TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY,
  marketplace_code TEXT NOT NULL,
  barcode TEXT NOT NULL,
  stock_code TEXT, name TEXT, category TEXT, brand TEXT, color TEXT,
  price REAL, commission REAL, desi REAL, paket INTEGER,
  model_id INTEGER REFERENCES models(id) ON DELETE SET NULL,
  match_status TEXT NOT NULL DEFAULT 'eslesmedi'
    CHECK (match_status IN ('onaylandi','onerildi','zayif','eslesmedi','fason')),
  match_score INTEGER,
  UNIQUE (marketplace_code, barcode)
);
CREATE INDEX IF NOT EXISTS ix_listings_model ON listings(model_id);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  user_id INTEGER, username TEXT,
  action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT,
  detail TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS ix_audit_at ON audit(at);
CREATE TABLE IF NOT EXISTS cost_history (
  id INTEGER PRIMARY KEY,
  model_id INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  maliyet REAL NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  username TEXT
);
CREATE INDEX IF NOT EXISTS ix_costhist_model ON cost_history(model_id);
`);

// ---------- şema güncellemeleri (mevcut veritabanlarına sütun ekler) ----------
{
  const cols = (db.prepare("PRAGMA table_info(models)").all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes("prices")) db.exec("ALTER TABLE models ADD COLUMN prices TEXT NOT NULL DEFAULT '{}'");
  if (!cols.includes("commissions")) db.exec("ALTER TABLE models ADD COLUMN commissions TEXT NOT NULL DEFAULT '{}'");
  // görsel + renk/ilan çeşitleri: [{ ad, renk, link, gorsel }]
  if (!cols.includes("image_url")) db.exec("ALTER TABLE models ADD COLUMN image_url TEXT");
  if (!cols.includes("variants")) db.exec("ALTER TABLE models ADD COLUMN variants TEXT NOT NULL DEFAULT '[]'");
}

// ---------- yardımcılar ----------

export function tx<T>(fn: () => T): T {
  db.exec("BEGIN");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export const DEFAULT_SETTINGS: Settings = {
  paketleme_orani: 0.2, iade_orani: 0.05, hedef_marj: 0.2, satis_kdv: 0.1, gider_kdv: 0.2,
  gider_kdv_indirilir: true, stopaj: 0.01, yuvarlama: "990", bant_material_id: null,
};

export function getSettings(): Settings {
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of db.prepare("SELECT key, value FROM settings").all() as { key: string; value: string }[]) {
    s[r.key] = JSON.parse(r.value);
  }
  return s as unknown as Settings;
}

export function setSetting(key: string, value: unknown) {
  db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(key, JSON.stringify(value));
}

export function getMaterials(): Map<number, Material> {
  const rows = db.prepare("SELECT * FROM materials ORDER BY category, name").all() as unknown as Material[];
  return new Map(rows.map((m) => [m.id, { ...m }]));
}

export function getKoli(): Map<string, Koli> {
  const rows = db.prepare("SELECT * FROM koli").all() as unknown as Koli[];
  return new Map(rows.map((k) => [k.code, { ...k }]));
}

export function rowToMarketplace(r: Record<string, unknown>): Marketplace {
  return {
    id: r.id as number, code: r.code as string, name: r.name as string, active: !!r.active,
    commission_default: r.commission_default as number, commission_vat_included: !!r.commission_vat_included,
    service_fee: r.service_fee as number, service_fee_pct: r.service_fee_pct as number, carrier: r.carrier as string,
    barem: JSON.parse(r.barem as string), hedef_marj: r.hedef_marj as number | null, notes: r.notes as string,
  };
}

export function getMarketplaces(): Marketplace[] {
  return (db.prepare("SELECT * FROM marketplaces ORDER BY sort, id").all() as Record<string, unknown>[])
    .map(rowToMarketplace);
}

export function getTariffs(): Record<string, Tariff> {
  const out: Record<string, Tariff> = {};
  for (const r of db.prepare("SELECT * FROM tariffs").all() as { marketplace_code: string; data: string }[]) {
    out[r.marketplace_code] = JSON.parse(r.data);
  }
  return out;
}

export function getItems(modelId: number): RecipeItem[] {
  return (db.prepare("SELECT * FROM recipe_items WHERE model_id=? ORDER BY sort, id").all(modelId) as unknown as RecipeItem[])
    .map((x) => ({ ...x }));
}

export function audit(user: { id: number; username: string } | null, action: string, entity: string,
  entityId: string | number | null, detail: unknown = {}) {
  db.prepare("INSERT INTO audit(user_id, username, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?)")
    .run(user?.id ?? null, user?.username ?? "sistem", action, entity, entityId == null ? null : String(entityId),
      JSON.stringify(detail));
}
