import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProductionPlan, ProductionRow, SalesReport } from '../../server/reports.ts';
import { buildProductionPdf, buildProductionWorkbook, buildReportPdf, buildReportWorkbook } from './export/reports.ts';
import { change, coverageGaps, formatMoney, formatRange, niceTicks, presetRange, productionNeed, trendOf } from './reportView.ts';

const row = (overrides: Partial<ProductionRow> = {}): ProductionRow => ({
  sku: 'RMK-1',
  productName: 'Koltuk',
  needsMapping: false,
  basisQty: 14,
  avgDaily: 1,
  recentAvgDaily: 1,
  approvalQty: 2,
  processingQty: 1,
  stock: null,
  stockUpdatedAt: null,
  ...overrides,
});

test('dönem kısayolları: bugün, dün, son 7 gün, bu ay, geçen ay, son 3 ay', () => {
  const today = '2026-03-10';
  assert.deepEqual(presetRange('bugun', today), { from: today, to: today });
  assert.deepEqual(presetRange('dun', today), { from: '2026-03-09', to: '2026-03-09' });
  assert.deepEqual(presetRange('hafta', today), { from: '2026-03-04', to: today });
  assert.deepEqual(presetRange('buay', today), { from: '2026-03-01', to: today });
  assert.deepEqual(presetRange('gecenay', today), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(presetRange('gecenay', '2026-01-15'), { from: '2025-12-01', to: '2025-12-31' });
  assert.deepEqual(presetRange('ay90', today), { from: '2025-12-11', to: today });
});

test('değişim: önceki dönem 0 ise yüzde verilmez', () => {
  assert.deepEqual(change(120, 100), { direction: 'up', text: '%20' });
  assert.deepEqual(change(80, 100), { direction: 'down', text: '%20' });
  assert.equal(change(100, 100).direction, 'flat');
  assert.equal(change(5, 0).direction, 'new');
  assert.equal(change(0, 0).direction, 'none');
});

test('üretilecek: açık sipariş + yuvarlanmış beklenen satış − stok, en az 0', () => {
  assert.equal(productionNeed(row(), 1), 4);
  assert.equal(productionNeed(row(), 7), 10);
  assert.equal(productionNeed(row({ stock: 6 }), 3), 0);
  assert.equal(productionNeed(row({ stock: 4 }), 7), 6);
  // Ayda bir satan ürün için her gün üretim önerilmez.
  assert.equal(productionNeed(row({ avgDaily: 0.1, approvalQty: 0, processingQty: 0 }), 1), 0);
  assert.equal(productionNeed(row({ avgDaily: 0.1, approvalQty: 0, processingQty: 0 }), 7), 1);
  // İşlemdekiler plandan çıkarılabilir.
  assert.equal(productionNeed(row(), 1, false), 3);
});

test('satış hızı eğilimi %20 sapınca gösterilir', () => {
  assert.equal(trendOf(row({ recentAvgDaily: 1.3 })), 'up');
  assert.equal(trendOf(row({ recentAvgDaily: 0.7 })), 'down');
  assert.equal(trendOf(row({ recentAvgDaily: 1.1 })), 'flat');
  assert.equal(trendOf(row({ avgDaily: 0, recentAvgDaily: 0 })), 'flat');
});

test('eksen değerleri yuvarlak ve en yüksek değeri kapsar', () => {
  assert.deepEqual(niceTicks(877), [0, 250, 500, 750, 1000]);
  assert.deepEqual(niceTicks(0), [0, 1]);
  assert.ok(niceTicks(1_234_567).at(-1)! >= 1_234_567);
});

test('tarih aralığı ve tutar Türkçe yazılır', () => {
  assert.equal(formatRange('2026-11-03', '2026-11-09'), '3 – 9 Kasım 2026');
  assert.equal(formatRange('2026-10-28', '2026-11-03'), '28 Ekim – 3 Kasım 2026');
  assert.equal(formatRange('2026-11-03', '2026-11-03'), '3 Kasım 2026');
  assert.equal(formatMoney(1_234_550), '₺12.346');
});

test('kapsam uyarısı: aralık başlamadan sonra başlayan veri eksik sayılır, çekimi süren uyarı vermez', () => {
  const start = Date.parse('2026-11-01T00:00:00+03:00');
  const gaps = coverageGaps(
    [
      { marketplace: 'trendyol', since: start - 1, history: 'ok', historyError: null },
      { marketplace: 'hepsiburada', since: start + 86_400_000, history: 'unsupported', historyError: null },
      { marketplace: 'n11', since: null, history: 'running', historyError: null },
    ],
    '2026-11-01',
  );
  assert.deepEqual(gaps.map((g) => g.marketplace), ['hepsiburada']);
});

const report: SalesReport = {
  generatedAt: Date.parse('2026-11-10T12:00:00+03:00'),
  from: '2026-11-03',
  to: '2026-11-09',
  prevFrom: '2026-10-27',
  prevTo: '2026-11-02',
  days: 7,
  granularity: 'day',
  totals: { qty: 7, revenueKurus: 1_800_000, orders: 3, cancelQty: 1, returnQty: 1, unpricedQty: 0, products: 2 },
  previous: { qty: 4, revenueKurus: 2_000_000, orders: 1, cancelQty: 0, returnQty: 0, unpricedQty: 0, products: 1 },
  series: [{ key: '2026-11-09', start: '2026-11-09', end: '2026-11-09', qty: 7, revenueKurus: 1_800_000, orders: 3 }],
  markets: [{ marketplace: 'trendyol', qty: 7, revenueKurus: 1_800_000, orders: 3, prevQty: 4, prevRevenueKurus: 2_000_000, cancelQty: 1, returnQty: 1 }],
  weekdays: Array.from({ length: 7 }, (_, weekday) => ({ weekday, qty: weekday === 0 ? 7 : 0, revenueKurus: weekday === 0 ? 1_800_000 : 0, days: 1 })),
  products: [
    {
      sku: 'RMK-1',
      productName: 'Koltuk',
      needsMapping: false,
      qty: 6,
      revenueKurus: 1_300_000,
      orders: 2,
      prevQty: 4,
      prevRevenueKurus: 2_000_000,
      cancelQty: 1,
      returnQty: 1,
      unpricedQty: 0,
      byMarketplace: { trendyol: { qty: 6, revenueKurus: 1_300_000, orders: 2 } },
    },
  ],
  coverage: [],
};

test('satış raporu Excel: tutarlar TL olarak, ürün satırı pazaryeri adedini içerir', async () => {
  const workbook = await buildReportWorkbook(report, 'Pazaryeri: Tümü');
  assert.deepEqual(workbook.worksheets.map((s) => s.name), ['Özet', 'Ürünler', 'Pazaryerleri', 'Günlük', 'Haftanın günleri']);
  const summary = workbook.getWorksheet('Özet')!;
  assert.deepEqual((summary.getRow(6).values as unknown[]).slice(1), ['Ciro (KDV dahil)', 18_000, 20_000, -0.1]);
  const product = workbook.getWorksheet('Ürünler')!.getRow(2).values as unknown[];
  assert.deepEqual(product.slice(1, 8), [1, 'RMK-1', 'Koltuk', 6, 13_000, 2, 2166.67]);
  assert.equal(product.at(-1), 6);
});

test('satış raporu PDF: pazaryeri ve ürün tabloları oluşur', () => {
  const definition = buildReportPdf(report, 'Pazaryeri: Tümü');
  const text = JSON.stringify(definition.content);
  assert.ok(text.includes('Satış raporu: 3 – 9 Kasım 2026'));
  assert.ok(text.includes('RMK-1'));
  assert.ok(text.includes('Trendyol Remaks'));
});

const plan: ProductionPlan = {
  generatedAt: Date.parse('2026-11-10T12:00:00+03:00'),
  basisDays: 14,
  basisFrom: '2026-10-27',
  basisTo: '2026-11-09',
  rows: [row(), row({ sku: 'RMK-2', productName: 'Masa', avgDaily: 0, approvalQty: 0, processingQty: 0, stock: 3 })],
  coverage: [],
};

test('üretim Excel: üç süre için üretilecek adetler yan yana', async () => {
  const sheet = (await buildProductionWorkbook(plan)).getWorksheet('Üretim planı')!;
  // Stoku girilmeyen hücre boş kalır.
  const cell = (c: number) => sheet.getRow(4).getCell(c).value;
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(cell), ['RMK-1', 'Koltuk', 1, 1, 2, 1, null, 4, 6, 10]);
});

test('üretim PDF: yalnızca üretilecek ürünler listelenir', () => {
  const text = JSON.stringify(buildProductionPdf(plan, 3).content);
  assert.ok(text.includes('RMK-1'));
  assert.ok(!text.includes('RMK-2'));
  assert.ok(text.includes('Toplam 6 adet, 1 ürün'));
});
