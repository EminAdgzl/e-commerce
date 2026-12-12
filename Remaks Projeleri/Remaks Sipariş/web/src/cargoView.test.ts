import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BoardGroup, BoardLine } from '../../server/board.ts';
import { changedCodes, codesText, matchOrderNumbers, packagesForCargo, pageWindow, parseOrderNumbers, rowStateOf, type Attempt, type RowKind } from './cargoView.ts';

const NOW = Date.parse('2026-11-14T10:00:00+03:00');

const line = (over: Partial<BoardLine>): BoardLine => ({
  marketplace: 'trendyol',
  packageId: 'P1',
  lineId: 'L1',
  orderNumber: 'S1',
  rawStockCode: 'RMK-1',
  productName: 'Koltuk',
  displayName: null,
  customerName: 'Ayşe',
  cargoCompany: 'Aras Kargo Marketplace',
  cargoCode: '',
  quantity: 1,
  rawStatus: 'Picking',
  panelStatus: 'ISLEMDE',
  deadlineAt: NOW + 3_600_000,
  extensionDeadlineAt: null,
  orderDate: NOW - 3_600_000,
  urgency: 'BUGUN',
  stale: false,
  ...over,
});

const group = (lines: BoardLine[]) => ({ sku: 'RMK-1', lines }) as unknown as BoardGroup;

test('kargo listesi: açık Trendyol ve Hepsiburada paketleri, paket başına tek satır; Hepsiburada paketsiz kalem kendi satırı', () => {
  const rows = packagesForCargo([
    group([
      line({ lineId: 'L1', productName: 'Koltuk', quantity: 2 }),
      line({ lineId: 'L2', productName: 'Sehpa', urgency: 'GECIKMIS', deadlineAt: NOW - 60_000 }),
      line({ marketplace: 'hepsiburada', packageId: '', lineId: 'HL1', orderNumber: 'HB9' }),
      line({ marketplace: 'n11', packageId: 'N1' }),
      line({ packageId: 'P2', panelStatus: 'KAPANDI' }),
      line({ marketplace: 'trendyol_modaks', packageId: 'M1', cargoCompany: 'Trendyol Express Marketplace' }),
    ]),
  ]);
  assert.deepEqual(rows.map((r) => r.key), ['trendyol|P1', 'hepsiburada|kalem:HL1', 'trendyol_modaks|M1']);
  assert.equal(rows[0]!.products, '2 × Koltuk, Sehpa');
  assert.equal(rows[0]!.late, true);
  assert.equal(rows[0]!.carrier, 'ARASMP');
  assert.equal(rows[2]!.carrier, 'TEXMP');
});

test('satır durumu: kabul edilen değişiklik listede görününce doğrulanır, görünmezse 10 dakika sonra uyarır', () => {
  const ok: Attempt = { status: 'ok', message: '', at: NOW, toProvider: 'TEXMP', toName: 'Trendyol Express', actor: 'Emin' };
  const aras = { marketplace: 'trendyol' as const, cargoCompany: 'Aras Kargo Marketplace' };
  const tex = { marketplace: 'trendyol' as const, cargoCompany: 'Trendyol Express Marketplace' };
  // Henüz eski firmada: bekleniyor ve 5 dakika kilitli.
  assert.deepEqual(rowStateOf(aras, ok, NOW + 60_000), { kind: 'waiting', attempt: ok, lockMinutes: 4 });
  // Liste yeni firmayı gösteriyor: doğrulandı.
  assert.equal(rowStateOf(tex, ok, NOW + 60_000).kind, 'verified');
  // 10 dakika geçti, hâlâ eski firma: uyarı; kilit kalktı.
  assert.deepEqual(rowStateOf(aras, ok, NOW + 11 * 60_000), { kind: 'mismatch', attempt: ok, lockMinutes: 0 });
  // Reddedilen ve sonucu belirsiz deneme de kilitler; gönderilmeyen (atlanan) kilitlemez.
  assert.equal(rowStateOf(aras, { ...ok, status: 'hata' }, NOW).lockMinutes, 5);
  assert.equal(rowStateOf(aras, { ...ok, status: 'atlandi' }, NOW).lockMinutes, 0);
  assert.equal(rowStateOf(aras, { ...ok, status: 'belirsiz' }, NOW).lockMinutes, 5);
  assert.equal(rowStateOf(aras, null, NOW).kind, null);
  // Hepsiburada: kısa ad "HX" ile seçilen HepsiJet, listede "HepsiJet" görününce doğrulanır; kilit 2 dakika.
  const hx: Attempt = { status: 'ok', message: '', at: NOW, toProvider: 'HX', toName: 'HepsiJet', actor: 'Emin' };
  assert.equal(rowStateOf({ marketplace: 'hepsiburada', cargoCompany: 'HepsiJet' }, hx, NOW + 60_000).kind, 'verified');
  assert.equal(rowStateOf({ marketplace: 'hepsiburada', cargoCompany: 'Aras Kargo' }, hx, NOW + 60_000).lockMinutes, 1);
});

test('toplu sipariş numarası: ayraçlar, tekrarlar, paket numarası ve bulunamayanlar', () => {
  assert.deepEqual(parseOrderNumbers(' 111\n222, 333;444  111\n#555\n'), ['111', '222', '333', '444', '555']);
  const rows = packagesForCargo([
    group([
      line({ packageId: 'P1', orderNumber: '111' }),
      line({ packageId: 'P2', orderNumber: '111', lineId: 'L2' }),
      line({ packageId: 'P3', orderNumber: '222', lineId: 'L3' }),
    ]),
  ]);
  const { matched, missing } = matchOrderNumbers(rows, ['111', 'p3', '999']);
  assert.deepEqual(matched.map((r) => r.packageId).sort(), ['P1', 'P2', 'P3']);
  assert.deepEqual(missing, ['999']);
});

test('yeni kargo kodları: yalnızca değişenler, verilen sırayla; bekleyenler sayılır', () => {
  const rows = packagesForCargo([
    group([
      line({ packageId: 'P1', orderNumber: '111', cargoCode: '7330001' }),
      line({ packageId: 'P2', orderNumber: '222', lineId: 'L2', cargoCode: '7330002' }),
      line({ packageId: 'P3', orderNumber: '333', lineId: 'L3', cargoCode: '' }),
      line({ packageId: 'P4', orderNumber: '444', lineId: 'L4', cargoCode: '7330004' }),
      line({ packageId: 'P5', orderNumber: '555', lineId: 'L5', cargoCode: '7330005' }),
    ]),
  ]);
  const kinds: Record<string, RowKind | null> = { P1: 'verified', P2: 'verified', P3: 'verified', P4: 'waiting', P5: 'hata' };
  // Kullanıcının yapıştırdığı sıra: 222 önce.
  const ordered = ['P2', 'P5', 'P1', 'P3', 'P4'].map((id) => rows.find((r) => r.packageId === id)!);
  const { ready, pending } = changedCodes(ordered, (r) => kinds[r.packageId] ?? null);
  assert.deepEqual(ready.map((r) => r.cargoCode), ['7330002', '7330001']);
  assert.equal(pending, 2);
  assert.equal(codesText(ready, false), '7330002\n7330001');
  assert.equal(codesText(ready, true), '222\t7330002\n111\t7330001');
});

test('sayfalama: 25/50/100 satır, liste kısalınca son sayfaya çekilir', () => {
  assert.deepEqual(pageWindow(140, 25, 0), { page: 0, pages: 6, from: 0, to: 25 });
  assert.deepEqual(pageWindow(140, 25, 5), { page: 5, pages: 6, from: 125, to: 140 });
  assert.deepEqual(pageWindow(30, 25, 5), { page: 1, pages: 2, from: 25, to: 30 });
  assert.deepEqual(pageWindow(0, 50, 3), { page: 0, pages: 1, from: 0, to: 0 });
});
