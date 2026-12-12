import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MarketplaceHealth } from '../../server/board.ts';
import { downStores, explainSyncError, formatDownFor } from './connectionAlert.ts';

const health = (over: Partial<MarketplaceHealth>): MarketplaceHealth => ({
  marketplace: 'n11',
  configured: true,
  state: 'ok',
  lastSuccessAt: 1_000,
  lastError: null,
  skipped: 0,
  stale: false,
  failCount: 0,
  failingSince: null,
  ...over,
});

test('tek seferlik hata kopukluk sayılmaz, art arda hata sayılır', () => {
  const once = health({ state: 'error', failCount: 1, failingSince: 5_000, lastError: 'merchantapi.idefix.com/oms/2632/list sunucu hatası (500)' });
  assert.equal(downStores([once]).length, 0);
  const down = downStores([{ ...once, failCount: 3 }]);
  assert.equal(down.length, 1);
  assert.equal(down[0]?.since, 5_000);
  assert.equal(down[0]?.needsAction, false, 'sunucu hatasında kullanıcının yapacağı bir şey yok');
});

test('bağlı olmayan mağaza uyarı vermez', () => {
  assert.equal(downStores([health({ configured: false, state: 'off', failCount: 9 })]).length, 0);
});

test('reddedilen anahtar için yapılacak iş yazılır', () => {
  const r = explainSyncError('n11', 'Pazaryeri API bilgilerini kabul etmedi. (hata 403). Bilgileri ve seçili ortamı kontrol edin.');
  assert.match(r.cause, /n11 API bilgilerini kabul etmiyor \(hata 403\)/);
  assert.match(r.fix, /yeni API bilgilerini/);
  assert.equal(r.needsAction, true);
});

test('ağ hatası ve bozuk yanıt ayrı anlatılır', () => {
  assert.match(explainSyncError('trendyol', 'fetch failed').cause, /ulaşılamıyor/);
  assert.match(explainSyncError('trendyol_modaks', 'apigw.trendyol.com/x geçerli JSON döndürmedi').cause, /Trendyol bozuk yanıt/);
});

test('süre okunur biçimde', () => {
  assert.equal(formatDownFor(0, 20 * 60_000), '20 dakikadır');
  assert.equal(formatDownFor(0, 5 * 3_600_000), '5 saattir');
  assert.equal(formatDownFor(0, 3 * 86_400_000), '3 gündür');
});
