import assert from 'node:assert/strict';
import { test } from 'node:test';
import { historyTime } from './adapters/common.ts';
import { parseTrendyolPackage } from './adapters/trendyol.ts';
import { openDb } from './db.ts';
import type { Marketplace, NormalizedLine } from './domain.ts';
import { listSent, parseSentQuery, type SentQuery } from './shipped.ts';
import { saveCancellations, saveFetch } from './sync.ts';

const NOW = Date.parse('2026-12-02T12:00:00+03:00');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function line(overrides: Partial<NormalizedLine> = {}): NormalizedLine {
  return {
    marketplace: 'trendyol',
    packageId: 'P1',
    lineId: 'L1',
    orderNumber: 'O1',
    rawStockCode: 'RMK-1',
    productName: 'Koltuk',
    customerName: 'Ayşe Demir',
    cargoCompany: 'Aras Kargo',
    cargoCode: '7330 0123',
    quantity: 1,
    rawStatus: 'Delivered',
    deadlineAt: null,
    extensionDeadlineAt: null,
    orderDate: NOW - 3 * DAY,
    sourceModifiedAt: NOW - HOUR,
    ...overrides,
  };
}

const save = (db: ReturnType<typeof openDb>, marketplace: Marketplace, lines: NormalizedLine[], at: number, snapshot = false) =>
  saveFetch(db, { marketplace }, lines.map((l) => ({ ...l, marketplace })), snapshot, at);

const query = (over: Partial<SentQuery> = {}): SentQuery => ({ days: 30, state: 'hepsi', marketplace: null, query: '', page: 0, ...over });

test('Trendyol paket geçmişinden kargoya verilme (ilk Shipped) ve teslim (son Delivered) anı okunur', () => {
  const history = [
    { status: 'Created', createdDate: 1000 },
    { status: 'Shipped', createdDate: 3000 },
    { status: 'UnDelivered', createdDate: 4000 },
    { status: 'Shipped', createdDate: 5000 },
    { status: 'Delivered', createdDate: 6000 },
  ];
  assert.equal(historyTime(history, ['Shipped'], { statusKey: 'status', dateKey: 'createdDate', pick: 'first' }), 3000);
  assert.equal(historyTime(history, ['Delivered'], { statusKey: 'status', dateKey: 'createdDate', pick: 'last' }), 6000);
  assert.equal(historyTime(undefined, ['Delivered'], { statusKey: 'status', dateKey: 'createdDate', pick: 'last' }), null);
  const idefix = [{ state: 'shipment_in_cargo', createdAt: '2026-11-30T15:07:00+03:00' }];
  assert.equal(historyTime(idefix, ['shipment_in_cargo'], { statusKey: 'state', dateKey: 'createdAt', pick: 'first' }), Date.parse('2026-11-30T12:07:00Z'));

  const parsed = parseTrendyolPackage(
    { shipmentPackageId: 9, orderNumber: 'T1', shipmentPackageStatus: 'Delivered', packageHistories: history, lines: [{ lineId: 1, quantity: 1, stockCode: 'A' }] },
    0,
  );
  assert.equal(parsed.lines[0]!.shippedAt, 3000);
  assert.equal(parsed.lines[0]!.deliveredAt, 6000);
});

test('gönderilenler: durum, kargolama ve teslim anı, ürün adı; açık sipariş ve iptal görünmez', () => {
  const db = openDb(':memory:');
  db.prepare(`INSERT INTO product_names (code, name, source, updated_at) VALUES ('RMK-1', 'Pınar Kitaplık', 'elle', 0)`).run();
  save(db, 'trendyol', [
    line({ shippedAt: NOW - 2 * DAY, deliveredAt: NOW - DAY }),
    line({ packageId: 'P2', lineId: 'L2', orderNumber: 'O2', rawStatus: 'Shipped', shippedAt: NOW - 5 * HOUR }),
    line({ packageId: 'P3', lineId: 'L3', orderNumber: 'O3', rawStatus: 'UnDeliveredAndReturned', shippedAt: NOW - 4 * DAY }),
    line({ packageId: 'P4', lineId: 'L4', orderNumber: 'O4', rawStatus: 'Created' }),
    line({ packageId: 'P5', lineId: 'L5', orderNumber: 'O5', rawStatus: 'Cancelled' }),
    // 30 günden eski gönderi
    line({ packageId: 'P6', lineId: 'L6', orderNumber: 'O6', orderDate: NOW - 40 * DAY, shippedAt: NOW - 39 * DAY }),
  ], NOW);

  const list = listSent(db, query(), NOW);
  assert.deepEqual(list.packages.map((p) => [p.orderNumber, p.state]), [['O2', 'KARGODA'], ['O1', 'TESLIM'], ['O3', 'SORUN']]);
  assert.deepEqual(list.counts, { hepsi: 3, KARGODA: 1, TESLIM: 1, SORUN: 1, BILGI_YOK: 0 });
  const o1 = list.packages[1]!;
  assert.equal(o1.shippedAt, NOW - 2 * DAY);
  assert.equal(o1.deliveredAt, NOW - DAY);
  assert.equal(o1.shippedApprox, false);
  assert.equal(o1.lines[0]!.displayName, 'Pınar Kitaplık');

  assert.deepEqual(listSent(db, query({ days: 1 }), NOW).packages.map((p) => p.orderNumber), ['O2']);
  assert.deepEqual(listSent(db, query({ state: 'TESLIM' }), NOW).packages.map((p) => p.orderNumber), ['O1']);
  // Kargo kodu boşluk farkı gözetmeden, ürün gerçek adıyla da bulunur.
  assert.equal(listSent(db, query({ query: '73300123' }), NOW).total, 3);
  assert.equal(listSent(db, query({ query: 'pınar' }), NOW).total, 3);
  assert.equal(listSent(db, query({ query: 'O3' }), NOW).packages[0]!.orderNumber, 'O3');
});

test('Hepsiburada: listeden çıkan paket yaklaşık anla gönderilmiş görünür; paketlenmeden önceki kayıt ve iptal edilen adet sayılmaz', () => {
  const db = openDb(':memory:');
  const hb = (o: Partial<NormalizedLine>) => line({ marketplace: 'hepsiburada', rawStatus: 'Open', packageId: '', ...o });
  // Kalem önce paketsiz, sonra paketlenmiş gelir; sonra listeden çıkar (kargoya verildi).
  save(db, 'hepsiburada', [hb({ lineId: 'H1', orderNumber: 'HB1', quantity: 2 }), hb({ lineId: 'H2', orderNumber: 'HB2' })], NOW - 3 * HOUR, true);
  save(db, 'hepsiburada', [hb({ lineId: 'H1', orderNumber: 'HB1', quantity: 2, packageId: 'PK1', rawStatus: 'Packaged' }), hb({ lineId: 'H2', orderNumber: 'HB2', packageId: 'PK2', rawStatus: 'Packaged' })], NOW - 2 * HOUR, true);
  // H2 paketlenmiş ama hâlâ açık; H1 listeden çıkar.
  save(db, 'hepsiburada', [hb({ lineId: 'H2', orderNumber: 'HB2', packageId: 'PK2', rawStatus: 'Packaged' })], NOW - HOUR, true);
  saveCancellations(db, 'hepsiburada', [{ lineId: 'H1', orderNumber: 'HB1', quantity: 1, cancelledAt: NOW - 90 * 60_000, reason: '' }], NOW);

  const list = listSent(db, query(), NOW);
  assert.deepEqual(list.packages.map((p) => [p.orderNumber, p.state, p.quantity, p.shippedApprox, p.shippedAt]), [['HB1', 'BILGI_YOK', 1, true, NOW - HOUR]]);
});

test('PttAVM: açık sipariş kapanınca panelin gördüğü an kargolama anı sayılır', () => {
  const db = openDb(':memory:');
  save(db, 'pttavm', [line({ rawStatus: 'kargo_yapilmasi_bekleniyor' })], NOW - 5 * HOUR);
  save(db, 'pttavm', [line({ rawStatus: 'gonderilmis' })], NOW - 2 * HOUR);
  save(db, 'pttavm', [line({ rawStatus: 'tamamlandi' })], NOW - HOUR);
  const [pkg] = listSent(db, query(), NOW).packages;
  assert.equal(pkg!.shippedAt, NOW - 2 * HOUR);
  assert.equal(pkg!.shippedApprox, true);
  assert.equal(pkg!.state, 'TESLIM');
});

test('sorgu parametreleri doğrulanır, bilinmeyen değer varsayılana döner', () => {
  assert.deepEqual(parseSentQuery(new URLSearchParams('gun=7&durum=KARGODA&pazaryeri=trendyol&ara=  12 &sayfa=2')), {
    days: 7,
    state: 'KARGODA',
    marketplace: 'trendyol',
    query: '12',
    page: 2,
  });
  assert.deepEqual(parseSentQuery(new URLSearchParams('gun=99&durum=x&pazaryeri=amazon&sayfa=-1')), query());
});
