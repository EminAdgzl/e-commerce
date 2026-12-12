import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProductionPlan, ProductionRow } from '../../server/reports.ts';
import { buildStockTemplate, parseStockFile, readStockRows } from './export/stock.ts';

test('stok dosyası: başlık satırı bulunur, boş stok atlanır, hatalı ve tekrarlanan satır bildirilir', () => {
  const rows: unknown[][] = [
    ['Remaks stok sayımı'],
    [],
    ['Stok kodu', 'Ürün', 'Eldeki stok'],
    ['RMKM-1', 'Kitaplık', 12],
    ['RMKM-2', 'Masa', '1.250'],
    ['RMKM-3', 'Sehpa', null],
    ['RMKM-4', 'Raf', 'yok'],
    ['RMKM-1', 'Kitaplık', 3],
    ['', '', 5],
    ['RMKM-5', 'Dolap', { result: 7 }],
  ];
  const result = readStockRows(rows);
  assert.deepEqual(result.items, [
    { sku: 'RMKM-1', quantity: 12 },
    { sku: 'RMKM-2', quantity: 1250 },
    { sku: 'RMKM-5', quantity: 7 },
  ]);
  assert.equal(result.empty, 1);
  assert.deepEqual(result.problems.map((p) => [p.row, p.sku]), [
    [7, 'RMKM-4'],
    [8, 'RMKM-1'],
  ]);
});

test('stok dosyası: başlık yoksa ne eksik olduğu söylenir', () => {
  assert.match(readStockRows([['Kod', 'Adet']]).problems[0]!.error, /Stok kodu/);
  assert.match(readStockRows([['Stok kodu', 'Ürün']]).problems[0]!.error, /Eldeki stok/);
});

test('şablon indirilip doldurulunca geri okunur', async () => {
  const row = (sku: string, stock: number | null): ProductionRow => ({
    sku,
    productName: 'Ürün',
    needsMapping: false,
    basisQty: 0,
    avgDaily: 0,
    recentAvgDaily: 0,
    approvalQty: 0,
    processingQty: 0,
    stock,
    stockUpdatedAt: null,
  });
  const plan: ProductionPlan = {
    generatedAt: Date.now(),
    basisDays: 14,
    basisFrom: '2026-10-28',
    basisTo: '2026-11-10',
    rows: [row('RMKM-1', 4), row('RMKDEM-1', null), row('KODSUZ', null)],
    coverage: [],
  };
  const workbook = await buildStockTemplate(plan);
  const sheet = workbook.getWorksheet('Stok')!;
  // Kullanıcı Demirhane ürününe stok yazar.
  sheet.eachRow((r) => {
    if (r.getCell(1).value === 'RMKDEM-1') r.getCell(4).value = 9;
  });
  const buffer = (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
  const parsed = await parseStockFile(buffer);
  assert.deepEqual(parsed.problems, []);
  assert.deepEqual(
    parsed.items.sort((a, b) => a.sku.localeCompare(b.sku)),
    [
      { sku: 'RMKDEM-1', quantity: 9 },
      { sku: 'RMKM-1', quantity: 4 },
    ],
  );
});
