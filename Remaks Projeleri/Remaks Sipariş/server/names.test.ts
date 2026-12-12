import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from './db.ts';
import { deleteName, importNames, listNames, missingCodes, nameResolver, saveName } from './names.ts';
import { nameKey, parseNameSheets } from './nameTemplate.ts';

const NOW = Date.parse('2026-12-02T10:00:00+03:00');

function addLine(db: ReturnType<typeof openDb>, code: string, qty: number, status = 'ISLEMDE', marketplace = 'trendyol', id = code) {
  db.prepare(`
    INSERT INTO order_lines (marketplace, package_id, line_id, order_number, raw_stock_code, product_name, quantity, raw_status, panel_status,
      deadline_at, order_date, first_seen_at, last_seen_at)
    VALUES (?, 'P', ?, 'S', ?, ?, ?, 'x', ?, NULL, ?, ?, ?)
  `).run(marketplace, id, code, `Pazaryeri adı ${code}`, qty, status, NOW - 86_400_000, NOW, NOW);
}

test('şablon: KOD / ürün ismi başlıklı sayfa okunur, BARKOD NO da aynı isme bağlanır, parça sayfaları atlanır', () => {
  const parsed = parseNameSheets([
    {
      name: 'çoklu parça',
      rows: [
        [],
        ['KOD', 'ürün ismi', 'BARKOD NO'],
        [null, { richText: [{ text: 'Smart Portmanto Antrasit' }] }, 'R0100001'],
        [],
        ['RMKM-2P-0001-0002', { richText: [{ text: 'Plus  Portmanto Meşe' }] }, 'R0100004'],
        ['RMKM-2P-0001-0003', '', 'R0100008'],
      ],
    },
    { name: 'CNC', rows: [[], [null, '0001', '5 raf siyah beyaz']] },
  ]);
  assert.deepEqual(parsed.sheets, ['çoklu parça']);
  assert.deepEqual(parsed.rows, [
    { code: 'R0100001', name: 'Smart Portmanto Antrasit' },
    { code: 'RMKM-2P-0001-0002', name: 'Plus Portmanto Meşe' },
    { code: 'R0100004', name: 'Plus Portmanto Meşe' },
  ]);
});

test('eşleme anahtarı büyük/küçük harf ve İ/ı farkına bakmaz; "_1" eki aynı ürün sayılır', () => {
  assert.equal(nameKey(' kitaplık-6 '), nameKey('KİTAPLIK-6'));
  const db = openDb(':memory:');
  importNames(db, { rows: [{ code: 'RMKM-1P-0003', name: 'Hook Beyaz' }, { code: 'KİTAPLIK-6', name: 'Kitaplık 6' }] }, NOW, 'Test');
  const resolve = nameResolver(db);
  assert.equal(resolve('rmkm-1p-0003_1'), 'Hook Beyaz');
  assert.equal(resolve('KITAPLIK-6'), 'Kitaplık 6');
  assert.equal(resolve('RMKM-1P-0003-B'), null);
  assert.equal(resolve(''), null);
});

test('şablon yeniden yüklenince elle yazılan isim korunur, şablondan çıkan silinir, çakışma raporlanır', () => {
  const db = openDb(':memory:');
  importNames(db, { rows: [{ code: 'A', name: 'Bir' }, { code: 'B', name: 'İki' }, { code: 'C', name: 'Üç' }] }, NOW, 'Test');
  assert.equal(saveName(db, { code: 'b', name: '  İki   düzeltilmiş ' }, NOW, 'Emin'), null);
  const result = importNames(db, { rows: [{ code: 'A', name: 'Bir yeni' }, { code: 'B', name: 'İki' }, { code: 'D', name: 'Dört' }, { code: 'D', name: 'Dört başka' }] }, NOW, 'Test');
  assert.ok(typeof result !== 'string');
  assert.deepEqual({ ...result, conflicts: result.conflicts.length }, { read: 3, added: 1, changed: 1, removed: 1, keptManual: 1, conflicts: 1 });
  assert.deepEqual(
    listNames(db).map((n) => [n.code, n.name, n.source, n.updatedBy]),
    [
      ['A', 'Bir yeni', 'sablon', 'Test'],
      ['B', 'İki düzeltilmiş', 'elle', 'Emin'],
      ['D', 'Dört', 'sablon', 'Test'],
    ],
  );
  assert.match(deleteName(db, { code: 'A' }) ?? '', /Şablondan gelen/);
  assert.equal(deleteName(db, { code: 'B' }), null);
  assert.match(saveName(db, { code: 'X', name: '   ' }, NOW, 'Emin') ?? '', /İsim boş/);
  saveName(db, { code: 'Y', name: '3 Raﬂı Askılık' }, NOW, 'Emin');
  assert.equal(listNames(db).find((n) => n.code === 'Y')?.name, '3 Raflı Askılık', 'birleşik harf düz yazılır');
  assert.match(importNames(db, { rows: [] }, NOW, 'Test') as string, /bulunamadı/);
});

test('ismi olmayan kodlar en çok açık adetliden listelenir; isim verilince listeden düşer', () => {
  const db = openDb(':memory:');
  addLine(db, 'TANIMSIZ-1', 2, 'ISLEMDE', 'trendyol', 'l1');
  addLine(db, 'tanimsiz-1', 1, 'ONAY_BEKLIYOR', 'hepsiburada', 'l2');
  addLine(db, 'ESKI', 5, 'KAPANDI', 'n11', 'l3');
  addLine(db, 'BILINEN_2', 1);
  importNames(db, { rows: [{ code: 'BILINEN', name: 'Bilinen ürün' }] }, NOW, 'Test');
  const missing = missingCodes(db, NOW);
  assert.deepEqual(
    missing.map((m) => [m.code, m.openQty, m.qty, m.marketplaces]),
    [
      ['TANIMSIZ-1', 3, 3, ['trendyol', 'hepsiburada']],
      ['ESKI', 0, 5, ['n11']],
    ],
  );
  saveName(db, { code: 'TANIMSIZ-1', name: 'Yeni ürün' }, NOW, 'Emin');
  assert.deepEqual(missingCodes(db, NOW).map((m) => m.code), ['ESKI']);
});
