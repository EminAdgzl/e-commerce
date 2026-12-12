import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSearch, fold, highlightRanges, words } from './search.ts';

interface P {
  sku: string;
  title: string;
  barcodes: string[];
}
const products: P[] = [
  { sku: 'RMK-KTP-3B', title: 'Modüler Kitaplık 3 Raflı Beyaz', barcodes: ['8683301234567'] },
  { sku: 'RMK-KTP-5B', title: 'Modüler Kitaplık 5 Raflı Beyaz', barcodes: ['8683301234574'] },
  { sku: 'RMK-KTP-3M', title: 'Modüler Kitaplık 3 Raflı Meşe', barcodes: ['8683301234581'] },
  { sku: 'RMK-BNY-30', title: 'Banyo Rafı 30 cm Beyaz', barcodes: ['8683309999993'] },
  { sku: 'RMK-TV-160-D', title: 'Sinem Televizyon Ünitesi 160 cm Meşe Ceviz', barcodes: ['8683301113333'] },
];
const search = createSearch(products, (p) => ({ texts: [p.title], codes: [p.sku, ...p.barcodes] }));
const skus = (q: string) => search(q).items.map((p) => p.sku);

test('kullanıcının sorgusu: "3 raflı kitaplık - beyaz" yalnızca 3 raflı beyaz kitaplığı bulur', () => {
  assert.deepEqual(skus('3 raflı kitaplık - beyaz'), ['RMK-KTP-3B']);
});

test('sayı tam eşleşir; barkoddaki rakamlar kelime sayılmaz', () => {
  assert.deepEqual(skus('3 raflı').sort(), ['RMK-KTP-3B', 'RMK-KTP-3M']);
  assert.ok(!skus('3').includes('RMK-BNY-30'), '"3", "30" ile eşleşmez');
});

test('Türkçe harf ve büyük/küçük fark etmez; kelime başı yeter', () => {
  assert.equal(fold('KİTAPLIK Işık Şeker'), 'kitaplik isik seker');
  assert.deepEqual(skus('kitaplik rafli mese'), ['RMK-KTP-3M']);
  assert.deepEqual(skus('telev'), ['RMK-TV-160-D']);
});

test('tek harf yazım hatası tolere edilir', () => {
  assert.deepEqual(skus('kitaplk 5'), ['RMK-KTP-5B']);
  assert.deepEqual(skus('televizyn'), ['RMK-TV-160-D']);
});

test('stok kodu ve barkod: tamamı ya da bir kısmı', () => {
  assert.deepEqual(skus('rmk-ktp-5b'), ['RMK-KTP-5B']);
  assert.deepEqual(skus('8683309999993'), ['RMK-BNY-30']);
  assert.equal(skus('ktp')[0]?.startsWith('RMK-KTP'), true);
  assert.deepEqual(skus('234574'), ['RMK-KTP-5B'], 'barkodun bir parçası');
});

test('tam sonuç yoksa bir kelimesi eksik yakın sonuçlar döner', () => {
  const r = search('7 raflı kitaplık beyaz');
  assert.equal(r.partial, true);
  assert.ok(r.items.some((p) => p.sku === 'RMK-KTP-3B'));
});

test('kelime bölme ve vurgulama', () => {
  assert.deepEqual(words('120x60 cm, 3Raflı'), ['120', 'x', '60', 'cm', '3', 'rafli']);
  assert.deepEqual(highlightRanges('Modüler Kitaplık 3 Raflı', ['kitap', '3']), [
    [8, 13],
    [17, 18],
  ]);
});
