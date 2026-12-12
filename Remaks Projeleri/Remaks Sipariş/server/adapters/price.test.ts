import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kurus, lineAmount, money } from './common.ts';
import { parseOpenItem } from './hepsiburada.ts';
import { parseIdefixShipment } from './idefix.ts';
import { parseMiraklOrder } from './koctas.ts';
import { parseN11Package } from './n11.ts';
import { parsePazaramaOrder } from './pazarama.ts';
import { parsePttavmOrder } from './pttavm.ts';
import { parseTrendyolPackage } from './trendyol.ts';

// Trendyol, Hepsiburada, İdefix, Koçtaş ve PttAVM alan adları canlı yanıtlardan doğrulandı (2026-11-10).

test('tutar yardımcıları: nesne, metin ve sayı okunur; eksi ya da sayı olmayan değer bilinmiyor sayılır', () => {
  assert.equal(money({ currency: 'TRY', amount: 5099.14999 }), 5099.14999);
  assert.equal(money({ value: '85.5' }), 85.5);
  assert.equal(money('1099'), 1099);
  assert.equal(money(''), null);
  assert.equal(money('12,5'), null);
  assert.equal(money(-3), null);
  assert.equal(money(null), null);
  assert.equal(kurus(5099.14999), 509915);
  assert.equal(lineAmount(1156.77, 2), 231354);
  assert.equal(lineAmount(undefined, 2), null);
});

test('Trendyol: birim fiyat × adet; birim fiyat yoksa price', () => {
  const pkg = (line: Record<string, unknown>) => ({
    shipmentPackageId: 1,
    orderNumber: '1',
    shipmentPackageStatus: 'Created',
    lines: [{ lineId: 1, stockCode: 'A', ...line }],
  });
  assert.equal(parseTrendyolPackage(pkg({ quantity: 2, lineUnitPrice: 1156.77, price: 1, amount: 2000 }), 0).lines[0]?.amountKurus, 231354);
  assert.equal(parseTrendyolPackage(pkg({ quantity: 1, price: 1170.42 }), 0).lines[0]?.amountKurus, 117042);
  assert.equal(parseTrendyolPackage(pkg({ quantity: 1 }), 0).lines[0]?.amountKurus, null);
});

test('Hepsiburada: totalPrice.amount; yoksa unitPrice × adet', () => {
  assert.equal(parseOpenItem({ id: 'L1', orderNumber: '1', quantity: 1, totalPrice: { currency: 'TRY', amount: 5099.14999 } })?.amountKurus, 509915);
  assert.equal(parseOpenItem({ id: 'L1', orderNumber: '1', quantity: 2, unitPrice: { amount: 100 } })?.amountKurus, 20000);
  assert.equal(parseOpenItem({ id: 'L1', orderNumber: '1', quantity: 2 })?.amountKurus, null);
});

test('İdefix: indirimli tutar', () => {
  const shipment = { id: 7, orderNumber: '1', status: 'shipment_ready', items: [{ id: 1, price: 1099, discountedTotalPrice: 1088.01 }] };
  assert.equal(parseIdefixShipment(shipment).lines[0]?.amountKurus, 108801);
});

test('Koçtaş: kalem price alanı kargo hariç tutar', () => {
  const order = { order_id: 'K', order_state: 'SHIPPING', order_lines: [{ order_line_id: 'K-1', quantity: 1, price: 2794.99, total_price: 2894.99 }] };
  assert.equal(parseMiraklOrder(order).lines[0]?.amountKurus, 279499);
});

test('PttAVM: KDV dahil toplam tutardan indirim düşülür', () => {
  const order = (extra: Record<string, unknown>) => ({
    siparisNo: '1',
    siparisUrunler: [{ lineItemId: 1, toplamIslemAdedi: 1, siparisDurumu: 'tamamlandi', kdvDahilToplamTutar: 1099, ...extra }],
  });
  assert.equal(parsePttavmOrder(order({ indirimToplam: 0 })).lines[0]?.amountKurus, 109900);
  assert.equal(parsePttavmOrder(order({ indirimToplam: 100 })).lines[0]?.amountKurus, 99900);
});

test('n11 ve Pazarama: belgedeki alanlar okunur (canlı veriyle henüz doğrulanmadı)', () => {
  const n11 = { id: 5, orderNumber: '1', shipmentPackageStatus: 'Created', lines: [{ orderLineId: 9, quantity: 2, price: 150, dueAmount: 280 }] };
  assert.equal(parseN11Package(n11, 0).lines[0]?.amountKurus, 28000);
  const pazarama = { orderNumber: '1', items: [{ orderItemId: 'I', quantity: 1, orderItemStatus: 3, totalPrice: { value: 85, currency: 'TRY' } }] };
  assert.equal(parsePazaramaOrder(pazarama).lines[0]?.amountKurus, 8500);
});
