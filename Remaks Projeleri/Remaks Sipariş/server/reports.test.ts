import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from './db.ts';
import { productionGroup, saleKind, type Adapter, type SaleKind, type Marketplace, type NormalizedLine } from './domain.ts';
import {
  applyAdjustments,
  currentRows,
  addDays,
  buildProductionPlan,
  buildSalesReport,
  coverageOf,
  dayKeyOf,
  parseReportQuery,
  weekdayOf,
  type ReportQuery,
} from './reports.ts';
import { createSyncer, saveFetch } from './sync.ts';
import { saveStock, saveStockBulk } from './stock.ts';

const NOW = Date.parse('2026-11-10T12:00:00+03:00');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (day: string, hour = 10) => Date.parse(`${day}T${String(hour).padStart(2, '0')}:00:00+03:00`);

let seq = 0;
function line(overrides: Partial<NormalizedLine>): NormalizedLine {
  seq++;
  return {
    marketplace: 'trendyol',
    packageId: `P${seq}`,
    lineId: `L${seq}`,
    orderNumber: `O${seq}`,
    rawStockCode: 'RMK-1',
    productName: 'Koltuk',
    customerName: '',
    cargoCompany: '',
    cargoCode: '',
    quantity: 1,
    amountKurus: null,
    rawStatus: 'Delivered',
    deadlineAt: null,
    extensionDeadlineAt: null,
    orderDate: at('2026-11-09'),
    sourceModifiedAt: null,
    ...overrides,
  };
}

function seed(lines: NormalizedLine[]) {
  const db = openDb(':memory:');
  const byMarket = new Map<Marketplace, NormalizedLine[]>();
  for (const l of lines) byMarket.set(l.marketplace, [...(byMarket.get(l.marketplace) ?? []), l]);
  for (const [marketplace, list] of byMarket) saveFetch(db, { marketplace }, list, false, NOW);
  return db;
}

const options = { nowMs: NOW, configured: { trendyol: true }, supportsHistory: { trendyol: true } };
const query = (overrides: Partial<ReportQuery> = {}): ReportQuery => ({
  from: '2026-11-03',
  to: '2026-11-09',
  base: null,
  store: null,
  category: null,
  group: null,
  ...overrides,
});

function sample() {
  return seed([
    // Aynı siparişte iki ürün: bir sipariş sayılır.
    line({ orderNumber: 'S1', quantity: 2, amountKurus: 10_000 }),
    line({ orderNumber: 'S1', rawStockCode: 'RMK-2', productName: 'Masa', amountKurus: 5_000 }),
    line({ rawStatus: 'Cancelled', orderDate: at('2026-11-08') }),
    line({ rawStatus: 'Returned', orderDate: at('2026-11-07') }),
    // Fiyatı gelmeyen açık sipariş: adede girer, ciroya giremez.
    line({ orderNumber: 'S3', quantity: 3, rawStatus: 'Picking', orderDate: at('2026-11-05') }),
    // Ödemesi beklenen sipariş satış değildir.
    line({ rawStatus: 'Awaiting', orderDate: at('2026-11-05') }),
    // Önceki dönem.
    line({ orderNumber: 'S0', quantity: 4, amountKurus: 20_000, orderDate: at('2026-11-01') }),
    // Modaks mağazası.
    line({ marketplace: 'n11_modaks', orderNumber: 'N1', amountKurus: 3_000, orderDate: at('2026-11-04') }),
    // Aralık dışı: bugün.
    line({ quantity: 9, amountKurus: 99_000, orderDate: at('2026-11-10') }),
  ]);
}

test('satış sayımı: iptal ve iade ayrı, ödeme bekleyen sayılmaz, tanınmayan ve listeden çıkan satış sayılır', () => {
  assert.equal(saleKind('trendyol', 'Delivered', 'KAPANDI'), 'SATIS');
  assert.equal(saleKind('trendyol', 'UnDeliveredAndReturned', 'KAPANDI'), 'IADE');
  assert.equal(saleKind('trendyol_modaks', 'Returned', 'KAPANDI'), 'IADE');
  assert.equal(saleKind('trendyol', 'Cancelled', 'PASIF'), 'IPTAL');
  assert.equal(saleKind('trendyol', 'Awaiting', 'ODEME_BEKLIYOR'), 'BEKLEMEDE');
  assert.equal(saleKind('pttavm', 'iade', 'KAPANDI'), 'IADE');
  assert.equal(saleKind('hepsiburada', 'Packaged', 'LISTE_DISI'), 'SATIS');
  assert.equal(saleKind('trendyol', 'Yeni', 'BILINMIYOR'), 'SATIS');
});

test('rapor: adet, ciro, sipariş, iptal, iade ve önceki dönem doğru toplanır', () => {
  const report = buildSalesReport(sample(), query(), options);
  assert.equal(report.days, 7);
  assert.equal(report.prevFrom, '2026-10-27');
  assert.equal(report.prevTo, '2026-11-02');
  assert.deepEqual(report.totals, { qty: 7, revenueKurus: 18_000, orders: 3, cancelQty: 1, returnQty: 1, unpricedQty: 3, products: 2 });
  assert.equal(report.previous.qty, 4);
  assert.equal(report.previous.revenueKurus, 20_000);
  assert.equal(report.previous.orders, 1);

  const top = report.products[0]!;
  assert.equal(top.sku, 'RMK-1');
  assert.equal(top.qty, 6);
  assert.equal(top.revenueKurus, 13_000);
  assert.equal(top.prevQty, 4);
  assert.equal(top.cancelQty, 1);
  assert.equal(top.returnQty, 1);
  assert.equal(top.unpricedQty, 3);
  assert.deepEqual(top.byMarketplace.trendyol, { qty: 5, revenueKurus: 10_000, orders: 2 });
  assert.deepEqual(top.byMarketplace.n11_modaks, { qty: 1, revenueKurus: 3_000, orders: 1 });

  const trendyol = report.markets.find((m) => m.marketplace === 'trendyol')!;
  assert.equal(trendyol.qty, 6);
  assert.equal(trendyol.orders, 2);
  assert.equal(trendyol.prevQty, 4);
});

test('rapor: satışı olmayan günler de grafikte sıfır olarak görünür, haftanın günleri tüm adedi kapsar', () => {
  const report = buildSalesReport(sample(), query(), options);
  assert.equal(report.granularity, 'day');
  assert.deepEqual(report.series.map((p) => p.key), ['2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09']);
  const last = report.series.at(-1)!;
  assert.deepEqual([last.qty, last.revenueKurus, last.orders], [3, 15_000, 1]);
  assert.equal(report.series.find((p) => p.key === '2026-11-06')!.qty, 0);
  assert.equal(report.weekdays.reduce((s, w) => s + w.qty, 0), 7);
  assert.equal(report.weekdays.reduce((s, w) => s + w.days, 0), 7);
  assert.equal(report.weekdays[weekdayOf('2026-11-09')]!.qty, 3);
  assert.equal(weekdayOf('2026-11-09'), 0, '9 Kasım 2026 pazartesi');
});

test('rapor: haftalık gruplama pazartesiden başlar, aralığın dışına taşmaz', () => {
  const report = buildSalesReport(sample(), query({ group: 'week' }), options);
  assert.deepEqual(
    report.series.map((p) => [p.key, p.start, p.end, p.qty]),
    [
      ['2026-11-02', '2026-11-03', '2026-11-08', 4],
      ['2026-11-09', '2026-11-09', '2026-11-09', 3],
    ],
  );
});

test('rapor: pazaryeri ve mağaza filtresi', () => {
  const db = sample();
  assert.equal(buildSalesReport(db, query({ store: 'modaks' }), options).totals.qty, 1);
  assert.equal(buildSalesReport(db, query({ base: 'n11' }), options).totals.qty, 1);
  assert.equal(buildSalesReport(db, query({ base: 'trendyol', store: 'remaks' }), options).totals.qty, 6);
});

test('üretim grubu: Demirhane, Fason ve Modüler önekleri, tireli ve tiresiz', () => {
  const cases: Array<[string, string]> = [
    ['RMKDEM-1P-1002', 'DEMIRHANE'],
    ['RMKDEM1P-1104', 'DEMIRHANE'],
    ['RMK-DEM-5', 'DEMIRHANE'],
    ['rmkdem-1', 'DEMIRHANE'],
    ['RMKFSN-1P-2002', 'FASON'],
    ['RMKFASON-7', 'FASON'],
    ['RMK-FSN-3', 'FASON'],
    ['RMKM-1P-0086', 'MODULER'],
    ['RMK-M-12', 'MODULER'],
    // RMKMOB, RMKM ile de başlar; Modüler sayılmamalı.
    ['RMKMOB-1P-0001', 'MOBLEN'],
    ['RMK-MOB-7', 'MOBLEN'],
    ['rmkmob12', 'MOBLEN'],
    // Kodun herhangi bir yerinde MOB geçen Moblen'dir.
    ['RMOB-ÜÇGEN-6RAF-MEŞE', 'MOBLEN'],
    ['rmob-pirada-3raf', 'MOBLEN'],
    ['RMKMODUL-1', 'MODULER'],
    ['RMKSNTA01', 'DIGER'],
    ['RMTY0000899', 'DIGER'],
    ['RMOB-KARE', 'MOBLEN'],
    ['', 'DIGER'],
  ];
  for (const [sku, group] of cases) assert.equal(productionGroup(sku), group, sku);
});

test('rapor: üretim grubu filtresi stok kodu önekine göre süzer', () => {
  const db = seed([
    line({ rawStockCode: 'RMKDEM-1P-1002', quantity: 2 }),
    line({ rawStockCode: 'RMK-DEM-5', quantity: 1 }),
    line({ rawStockCode: 'RMKM-1P-0001', quantity: 3 }),
    line({ rawStockCode: 'RMKFSN-1P-2002', quantity: 4 }),
    line({ rawStockCode: 'RMKSNTA01', quantity: 5 }),
  ]);
  const qty = (category: ReportQuery['category']) => buildSalesReport(db, query({ category }), options).totals.qty;
  assert.deepEqual([qty('DEMIRHANE'), qty('MODULER'), qty('FASON'), qty('DIGER'), qty(null)], [3, 3, 4, 5, 15]);
});

test('rapor: ana koda eşlenen pazaryeri kodu aynı üründe toplanır', () => {
  const db = sample();
  db.prepare(`INSERT INTO sku_map VALUES ('trendyol', 'RMK-2', 'RMK-1', 1)`).run();
  const report = buildSalesReport(db, query(), options);
  assert.equal(report.products.length, 1);
  assert.equal(report.products[0]!.qty, 7);
});

test('rapor sorgusu doğrulanır', () => {
  const p = (s: string) => parseReportQuery(new URLSearchParams(s), NOW);
  assert.deepEqual(p(''), { from: '2026-10-12', to: '2026-11-10', base: null, store: null, category: null, group: null });
  assert.equal(typeof p('category=AHSAP'), 'string');
  assert.equal((p('category=FASON') as ReportQuery).category, 'FASON');
  assert.equal(typeof p('from=2026-11-10&to=2026-11-01'), 'string');
  assert.equal(typeof p('from=2026-02-30&to=2026-03-01'), 'string');
  assert.equal(typeof p('from=2024-01-01&to=2026-01-01'), 'string');
  assert.equal(typeof p('market=amazon'), 'string');
  assert.equal(typeof p('store=x'), 'string');
  assert.equal(typeof p('group=year'), 'string');
  assert.deepEqual(p('from=2026-11-01&to=2026-11-07&market=trendyol&store=modaks&group=week'), {
    from: '2026-11-01',
    to: '2026-11-07',
    base: 'trendyol',
    store: 'modaks',
    category: null,
    group: 'week',
  });
});

test('tarih yardımcıları İstanbul gününe göre çalışır', () => {
  assert.equal(dayKeyOf(Date.parse('2026-11-09T22:30:00Z')), '2026-11-10');
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(addDays('2026-01-01', -1), '2025-12-31');
});

test('üretim planı: ortalama bugünü saymaz, açık siparişler ve elle girilen stok gelir', () => {
  const db = seed([
    line({ quantity: 2, orderDate: at('2026-11-09') }),
    line({ quantity: 5, rawStatus: 'Picking', orderDate: at('2026-11-04') }),
    line({ quantity: 2, rawStatus: 'Created', orderDate: at('2026-11-10') }),
    line({ quantity: 100, orderDate: at('2026-10-20') }),
    line({ quantity: 1, rawStatus: 'Cancelled', orderDate: at('2026-11-08') }),
  ]);
  assert.equal(saveStock(db, { sku: 'RMK-1', quantity: 3 }, NOW), null);
  const plan = buildProductionPlan(db, 7, options);
  assert.equal(plan.basisFrom, '2026-11-03');
  assert.equal(plan.basisTo, '2026-11-09');
  const row = plan.rows[0]!;
  assert.equal(row.sku, 'RMK-1');
  assert.equal(row.basisQty, 7);
  assert.equal(row.avgDaily, 1);
  assert.equal(row.recentAvgDaily, 1);
  assert.equal(row.approvalQty, 2);
  assert.equal(row.processingQty, 5);
  assert.equal(row.stock, 3);
  assert.equal(row.stockUpdatedAt, NOW);
});

test('toplu stok: tek hatalı satır varsa hiçbiri yazılmaz, hepsi geçerliyse tek seferde yazılır', () => {
  const db = openDb(':memory:');
  const count = () => (db.prepare('SELECT COUNT(*) AS n FROM stock_levels').get() as { n: number }).n;
  const bad = saveStockBulk(db, { items: [{ sku: 'A', quantity: 3 }, { sku: 'B', quantity: -1 }] }, NOW);
  assert.ok(typeof bad !== 'string');
  assert.equal(bad.saved, 0);
  assert.deepEqual(bad.errors.map((e) => e.sku), ['B']);
  assert.equal(count(), 0);
  assert.deepEqual(saveStockBulk(db, { items: [{ sku: ' A ', quantity: 3 }, { sku: 'B', quantity: 0 }] }, NOW), { saved: 2, errors: [] });
  assert.equal(count(), 2);
  assert.equal(saveStockBulk(db, { items: [] }, NOW), 'Dosyada stok satırı yok');
  assert.equal(saveStockBulk(db, {}, NOW), 'Geçersiz istek');
});

test('stok girişi doğrulanır; boş bırakılan stok silinir', () => {
  const db = openDb(':memory:');
  assert.equal(saveStock(db, { sku: 'RMK-1', quantity: -1 }, NOW), 'Stok 0 ile 1.000.000 arasında tam sayı olmalı');
  assert.equal(saveStock(db, { sku: 'RMK-1', quantity: 1.5 }, NOW), 'Stok 0 ile 1.000.000 arasında tam sayı olmalı');
  assert.equal(saveStock(db, { sku: '  ', quantity: 1 }, NOW), 'Geçersiz stok kodu');
  assert.equal(saveStock(db, { sku: 'RMK-1', quantity: 4 }, NOW), null);
  assert.equal(saveStock(db, { sku: 'RMK-1', quantity: 6 }, NOW + 1), null);
  assert.deepEqual({ ...(db.prepare('SELECT quantity, updated_at FROM stock_levels').get() as object) }, { quantity: 6, updated_at: NOW + 1 });
  assert.equal(saveStock(db, { sku: 'RMK-1', quantity: null }, NOW), null);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM stock_levels').get() as { n: number }).n, 0);
});

function historyAdapter(onFetch: (nowMs: number, call: number) => NormalizedLine[]): Adapter & { calls: number[] } {
  const calls: number[] = [];
  return {
    calls,
    marketplace: 'trendyol',
    supportsHistory: true,
    isConfigured: () => true,
    testConnection: async () => {},
    fetchLines: async (nowMs) => {
      calls.push(nowMs);
      return { lines: onFetch(nowMs, calls.length), skipped: 0, isSnapshot: false };
    },
  };
}

test('geçmiş çekimi 28 günlük parçalarla geriye gider, hata alınca o ana kadarkini saklar ve bir daha çalışmaz', async () => {
  const db = openDb(':memory:');
  const adapter = historyAdapter((nowMs, call) => {
    if (call === 3) throw new Error('Tarih aralığı desteklenmiyor');
    return [line({ orderDate: nowMs - 10 * DAY })];
  });
  const syncer = createSyncer(db, [adapter], () => NOW);
  await syncer.syncHistoryPending();

  assert.deepEqual(adapter.calls, [NOW - 28 * DAY, NOW - 56 * DAY, NOW - 84 * DAY]);
  const run = { ...(db.prepare('SELECT status, covered_from, error FROM history_runs').get() as object) };
  assert.deepEqual(run, { status: 'ok', covered_from: NOW - 84 * DAY, error: 'Tarih aralığı desteklenmiyor' });
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM order_lines').get() as { n: number }).n, 2);

  await syncer.syncHistoryPending();
  assert.equal(adapter.calls.length, 3);
  assert.equal(coverageOf(db, ['trendyol'], { trendyol: true })[0]!.since, NOW - 84 * DAY);
});

test('geçmiş çekimi sırasında API bilgisi değişirse sonuç yazılmaz, sonra baştan çekilir', async () => {
  const db = openDb(':memory:');
  let syncer: ReturnType<typeof createSyncer> | null = null;
  const adapter = historyAdapter((nowMs, call) => {
    if (call === 1) syncer!.invalidate('trendyol');
    return [line({ orderDate: nowMs - DAY })];
  });
  syncer = createSyncer(db, [adapter], () => NOW);
  await syncer.syncHistoryPending();
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM order_lines').get() as { n: number }).n, 0);
  assert.equal(db.prepare('SELECT * FROM history_runs').get(), undefined);
});

test('ilk parçada hata alan geçmiş çekimi hata olarak kaydedilir', async () => {
  const db = openDb(':memory:');
  const adapter = historyAdapter(() => {
    throw new Error('Pazaryeri API bilgilerini kabul etmedi');
  });
  await createSyncer(db, [adapter], () => NOW).syncHistoryPending();
  assert.equal((db.prepare('SELECT status FROM history_runs').get() as { status: string }).status, 'error');
  assert.equal(coverageOf(db, ['trendyol'], { trendyol: true })[0]!.history, 'error');
});

const rec = (over: Record<string, unknown>) => ({
  marketplace: 'hepsiburada' as Marketplace,
  order_number: 'S1',
  line_id: 'L1',
  package_id: '',
  first_seen_at: 1000,
  last_seen_at: 1000,
  raw_stock_code: 'RMK-1',
  quantity: 1,
  amount_kurus: 10000 as number | null,
  raw_status: 'Open',
  panel_status: 'LISTE_DISI' as const,
  kind: undefined as SaleKind | undefined,
  ...over,
});

test('rapor her kalemi bir kez sayar: Hepsiburada paketsiz kaydı ve yeniden paketlenen eski paket atılır', () => {
  // Canlı veride görüldü: kalem paketlenince paketsiz kaydı kalıyor; bozulup yeniden paketlenince eski paket listeden düşüyor.
  const rows = [
    rec({ package_id: '', first_seen_at: 1000, last_seen_at: 2000 }),
    rec({ package_id: 'P1', raw_status: 'Packaged', first_seen_at: 2100, last_seen_at: 3000 }),
    rec({ package_id: 'P2', raw_status: 'Packaged', first_seen_at: 3100, last_seen_at: 9000, panel_status: 'ISLEMDE' }),
  ];
  assert.deepEqual(currentRows(rows).map((r) => r.package_id), ['P2']);
  // Aynı anda bölünen iki paket birlikte kalır.
  const split = [
    rec({ package_id: 'A', quantity: 1, first_seen_at: 5000, last_seen_at: 9000, raw_status: 'Packaged' }),
    rec({ package_id: 'B', quantity: 1, first_seen_at: 5000, last_seen_at: 9000, raw_status: 'Packaged' }),
  ];
  assert.equal(currentRows(split).length, 2);
});

test('Trendyol bölünen paketin eski kaydı (UnPacked) iptal sayılmaz', () => {
  const rows = [
    rec({ marketplace: 'trendyol', package_id: 'OLD', raw_status: 'UnPacked', panel_status: 'PASIF', quantity: 2 }),
    rec({ marketplace: 'trendyol', package_id: 'N1', raw_status: 'Delivered', panel_status: 'KAPANDI', first_seen_at: 2000, last_seen_at: 9000 }),
    rec({ marketplace: 'trendyol', package_id: 'N2', raw_status: 'Delivered', panel_status: 'KAPANDI', first_seen_at: 2000, last_seen_at: 9000 }),
  ];
  const current = currentRows(rows);
  assert.deepEqual(current.map((r) => r.package_id), ['N1', 'N2']);
  assert.equal(current.filter((r) => saleKind(r.marketplace, r.raw_status, r.panel_status) === 'IPTAL').length, 0);
});

test('ayrı listeden gelen iptal ve kabul edilen iade satıştan düşülür; statüsü iade olan ikinci kez düşülmez', () => {
  const rows = [
    rec({ line_id: 'L1', quantity: 3, amount_kurus: 30000 }),
    rec({ marketplace: 'trendyol', order_number: 'T1', line_id: 'T1', raw_status: 'Delivered', panel_status: 'KAPANDI', quantity: 2, amount_kurus: 20000 }),
    rec({ marketplace: 'trendyol', order_number: 'T2', line_id: 'T2', raw_status: 'Returned', panel_status: 'KAPANDI', quantity: 1 }),
  ];
  const cancels = new Map([['hepsiburada\u0000L1', 1]]);
  const returns = new Map([
    ['trendyol\u0000T1\u0000RMK-1', 1],
    ['trendyol\u0000T2\u0000RMK-1', 1],
  ]);
  const out = applyAdjustments(rows, cancels, returns);
  const pick = (order: string) => out.filter((r) => r.order_number === order).map((r) => [r.kind, r.quantity, r.amount_kurus]);
  assert.deepEqual(pick('S1'), [
    ['IPTAL', 1, 10000],
    ['SATIS', 2, 20000],
  ]);
  assert.deepEqual(pick('T1'), [
    ['IADE', 1, 10000],
    ['SATIS', 1, 10000],
  ]);
  assert.deepEqual(pick('T2'), [['IADE', 1, 10000]]);
});
