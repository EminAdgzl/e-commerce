import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MARKETPLACES, PANEL_STATUSES } from './domain.ts';

const statusList = PANEL_STATUSES.map((s) => `'${s}'`).join(',');

const MIGRATIONS: string[] = [
  `
  CREATE TABLE marketplaces (code TEXT PRIMARY KEY) STRICT;

  CREATE TABLE order_lines (
    marketplace TEXT NOT NULL REFERENCES marketplaces(code),
    package_id TEXT NOT NULL,
    line_id TEXT NOT NULL,
    order_number TEXT NOT NULL,
    raw_stock_code TEXT NOT NULL,
    product_name TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    raw_status TEXT NOT NULL,
    panel_status TEXT NOT NULL CHECK (panel_status IN (${statusList})),
    deadline_at INTEGER,
    extension_deadline_at INTEGER,
    order_date INTEGER,
    source_modified_at INTEGER,
    first_seen_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    PRIMARY KEY (marketplace, package_id, line_id)
  ) STRICT;
  CREATE INDEX order_lines_panel_status ON order_lines (panel_status);

  CREATE TABLE sku_map (
    marketplace TEXT NOT NULL REFERENCES marketplaces(code),
    raw_stock_code TEXT NOT NULL,
    master_sku TEXT NOT NULL CHECK (length(trim(master_sku)) > 0),
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (marketplace, raw_stock_code)
  ) STRICT;

  CREATE TABLE sync_runs (
    id INTEGER PRIMARY KEY,
    marketplace TEXT NOT NULL REFERENCES marketplaces(code),
    started_at INTEGER NOT NULL,
    finished_at INTEGER,
    status TEXT NOT NULL CHECK (status IN ('running', 'ok', 'error')),
    line_count INTEGER,
    skipped_count INTEGER,
    error TEXT
  ) STRICT;
  CREATE INDEX sync_runs_marketplace ON sync_runs (marketplace, id DESC);
  `,
  // Trendyol'un geçici "paket 0" kayıtları artık alınmıyor; daha önce yazılanlar açık kalmasın.
  `DELETE FROM order_lines WHERE marketplace IN ('trendyol', 'trendyol_modaks') AND package_id = '0';`,
  // Sorularda müşteri adı tutulmaz.
  `
  CREATE TABLE questions (
    marketplace TEXT NOT NULL REFERENCES marketplaces(code),
    question_id TEXT NOT NULL,
    stock_code TEXT NOT NULL,
    product_name TEXT NOT NULL,
    question_text TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('BEKLIYOR', 'CEVAPLANDI', 'KAPANDI')),
    answer_text TEXT,
    asked_at INTEGER NOT NULL,
    answer_deadline_at INTEGER,
    answered_at INTEGER,
    first_seen_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    PRIMARY KEY (marketplace, question_id)
  ) STRICT;
  CREATE INDEX questions_status ON questions (status, answer_deadline_at);
  `,
  // Kullanıcı kararı: siparişte müşteri adı ve kargo firması da görünsün. Mevcut kalemler sonraki çekimde dolar.
  `
  ALTER TABLE order_lines ADD COLUMN customer_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE order_lines ADD COLUMN cargo_company TEXT NOT NULL DEFAULT '';
  `,
  // Soru-Cevap ekranındaki hazır cevaplar.
  `
  CREATE TABLE answer_templates (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
    body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
    created_at INTEGER NOT NULL
  ) STRICT;
  `,
  // Kargo kodu; mevcut kalemler sonraki çekimde dolar.
  `
  ALTER TABLE order_lines ADD COLUMN cargo_code TEXT NOT NULL DEFAULT '';
  `,
  // Raporlar: kalem tutarı (kuruş; bilinmiyorsa NULL), sipariş tarihine göre arama, üretim planı için
  // elle girilen stok ve geçmiş siparişlerin bir kez çekildiği bilgisi.
  `
  ALTER TABLE order_lines ADD COLUMN amount_kurus INTEGER CHECK (amount_kurus IS NULL OR amount_kurus >= 0);
  CREATE INDEX order_lines_order_date ON order_lines (order_date);

  CREATE TABLE stock_levels (
    sku TEXT PRIMARY KEY CHECK (length(trim(sku)) > 0),
    quantity INTEGER NOT NULL CHECK (quantity BETWEEN 0 AND 1000000),
    updated_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE history_runs (
    marketplace TEXT PRIMARY KEY REFERENCES marketplaces(code),
    status TEXT NOT NULL CHECK (status IN ('running', 'ok', 'error')),
    covered_from INTEGER,
    finished_at INTEGER,
    error TEXT
  ) STRICT;
  `,
  // İadeler: talep kalemleri ve panelden yapılan geri alınamaz işlemlerin kaydı. Ürün adı olmayan
  // Hepsiburada taleplerinde ad, aynı stok kodlu siparişten bulunur; bunun için stok kodu dizini.
  `
  CREATE TABLE claims (
    marketplace TEXT NOT NULL REFERENCES marketplaces(code),
    item_id TEXT NOT NULL,
    claim_id TEXT NOT NULL,
    order_number TEXT NOT NULL,
    stock_code TEXT NOT NULL,
    product_name TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    claim_type TEXT NOT NULL,
    reason TEXT NOT NULL,
    customer_note TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('BEKLIYOR', 'YOLDA', 'ITIRAZ', 'KABUL', 'RED', 'IPTAL', 'KAPANDI', 'DIGER')),
    raw_status TEXT NOT NULL,
    claim_date INTEGER,
    deadline_at INTEGER,
    images TEXT NOT NULL,
    cargo_company TEXT NOT NULL,
    cargo_code TEXT NOT NULL,
    cargo_tracking_url TEXT NOT NULL,
    amount_kurus INTEGER CHECK (amount_kurus IS NULL OR amount_kurus >= 0),
    last_modified_at INTEGER,
    first_seen_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    PRIMARY KEY (marketplace, item_id)
  ) STRICT;
  CREATE INDEX claims_status ON claims (status, deadline_at);
  CREATE INDEX claims_claim ON claims (marketplace, claim_id);

  CREATE TABLE claim_actions (
    id INTEGER PRIMARY KEY,
    marketplace TEXT NOT NULL REFERENCES marketplaces(code),
    claim_id TEXT NOT NULL,
    item_ids TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('ONAY', 'RET')),
    reason_id TEXT,
    description TEXT,
    file_names TEXT NOT NULL,
    at INTEGER NOT NULL,
    result TEXT NOT NULL CHECK (result IN ('ok', 'hata', 'belirsiz')),
    error TEXT
  ) STRICT;
  CREATE INDEX claim_actions_claim ON claim_actions (marketplace, claim_id, at);

  CREATE INDEX order_lines_stock_code ON order_lines (marketplace, raw_stock_code);
  `,
  // n11 iadesinde stok kodu yok; siparişten bulunur.
  `CREATE INDEX order_lines_order_number ON order_lines (marketplace, order_number);`,
  // Kullanıcılar: şifre scrypt özeti, oturum belirteci sha256 özeti olarak tutulur. İade işlemini kimin yaptığı da kaydedilir.
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(username) BETWEEN 3 AND 32),
    display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 2 AND 40),
    password_hash TEXT NOT NULL,
    is_admin INTEGER NOT NULL CHECK (is_admin IN (0, 1)),
    is_boss INTEGER NOT NULL CHECK (is_boss IN (0, 1)),
    birthday TEXT CHECK (birthday IS NULL OR birthday GLOB '[0-1][0-9]-[0-3][0-9]'),
    active INTEGER NOT NULL CHECK (active IN (0, 1)),
    created_at INTEGER NOT NULL,
    last_login_at INTEGER
  ) STRICT;

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX sessions_user ON sessions (user_id);

  ALTER TABLE claim_actions ADD COLUMN actor TEXT;
  `,
  // Kullanıcının görebileceği sayfalar (virgülle). Mevcut kullanıcılar bütün sayfaları görmeye devam eder.
  `ALTER TABLE users ADD COLUMN pages TEXT NOT NULL DEFAULT 'siparisler,iadeler,sorular,raporlar,uretim' CHECK (pages <> '');`,
  // Panelden yapılan Trendyol kargo firması değişiklikleri; hata sebebi ekranda gösterilir.
  `
  CREATE TABLE cargo_changes (
    id INTEGER PRIMARY KEY,
    marketplace TEXT NOT NULL,
    package_id TEXT NOT NULL,
    order_number TEXT NOT NULL,
    from_company TEXT NOT NULL,
    to_provider TEXT NOT NULL,
    at INTEGER NOT NULL,
    actor TEXT NOT NULL,
    result TEXT NOT NULL CHECK (result IN ('ok', 'hata', 'belirsiz')),
    error TEXT
  ) STRICT;
  CREATE INDEX cargo_changes_package ON cargo_changes (marketplace, package_id, at);
  CREATE INDEX cargo_changes_at ON cargo_changes (at);
  `,
  // Trendyol sipariş tarihi 3 saat ileride kaydedilmişti; günlük raporlarda 21:00-24:00 siparişleri ertesi güne düşüyordu.
  // Kayıtlı tarihler bir kez düzeltilir; yeni çekimler adaptörde düzeltilmiş gelir.
  `UPDATE order_lines SET order_date = order_date - 10800000 WHERE marketplace IN ('trendyol', 'trendyol_modaks') AND order_date IS NOT NULL;`,
  // Panelden yapılan Trendyol paket bölme istekleri; plan JSON olarak, hata sebebiyle saklanır.
  `
  CREATE TABLE package_splits (
    id INTEGER PRIMARY KEY,
    marketplace TEXT NOT NULL,
    package_id TEXT NOT NULL,
    order_number TEXT NOT NULL,
    plan TEXT NOT NULL CHECK (json_valid(plan)),
    at INTEGER NOT NULL,
    actor TEXT NOT NULL,
    result TEXT NOT NULL CHECK (result IN ('ok', 'hata', 'belirsiz')),
    error TEXT
  ) STRICT;
  CREATE INDEX package_splits_package ON package_splits (marketplace, package_id, at);
  CREATE INDEX package_splits_at ON package_splits (at);
  `,
  // Hepsiburada kargo kısa adı ("YK" gibi) ekranda okunmaz; seçilen firmanın adı da saklanır.
  `ALTER TABLE cargo_changes ADD COLUMN to_name TEXT;`,
  // Hepsiburada iptalleri ayrı listeden gelir (kalem listeden düşünce gönderilmiş gibi görünüyordu).
  // Rapor iptal adedini kalemden düşer. Aynı kalemde birden çok kısmi iptal olabilir: anahtar iptal zamanıyla.
  `
  CREATE TABLE line_cancellations (
    marketplace TEXT NOT NULL,
    line_id TEXT NOT NULL,
    cancel_key TEXT NOT NULL,
    order_number TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    cancelled_at INTEGER,
    reason TEXT,
    first_seen_at INTEGER NOT NULL,
    PRIMARY KEY (marketplace, line_id, cancel_key)
  ) STRICT;
  `,
  // Panelden alınan kargo etiketleri: satırda "etiket alındı" ve hata sebebi gösterilir. Etiketin kendisi saklanmaz.
  `
  CREATE TABLE label_fetches (
    id INTEGER PRIMARY KEY,
    marketplace TEXT NOT NULL,
    package_id TEXT NOT NULL,
    order_number TEXT NOT NULL,
    at INTEGER NOT NULL,
    actor TEXT NOT NULL,
    result TEXT NOT NULL CHECK (result IN ('ok', 'hata', 'belirsiz')),
    error TEXT,
    label_count INTEGER NOT NULL DEFAULT 0 CHECK (label_count >= 0)
  ) STRICT;
  CREATE INDEX label_fetches_package ON label_fetches (marketplace, package_id, at);
  CREATE INDEX label_fetches_at ON label_fetches (at);
  `,
  // Soru-Cevap "Ürüne git": pazaryerindeki ürün sayfasının adresi (servis veriyorsa ya da ürün kodundan kurulabiliyorsa).
  `ALTER TABLE questions ADD COLUMN product_url TEXT NOT NULL DEFAULT '';`,
  // Trendyol "toplamaya alındı" (Picking) bildirimleri: kim, ne zaman, sonuç. Statü geri alınamaz; tekrar gönderim bu kayda bakar.
  `
  CREATE TABLE picking_updates (
    id INTEGER PRIMARY KEY,
    marketplace TEXT NOT NULL,
    package_id TEXT NOT NULL,
    order_number TEXT NOT NULL,
    at INTEGER NOT NULL,
    actor TEXT NOT NULL,
    result TEXT NOT NULL CHECK (result IN ('ok', 'hata', 'belirsiz')),
    error TEXT
  ) STRICT;
  CREATE INDEX picking_updates_package ON picking_updates (marketplace, package_id, at);
  CREATE INDEX picking_updates_at ON picking_updates (at);
  `,
  // Hazır cevaplar elle sıralanır; ilk sıra eski alfabetik düzen (ekranda hiçbir şey yer değiştirmez).
  // use_count: "Seç" ile kaç kez kullanıldığı; "kullanıma göre diz" bununla çalışır.
  `
  ALTER TABLE answer_templates ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE answer_templates ADD COLUMN use_count INTEGER NOT NULL DEFAULT 0 CHECK (use_count >= 0);
  UPDATE answer_templates SET position = (
    SELECT COUNT(*) FROM answer_templates o
    WHERE o.title < answer_templates.title COLLATE NOCASE
       OR (o.title = answer_templates.title COLLATE NOCASE AND o.id < answer_templates.id)
  );
  `,
  // Soru-Cevap "bu müşterinin diğer soruları": pazaryerinin müşteri numarası saklanmaz; yalnızca bu bilgisayara özgü
  // gizli anahtarla üretilen, geri çevrilemeyen kod (customer_key) saklanır. Gizli anahtar veritabanında kalır.
  `
  CREATE TABLE local_secrets (
    name TEXT PRIMARY KEY,
    value BLOB NOT NULL CHECK (length(value) >= 32)
  ) STRICT;
  INSERT INTO local_secrets (name, value) VALUES ('customer_key', randomblob(32));
  ALTER TABLE questions ADD COLUMN customer_key TEXT NOT NULL DEFAULT '';
  CREATE INDEX questions_customer ON questions (customer_key) WHERE customer_key <> '';
  `,
  // Ürün isimleri: stok kodu (büyük harf, İ/ı farkı kaldırılmış) → depodaki gerçek ad. Excel'in "İsim" sütunu buradan dolar.
  `
  CREATE TABLE product_names (
    code TEXT PRIMARY KEY CHECK (length(code) BETWEEN 1 AND 100),
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
    source TEXT NOT NULL CHECK (source IN ('sablon', 'elle')),
    updated_at INTEGER NOT NULL,
    updated_by TEXT
  ) STRICT;
  `,
  // Gönderilenler: pazaryerinin bildirdiği kargoya verilme ve teslim anı; bildirmeyen pazaryerinde (Hepsiburada,
  // PttAVM) panelin siparişi açık listeden çıkmış ya da kapanmış gördüğü an (closed_seen_at). Listeden çıkmış eski
  // kalemlerde bu an, kalemin açık listede son görüldüğü andır.
  `
  ALTER TABLE order_lines ADD COLUMN shipped_at INTEGER;
  ALTER TABLE order_lines ADD COLUMN delivered_at INTEGER;
  ALTER TABLE order_lines ADD COLUMN closed_seen_at INTEGER;
  UPDATE order_lines SET closed_seen_at = last_seen_at WHERE panel_status = 'LISTE_DISI';
  CREATE INDEX order_lines_sent ON order_lines (COALESCE(shipped_at, closed_seen_at, order_date));
  -- Gönderilenler aynı kalemin bütün kayıtlarına bakar (bölünen paket, paketlenmeden önceki kayıt).
  CREATE INDEX order_lines_line ON order_lines (marketplace, line_id);
  `,
];

export function openDb(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  // Kapanma sırasında yarım kalan çekimler sonsuza dek "running" görünmesin.
  db.prepare(
    `UPDATE sync_runs SET status = 'error', finished_at = ?, error = 'Süreç çekim sırasında kapandı'
     WHERE status = 'running'`,
  ).run(Date.now());
  return db;
}

function migrate(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    inTransaction(db, () => {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
  const insert = db.prepare('INSERT OR IGNORE INTO marketplaces (code) VALUES (?)');
  for (const code of MARKETPLACES) insert.run(code);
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
