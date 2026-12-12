import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PANELS, placementFor, shortcutTarget, tabName } from './panel-gecis.ts';

const key = (code: string, mods: Partial<{ altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }> = {}) => ({
  code,
  altKey: true,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...mods,
});

test('panel geçişi: dört panel, sırası kısayollarla aynı', () => {
  assert.deepEqual(
    PANELS.map((p) => p.id),
    ['siparis', 'fiyat', 'maliyet', 'eticaret'],
  );
  assert.equal(tabName('fiyat'), 'remaks-fiyat');
});

test('panel geçişi: Alt + rakam', () => {
  assert.equal(shortcutTarget(key('Digit2'), 'siparis')?.id, 'fiyat');
  assert.equal(shortcutTarget(key('Digit4'), 'siparis')?.id, 'eticaret');
  assert.equal(shortcutTarget(key('Digit1'), 'siparis'), null, 'bulunulan panele geçilmez');
  assert.equal(shortcutTarget(key('Digit5'), 'siparis'), null);
  assert.equal(shortcutTarget(key('Digit2', { altKey: false }), 'siparis'), null);
  assert.equal(shortcutTarget(key('Digit2', { ctrlKey: true }), 'siparis'), null, 'Ctrl+Alt (AltGr) yazıya karışmaz');
  assert.equal(shortcutTarget(key('Numpad2'), 'siparis'), null, 'Alt + sayı tuş takımı Windows karakter girişidir');
});

test('panel geçişi: alttaki sabit öğeye göre yer', () => {
  const vp = { width: 1440, height: 900 };
  assert.deepEqual(placementFor(null, vp), { hidden: false, lift: 0 });
  // 64 px'lik kaydet çubuğu: düğme çubuğun 12 px üstüne çıkar.
  assert.deepEqual(placementFor({ top: 836, width: 1176, height: 64 }, vp), { hidden: false, lift: 56 });
  // Tam ekran pencere ya da çekmece: gizlenir.
  assert.deepEqual(placementFor({ top: 0, width: 1040, height: 900 }, vp), { hidden: true, lift: 0 });
  // Üstteki sabit başlık düğmenin altında değilse bir şey yapılmaz.
  assert.deepEqual(placementFor({ top: 900, width: 200, height: 10 }, vp), { hidden: false, lift: 0 });
});
