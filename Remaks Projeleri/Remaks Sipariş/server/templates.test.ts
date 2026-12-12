import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from './db.ts';
import { addTemplate, countTemplateUse, deleteTemplate, listTemplates, reorderTemplates } from './templates.ts';
import { byUse, moveItem } from '../web/src/templateOrder.ts';

test('şablon eklenir, başlık boşsa metinden üretilir, yeni şablon sona eklenir, silinir', () => {
  const db = openDb(':memory:');
  assert.equal(addTemplate(db, { title: 'Montaj', body: ' Ürünlerimiz kurulum kılavuzuyla gelir. ' }, 1), null);
  assert.equal(addTemplate(db, { body: 'Kargo süresi 1-3 iş günüdür, takip numarası SMS ile iletilir.' }, 2), null);
  const list = listTemplates(db);
  assert.deepEqual(list.map((t) => t.title), ['Montaj', 'Kargo süresi 1-3 iş günüdür, takip numar']);
  assert.equal(list[0]!.body, 'Ürünlerimiz kurulum kılavuzuyla gelir.');
  assert.equal(list[0]!.useCount, 0);

  assert.equal(deleteTemplate(db, { id: list[1]!.id }), null);
  assert.deepEqual(listTemplates(db).map((t) => t.title), ['Montaj']);
});

test('boş, çok uzun ya da bozuk istek kaydedilmez', () => {
  const db = openDb(':memory:');
  assert.match(addTemplate(db, { body: '   ' }, 1)!, /boş/);
  assert.match(addTemplate(db, { body: 'x'.repeat(2001) }, 1)!, /2000/);
  assert.match(addTemplate(db, { title: 't'.repeat(81), body: 'metin' }, 1)!, /80/);
  assert.equal(addTemplate(db, null, 1), 'Geçersiz istek');
  assert.equal(deleteTemplate(db, { id: 'bir' }), 'Geçersiz istek');
  assert.equal(listTemplates(db).length, 0);
});

test('elle sıralama kaydedilir; eksik ya da fazla liste reddedilir, kullanım sayılır', () => {
  const db = openDb(':memory:');
  for (const title of ['A', 'B', 'C']) addTemplate(db, { title, body: `${title} metni` }, 1);
  const [a, b, c] = listTemplates(db).map((t) => t.id) as [number, number, number];
  assert.equal(reorderTemplates(db, { ids: [c, a, b] }), null);
  assert.deepEqual(listTemplates(db).map((t) => t.title), ['C', 'A', 'B']);
  assert.match(reorderTemplates(db, { ids: [c, a] })!, /değişmiş/);
  assert.match(reorderTemplates(db, { ids: [c, a, b, 999] })!, /değişmiş/);
  assert.equal(reorderTemplates(db, { ids: [c, c, a] }), 'Geçersiz istek');
  assert.equal(reorderTemplates(db, { ids: 'x' }), 'Geçersiz istek');
  assert.deepEqual(listTemplates(db).map((t) => t.title), ['C', 'A', 'B']);
  // Yeni şablon sona eklenir.
  addTemplate(db, { title: 'D', body: 'D metni' }, 2);
  assert.deepEqual(listTemplates(db).map((t) => t.title), ['C', 'A', 'B', 'D']);

  countTemplateUse(db, { id: b });
  countTemplateUse(db, { id: b });
  countTemplateUse(db, { id: a });
  assert.equal(countTemplateUse(db, { id: 'x' }), 'Geçersiz istek');
  const list = listTemplates(db);
  assert.deepEqual(byUse(list).map((t) => `${t.title}${t.useCount}`), ['B2', 'A1', 'C0', 'D0']);
  assert.deepEqual(moveItem(['a', 'b', 'c', 'd'], 3, 0), ['d', 'a', 'b', 'c']);
  assert.deepEqual(moveItem(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd']);
});

test('eski veritabanında sıra, önceki alfabetik düzenden başlar', () => {
  const db = openDb(':memory:');
  db.exec(`
    INSERT INTO answer_templates (title, body, created_at) VALUES ('montaj', 'm', 1), ('Kargo', 'k', 2), ('Ödeme', 'o', 3);
    UPDATE answer_templates SET position = 0;
  `);
  // Göç adımı yeniden çalıştırılır (yalnızca sıralama sorgusu).
  db.exec(`
    UPDATE answer_templates SET position = (
      SELECT COUNT(*) FROM answer_templates o
      WHERE o.title < answer_templates.title COLLATE NOCASE
         OR (o.title = answer_templates.title COLLATE NOCASE AND o.id < answer_templates.id)
    );
  `);
  assert.deepEqual(listTemplates(db).map((t) => t.title), ['Kargo', 'montaj', 'Ödeme']);
});