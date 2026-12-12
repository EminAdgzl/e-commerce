import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toPanelStatus, urgencyOf } from './domain.ts';

// 2026-11-06 12:00 İstanbul
const NOW = Date.parse('2026-11-06T12:00:00+03:00');
const at = (iso: string) => Date.parse(`${iso}+03:00`);

test('statüler kullanıcının kararına göre eşlenir', () => {
  assert.equal(toPanelStatus('trendyol', 'Created'), 'ONAY_BEKLIYOR');
  assert.equal(toPanelStatus('hepsiburada', 'Open'), 'ONAY_BEKLIYOR');
  assert.equal(toPanelStatus('hepsiburada', 'Unpacked'), 'ONAY_BEKLIYOR');
  assert.equal(toPanelStatus('n11', 'Picking'), 'ISLEMDE');
  assert.equal(toPanelStatus('trendyol', 'Awaiting'), 'ODEME_BEKLIYOR');
  assert.equal(toPanelStatus('hepsiburada', 'PaymentAwaiting'), 'ODEME_BEKLIYOR');
});

test('Trendyol canlı veride görülen statüler satıcı panelindeki sekmelerle eşleşir', () => {
  // 2026-11-06: "Yeni" 122 sipariş / ReadyToShip 123 paket, "İşleme alınanlar" 1539 / Picking 1539 paket
  assert.equal(toPanelStatus('trendyol', 'ReadyToShip'), 'ONAY_BEKLIYOR');
  assert.equal(toPanelStatus('trendyol', 'Picking'), 'ISLEMDE');
  assert.equal(toPanelStatus('trendyol', 'UnDeliveredAndReturned'), 'KAPANDI');
  assert.equal(toPanelStatus('trendyol', 'Reset'), 'KAPANDI');
});

test('bölünen paket ve iptal aktif sayılmaz', () => {
  assert.equal(toPanelStatus('trendyol', 'UnPacked'), 'PASIF');
  assert.equal(toPanelStatus('trendyol', 'Cancelled'), 'PASIF');
  assert.equal(toPanelStatus('n11', 'Unpacked'), 'PASIF');
});

test('n11 örneğindeki baştaki boşluk statüyü bozmaz', () => {
  assert.equal(toPanelStatus('n11', ' Shipped'), 'KAPANDI');
});

test('tanınmayan statü gizlenmez', () => {
  assert.equal(toPanelStatus('trendyol', 'Repack'), 'BILINMIYOR');
  assert.equal(toPanelStatus('trendyol', 'Verified'), 'BILINMIYOR');
});

test('son tarih geçtiyse gecikmiştir, tam şu an değildir', () => {
  assert.equal(urgencyOf(NOW - 1, NOW, 17), 'GECIKMIS');
  assert.equal(urgencyOf(NOW, NOW, 17), 'BUGUN');
});

test('gün sınırı UTC değil İstanbul saatine göredir', () => {
  // UTC'de 6 Kasım 20:59 ama İstanbul'da 6 Kasım 23:59
  assert.equal(urgencyOf(at('2026-11-06T23:59:00'), NOW, 17), 'BUGUN');
  // UTC'de hâlâ 6 Kasım 21:30 ama İstanbul'da 7 Kasım 00:30; kesim 0 iken yarın sayılır
  assert.equal(urgencyOf(at('2026-11-07T00:30:00'), NOW, 0), 'YARIN');
});

test('yarın kesim saatinden önce biten sipariş bugün sayılır', () => {
  assert.equal(urgencyOf(at('2026-11-07T16:59:00'), NOW, 17), 'BUGUN');
  assert.equal(urgencyOf(at('2026-11-07T17:00:00'), NOW, 17), 'YARIN');
});

test('daha ileri tarih ve boş tarih', () => {
  assert.equal(urgencyOf(at('2026-11-08T09:00:00'), NOW, 17), 'SONRA');
  assert.equal(urgencyOf(null, NOW, 17), 'TERMIN_YOK');
});
