import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blackAndWhite, fitToPaper, inkBox, splitZpl, zplSize } from './labelRender.ts';

test('ZPL etiket boyutu ^PW ve ^LL ile bulunur (203 dpi: 8 nokta = 1 mm), yoksa 100 × 100 mm', () => {
  assert.deepEqual(zplSize('^XA^PW800^LL1200^FDx^FS^XZ'), { widthMm: 100, heightMm: 150 });
  assert.deepEqual(zplSize('^XA^pw812^ll812^XZ'), { widthMm: 101.5, heightMm: 101.5 });
  assert.deepEqual(zplSize('^XA^FDx^FS^XZ'), { widthMm: 100, heightMm: 100 });
  // Saçma değerler yok sayılır.
  assert.deepEqual(zplSize('^XA^PW5^LL99999^XZ'), { widthMm: 100, heightMm: 100 });
});

test('birden çok koli etiketi ayrı sayfalara bölünür', () => {
  assert.deepEqual(splitZpl('^XA^FD1^FS^XZ\n^XA^FD2^FS^XZ'), ['^XA^FD1^FS^XZ', '^XA^FD2^FS^XZ']);
  assert.deepEqual(splitZpl('^XA^FD1^FS^XZ'), ['^XA^FD1^FS^XZ']);
});

test('etiket kağıda oranı korunarak sığdırılır', () => {
  assert.deepEqual(fitToPaper({ widthMm: 107, heightMm: 64 }, '100x100'), { widthMm: 100, heightMm: 59.8 });
  assert.deepEqual(fitToPaper({ widthMm: 100, heightMm: 150 }, '100x100'), { widthMm: 66.6, heightMm: 100 });
  assert.deepEqual(fitToPaper({ widthMm: 107, heightMm: 64 }, 'auto'), { widthMm: 107, heightMm: 64 });
});

test('boşluk kırpma: koyu piksellerin kapladığı alan bulunur', () => {
  const w = 10;
  const h = 8;
  const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  const ink = (x: number, y: number) => rgba.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
  assert.equal(inkBox(rgba, w, h), null);
  ink(2, 5);
  ink(7, 6);
  assert.deepEqual(inkBox(rgba, w, h), { left: 2, top: 5, right: 7, bottom: 6 });
});
test('150 × 100 yatay kağıtta Hepsiburada etiketi büyür; termal baskı için tam siyah-beyaz', () => {
  assert.deepEqual(fitToPaper({ widthMm: 107, heightMm: 64 }, '150x100'), { widthMm: 150, heightMm: 89.7 });
  const px = new Uint8ClampedArray([40, 40, 40, 255, 200, 200, 200, 255, 150, 150, 150, 128]);
  blackAndWhite(px);
  assert.deepEqual([...px], [0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255]);
});