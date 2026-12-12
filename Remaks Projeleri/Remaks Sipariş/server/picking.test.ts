import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTrendyolAdapter, trendyolPickingBody } from './adapters/trendyol.ts';
import { openDb } from './db.ts';
import type { NormalizedLine } from './domain.ts';
import { PermanentError } from './http-client.ts';
import { describePickingError, logPicking, PICKING_REPEAT_MS, pickingPrecheck, recentPickings } from './picking.ts';
import { saveFetch } from './sync.ts';
import { canPick, pickStateOf } from '../web/src/cargoView.ts';

const NOW = Date.parse('2026-11-21T10:00:00+03:00');

const line = (packageId: string, lineId: string, rawStatus: string, quantity = 1): NormalizedLine => ({
  marketplace: 'trendyol',
  packageId,
  lineId,
  orderNumber: `S-${packageId}`,
  rawStockCode: 'RMK-1',
  productName: 'Koltuk',
  customerName: 'Örnek',
  cargoCompany: 'Trendyol Express Marketplace',
  cargoCode: '7330001',
  quantity,
  amountKurus: null,
  rawStatus,
  deadlineAt: NOW + 3_600_000,
  extensionDeadlineAt: null,
  orderDate: NOW - 3_600_000,
  sourceModifiedAt: NOW - 3_600_000,
});

function dbWithPackages() {
  const db = openDb(':memory:');
  saveFetch(
    db,
    { marketplace: 'trendyol' },
    [
      line('P1', '1001', 'ReadyToShip', 2),
      line('P1', '1002', 'ReadyToShip'),
      line('P2', '2001', 'Picking'),
      line('P3', '3001', 'Created'),
      line('P4', '4001', 'Delivered'),
      line('P5', 'abc', 'ReadyToShip'),
    ],
    false,
    NOW,
  );
  return db;
}

test('Picking gövdesi: kalem numarası sayı olarak, statü Picking; geçersiz kalem gönderilmez', () => {
  assert.equal(
    trendyolPickingBody([
      { lineId: '1001', quantity: 2 },
      { lineId: '99999999999999999', quantity: 1 },
    ]),
    '{"lines":[{"lineId":1001,"quantity":2},{"lineId":99999999999999999,"quantity":1}],"params":{},"status":"Picking"}',
  );
  assert.throws(() => trendyolPickingBody([{ lineId: '1,"x":1', quantity: 1 }]), PermanentError);
  assert.throws(() => trendyolPickingBody([{ lineId: '1', quantity: 0 }]), PermanentError);
  assert.throws(() => trendyolPickingBody([]), PermanentError);
});

test('Trendyol Picking bildirimi doğru adrese, PUT ve tek denemeyle gider', async () => {
  const calls: Array<{ url: string; body: unknown; method?: string; once?: boolean }> = [];
  const adapter = createTrendyolAdapter({ sellerId: '1234', apiKey: 'k', apiSecret: 's', deadlineShiftMs: 0 }, async (url, _h, post) => {
    calls.push({ url, body: JSON.parse(String(post?.body)), method: post?.method, once: post?.once });
    return null;
  }, 0);
  await adapter.markPicking!('3345678', [{ lineId: '1001', quantity: 2 }]);
  assert.deepEqual(calls, [
    {
      url: 'https://apigw.trendyol.com/integration/order/sellers/1234/shipment-packages/3345678',
      body: { lines: [{ lineId: 1001, quantity: 2 }], params: {}, status: 'Picking' },
      method: 'PUT',
      once: true,
    },
  ]);
});

test('ön denetim: yalnızca yeni (ReadyToShip/Created) açık Trendyol paketi, bütün kalemleriyle gider', () => {
  const db = dbWithPackages();
  assert.deepEqual(pickingPrecheck(db, 'trendyol', 'P1', NOW), {
    orderNumber: 'S-P1',
    lines: [
      { lineId: '1001', quantity: 2 },
      { lineId: '1002', quantity: 1 },
    ],
    skip: null,
  });
  assert.equal(pickingPrecheck(db, 'trendyol', 'P3', NOW).skip, null);
  assert.match(pickingPrecheck(db, 'trendyol', 'P2', NOW).skip ?? '', /Zaten işleme alınmış.*Toplanıyor/);
  assert.match(pickingPrecheck(db, 'trendyol', 'P4', NOW).skip ?? '', /açık değil/);
  assert.match(pickingPrecheck(db, 'trendyol', 'YOK', NOW).skip ?? '', /bulunamadı/);
  assert.match(pickingPrecheck(db, 'trendyol', 'P5', NOW).skip ?? '', /kalem bilgisi/);
  assert.match(pickingPrecheck(db, 'hepsiburada', 'P1', NOW).skip ?? '', /yalnızca Trendyol/);
});

test('kabul edilen ya da yanıtı gelmeyen paket 30 dakika yeniden gönderilmez; reddedilen hemen denenebilir', () => {
  const db = dbWithPackages();
  const entry = { marketplace: 'trendyol' as const, packageId: 'P1', orderNumber: 'S-P1', actor: 'Emin' };
  logPicking(db, { ...entry, at: NOW, result: 'hata', error: 'reddedildi' });
  assert.equal(pickingPrecheck(db, 'trendyol', 'P1', NOW + 1_000).skip, null);
  logPicking(db, { ...entry, at: NOW + 2_000, result: 'belirsiz', error: 'yanıt yok' });
  assert.match(pickingPrecheck(db, 'trendyol', 'P1', NOW + 60_000).skip ?? '', /yanıt gelmedi/);
  assert.equal(pickingPrecheck(db, 'trendyol', 'P1', NOW + 2_000 + PICKING_REPEAT_MS).skip, null);
  logPicking(db, { ...entry, at: NOW + 3_000, result: 'ok', error: null });
  assert.match(pickingPrecheck(db, 'trendyol', 'P1', NOW + 60_000).skip ?? '', /Az önce toplamaya alındı/);
  const recent = recentPickings(db, NOW + 60_000);
  assert.equal(recent.length, 1);
  assert.equal(recent[0]?.result, 'ok');
});

test('hata metinleri: ret sebebi gösterilir, yanıt gelmezse belirsiz', () => {
  const rejected = new PermanentError('Trendyol isteği reddetti (400)');
  rejected.detail = JSON.stringify({ errors: [{ message: 'Paket statüsü uygun değil' }] });
  assert.deepEqual(describePickingError(rejected, 'trendyol'), {
    result: 'hata',
    message: 'Trendyol kabul etmedi (hata 400): Paket statüsü uygun değil. Statü değişmedi.',
  });
  assert.equal(describePickingError(new Error('zaman aşımı'), 'trendyol_modaks').result, 'belirsiz');
});

test('ekrandaki toplama durumu', () => {
  const row = { base: 'trendyol' as const, rawStatus: 'ReadyToShip' };
  assert.equal(pickStateOf(row, null, NOW), 'bekliyor');
  assert.equal(pickStateOf({ ...row, rawStatus: 'Picking' }, null, NOW), null);
  assert.equal(pickStateOf({ base: 'hepsiburada', rawStatus: 'Open' }, null, NOW), null);
  assert.equal(pickStateOf(row, { status: 'ok', at: NOW }, NOW + 60_000), 'gonderildi');
  assert.equal(pickStateOf(row, { status: 'belirsiz', at: NOW }, NOW + 60_000), 'yanit-yok');
  assert.equal(pickStateOf(row, { status: 'hata', at: NOW }, NOW + 60_000), 'hata');
  assert.equal(pickStateOf(row, { status: 'belirsiz', at: NOW }, NOW + PICKING_REPEAT_MS), 'bekliyor');
  assert.equal(canPick('hata'), true);
  assert.equal(canPick('gonderildi'), false);
});
