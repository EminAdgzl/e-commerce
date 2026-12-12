import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BoardGroup, BoardLine } from '../../server/board.ts';
import { searchOrders } from './quickSearch.ts';

function line(over: Partial<BoardLine>): BoardLine {
  return {
    marketplace: 'trendyol',
    packageId: 'P1',
    lineId: 'L1',
    orderNumber: '1000',
    rawStockCode: 'RMK-A',
    productName: 'Pazaryeri adı',
    displayName: null,
    customerName: 'Ali Veli',
    cargoCompany: 'Yurtiçi',
    cargoCode: '7300111',
    quantity: 1,
    rawStatus: 'Created',
    panelStatus: 'ISLEMDE',
    deadlineAt: null,
    extensionDeadlineAt: null,
    orderDate: null,
    urgency: 'SONRA',
    stale: false,
    ...over,
  };
}

const group = (lines: BoardLine[]): BoardGroup => ({
  sku: lines[0]!.rawStockCode,
  productName: '',
  displayName: null,
  needsMapping: false,
  approvalQty: 0,
  processingQty: 0,
  otherQty: 0,
  qtyByMarketplace: {},
  worstUrgency: 'SONRA',
  nearestDeadline: null,
  lines,
});

const groups = [
  group([
    line({ lineId: 'a1', orderNumber: '1000', cargoCode: '7300111' }),
    line({ lineId: 'b1', orderNumber: '2000', cargoCode: '7300222', urgency: 'GECIKMIS', customerName: 'Ayşe Kara' }),
  ]),
  group([
    line({ lineId: 'a2', orderNumber: '1000', rawStockCode: 'RMK-B', cargoCode: '7300 999', displayName: 'Kitaplık Beyaz' }),
    line({ lineId: 'c1', marketplace: 'hepsiburada', orderNumber: '1000', rawStockCode: 'RMK-B', cargoCode: '' }),
  ]),
];

test('sipariş başına tek satır; siparişin bütün kalemleri toplanır, pazaryeri ayrı sayılır', () => {
  const { hits, total } = searchOrders(groups, '1000');
  assert.equal(total, 2);
  assert.deepEqual(hits.map((h) => [h.marketplace, h.orderNumber, h.lines.length, h.matchedBy]), [
    ['trendyol', '1000', 2, 'siparis'],
    ['hepsiburada', '1000', 1, 'siparis'],
  ]);
});

test('kargo kodu boşluk ve tire farkı gözetmeden bulunur; eşleşen paketin kodu gösterilir', () => {
  const { hits } = searchOrders(groups, '7300-999');
  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.matchedBy, 'kargoKodu');
  assert.equal(hits[0]!.matchedText, '7300 999');
});

test('tam eşleşme önce, sonra gecikmiş sipariş; isim ve müşteri adıyla da bulunur; kısa arama boş döner', () => {
  assert.deepEqual(searchOrders(groups, '7300').hits.map((h) => h.orderNumber), ['2000', '1000']);
  assert.deepEqual(searchOrders(groups, 'kitaplık').hits.map((h) => [h.orderNumber, h.matchedBy]), [['1000', 'urun']]);
  assert.deepEqual(searchOrders(groups, 'AYŞE').hits.map((h) => h.orderNumber), ['2000']);
  assert.equal(searchOrders(groups, '7').total, 0);
  assert.equal(searchOrders(groups, 'yok-böyle').total, 0);
});
