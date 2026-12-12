import assert from 'node:assert/strict';
import { test } from 'node:test';
import { labelTabOf, pickBlocksLabel } from './labelFlow.ts';

test('etiket sekmesi: her paket tek sekmede', () => {
  assert.equal(labelTabOf(false, null), 'yazdirilacak');
  assert.equal(labelTabOf(false, 'atlandi'), 'yazdirilacak');
  assert.equal(labelTabOf(false, 'ok'), 'yazdirildi');
  assert.equal(labelTabOf(false, 'hata'), 'sorunlu');
  assert.equal(labelTabOf(false, 'belirsiz'), 'sorunlu');
  assert.equal(labelTabOf(true, null), 'sorunlu');
  assert.equal(labelTabOf(true, 'ok'), 'sorunlu');
  // Toplamaya alınamayan Trendyol paketi sorunlu; etiketi sonradan alındıysa yazdırıldı sayılır.
  assert.equal(labelTabOf(false, null, true), 'sorunlu');
  assert.equal(labelTabOf(false, 'ok', true), 'yazdirildi');
});

test('yalnızca açık ret etiketi engeller', () => {
  assert.equal(pickBlocksLabel('hata'), true);
  assert.equal(pickBlocksLabel('belirsiz'), false);
  assert.equal(pickBlocksLabel('atlandi'), false);
  assert.equal(pickBlocksLabel('ok'), false);
  assert.equal(pickBlocksLabel(undefined), false);
});
