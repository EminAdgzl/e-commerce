import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { backupIfDue, lastBackupAt } from './backup.ts';
import { openDb } from './db.ts';

const DAY = 86_400_000;
const NOW = Date.parse('2026-11-11T09:00:00+03:00');

test('günlük yedek: veritabanı ve API bilgileri kopyalanır, aynı gün ikinci kez alınmaz, en yeni günler saklanır', () => {
  const dir = mkdtempSync(join(tmpdir(), 'remaks-yedek-'));
  const db = openDb(':memory:');
  try {
    db.prepare(`INSERT INTO answer_templates (title, body, created_at) VALUES ('Kargo', 'Bugün kargoda', 1)`).run();
    const credentialsPath = join(dir, 'credentials.json');
    writeFileSync(credentialsPath, '{}');
    const yedek = join(dir, 'yedek');
    const run = (nowMs: number) => backupIfDue(db, { dir: yedek, keep: 2, credentialsPath, nowMs });

    const first = run(NOW);
    assert.equal(first.created, true);
    assert.ok(existsSync(join(yedek, 'remaks-2026-11-11.db')));
    assert.ok(existsSync(join(yedek, 'api-bilgileri-2026-11-11.json')));
    // Yedek açılabilir ve veriyi içerir.
    const copy = new DatabaseSync(first.dbFile, { readOnly: true });
    assert.equal((copy.prepare('SELECT title FROM answer_templates').get() as { title: string }).title, 'Kargo');
    copy.close();

    assert.equal(run(NOW + 3_600_000).created, false);

    run(NOW + DAY);
    const third = run(NOW + 2 * DAY);
    assert.deepEqual(third.removed.sort(), ['api-bilgileri-2026-11-11.json', 'remaks-2026-11-11.db']);
    assert.deepEqual(readdirSync(yedek).filter((f) => f.endsWith('.db')).sort(), ['remaks-2026-11-12.db', 'remaks-2026-11-13.db']);
    assert.ok(lastBackupAt(yedek) !== null);
    assert.equal(lastBackupAt(join(dir, 'yok')), null);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
