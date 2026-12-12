import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cargoCode } from './common.ts';
import { parseOpenItem, parsePackage } from './hepsiburada.ts';
import { parseIdefixShipment } from './idefix.ts';
import { parseMiraklOrder } from './koctas.ts';
import { parseN11Package } from './n11.ts';
import { parsePazaramaOrder } from './pazarama.ts';
import { parsePttavmOrder } from './pttavm.ts';
import { parseTrendyolPackage } from './trendyol.ts';

// Alan adları canlı yanıtlardan doğrulandı (2026-11-09); her pazaryerinde farklı.

test('kargo kodu: atanmamış 0 boş sayılır, güvenli olmayan büyük sayı yanlış gösterilmez', () => {
  assert.equal(cargoCode(7330012345678901), '7330012345678901');
  assert.equal(cargoCode(' 655675687 '), '655675687');
  assert.equal(cargoCode(0), '');
  assert.equal(cargoCode('0'), '');
  assert.equal(cargoCode(null), '');
  assert.equal(cargoCode(98765432109876543), '');
});

test('Trendyol kargo kodu cargoTrackingNumber, kargo firmasının takip numarası değil', () => {
  const { lines } = parseTrendyolPackage(
    {
      shipmentPackageId: 3001,
      orderNumber: '10001',
      shipmentPackageStatus: 'Created',
      cargoTrackingNumber: 7330012345678901,
      cargoSenderNumber: '1234567890123',
      lines: [{ lineId: 1, quantity: 1, stockCode: 'RMK-1' }],
    },
    0,
  );
  assert.equal(lines[0]?.cargoCode, '7330012345678901');
});

test('n11 kargo kodu cargoTrackingNumber', () => {
  const { lines } = parseN11Package(
    {
      id: 5,
      orderNumber: '2001',
      shipmentPackageStatus: 'Created',
      cargoTrackingNumber: '211234567890123',
      lines: [{ orderLineId: 9, quantity: 1, orderItemLineItemStatusName: 'Created' }],
    },
    0,
  );
  assert.equal(lines[0]?.cargoCode, '211234567890123');
});

test('Hepsiburada kargo kodu paket barkodu; paketlenmemiş kalemde boş', () => {
  const { lines } = parsePackage({
    packageNumber: 'PK1',
    status: 'Open',
    barcode: '12345678901234',
    items: [{ lineItemId: 'L1', orderNumber: '3001', quantity: 1 }],
  });
  assert.equal(lines[0]?.cargoCode, '12345678901234');
  assert.equal(parseOpenItem({ id: 'L2', orderNumber: '3002', quantity: 1, barcode: null })?.cargoCode, '');
});

test('İdefix kargo kodu cargoKey; yoksa cargoTrackingNumber', () => {
  const shipment = (extra: Record<string, unknown>) => ({ id: 7, orderNumber: '4001', status: 'shipment_ready', items: [{ id: 1 }], ...extra });
  assert.equal(parseIdefixShipment(shipment({ cargoKey: '123456789012', cargoTrackingNumber: '9999999999999' })).lines[0]?.cargoCode, '123456789012');
  assert.equal(parseIdefixShipment(shipment({ cargoKey: null, cargoTrackingNumber: '9999999999999' })).lines[0]?.cargoCode, '9999999999999');
});

test('Pazarama kargo kodu cargo.trackingNumber', () => {
  const { lines } = parsePazaramaOrder({
    orderNumber: '5001',
    items: [{ orderItemId: 'I1', quantity: 1, orderItemStatus: 3, cargo: { companyName: 'Aras Kargo', trackingNumber: '655675687' } }],
  });
  assert.equal(lines[0]?.cargoCode, '655675687');
});

test('Koçtaş kargo kodu shipping_tracking', () => {
  const { lines } = parseMiraklOrder({
    order_id: 'K-1',
    order_state: 'SHIPPING',
    shipping_tracking: '123456789012',
    order_lines: [{ order_line_id: 'K-1-1', quantity: 1 }],
  });
  assert.equal(lines[0]?.cargoCode, '123456789012');
});

test('PttAVM kargo kodu kargoBarkod', () => {
  const { lines } = parsePttavmOrder({
    siparisNo: '6001',
    kargoBarkod: 'PTT123',
    siparisUrunler: [{ lineItemId: 1, toplamIslemAdedi: 1, siparisDurumu: 'kargo_yapilmasi_bekleniyor' }],
  });
  assert.equal(lines[0]?.cargoCode, 'PTT123');
});
