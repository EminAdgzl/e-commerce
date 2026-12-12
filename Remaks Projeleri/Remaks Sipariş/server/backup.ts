import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

/**
 * Günlük yedek: veritabanının tutarlı bir kopyası (VACUUM INTO; panel çalışırken alınabilir) ve API
 * bilgileri dosyası. Günde bir kez, gün adıyla yazılır; en yeni `keep` gün saklanır, eskisi silinir.
 * API bilgileri yedeği de şifresizdir: yedek klasörü asıl dosya kadar korunmalı.
 */

const DB_PREFIX = 'remaks-';
const CREDENTIALS_PREFIX = 'api-bilgileri-';

export interface BackupOptions {
  dir: string;
  keep: number;
  credentialsPath: string;
  nowMs: number;
}

export interface BackupResult {
  created: boolean;
  dbFile: string;
  removed: string[];
}

const dayOf = (ms: number) => new Date(ms + 3 * 3_600_000).toISOString().slice(0, 10);

/** Bugünün yedeği yoksa alır ve eski yedekleri temizler. */
export function backupIfDue(db: DatabaseSync, options: BackupOptions): BackupResult {
  mkdirSync(options.dir, { recursive: true });
  const day = dayOf(options.nowMs);
  const dbFile = join(options.dir, `${DB_PREFIX}${day}.db`);
  let created = false;
  if (!existsSync(dbFile)) {
    // Yarım kalan bir yedek bugünün dosyası sanılmasın diye önce geçici adla yazılır.
    const temp = `${dbFile}.yaziliyor`;
    rmSync(temp, { force: true });
    db.exec(`VACUUM INTO '${temp.replaceAll("'", "''")}'`);
    copyFileSync(temp, dbFile);
    rmSync(temp, { force: true });
    if (existsSync(options.credentialsPath)) {
      copyFileSync(options.credentialsPath, join(options.dir, `${CREDENTIALS_PREFIX}${day}.json`));
    }
    created = true;
  }
  return { created, dbFile, removed: prune(options.dir, options.keep) };
}

/** Her yedek türünden en yeni `keep` dosya kalır. Gün adı sıralanabilir olduğu için ada göre sıralanır. */
function prune(dir: string, keep: number): string[] {
  const removed: string[] = [];
  for (const [prefix, suffix] of [
    [DB_PREFIX, '.db'],
    [CREDENTIALS_PREFIX, '.json'],
  ] as const) {
    const files = readdirSync(dir)
      .filter((f) => f.startsWith(prefix) && f.endsWith(suffix) && /\d{4}-\d{2}-\d{2}/.test(f))
      .sort()
      .reverse();
    for (const file of files.slice(Math.max(1, keep))) {
      rmSync(join(dir, file), { force: true });
      removed.push(file);
    }
  }
  return removed;
}

/** En son alınan veritabanı yedeğinin zamanı; ayarlar sayfasında gösterilir. */
export function lastBackupAt(dir: string): number | null {
  if (!dir || !existsSync(dir)) return null;
  const times = readdirSync(dir)
    .filter((f) => f.startsWith(DB_PREFIX) && f.endsWith('.db'))
    .map((f) => statSync(join(dir, f)).mtimeMs);
  return times.length ? Math.max(...times) : null;
}
