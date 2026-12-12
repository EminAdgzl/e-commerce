import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from './db.ts';
import type { Marketplace, NormalizedLine } from './domain.ts';
import { buildSkuAudit, codeProblem, normalizeName } from './skuAudit.ts';
import { saveFetch } from './sync.ts';

const NOW = Date.parse('2026-11-10T12:00:00+03:00');
let seq = 0;

function seed(rows: Array<[Marketplace, string, string, number?]>) {
  const db = openDb(':memory:');
  const byMarket = new Map<Marketplace, NormalizedLine[]>();
  for (const [marketplace, code, name, quantity = 1] of rows) {
    seq++;
    const line: NormalizedLine = {
      marketplace,
      packageId: `P${seq}`,
      lineId: `L${seq}`,
      orderNumber: `O${seq}`,
      rawStockCode: code,
      productName: name,
      customerName: '',
      cargoCompany: '',
      cargoCode: '',
      quantity,
      rawStatus: 'Delivered',
      deadlineAt: null,
      extensionDeadlineAt: null,
      orderDate: NOW - seq * 3_600_000,
      sourceModifiedAt: null,
    };
    byMarket.set(marketplace, [...(byMarket.get(marketplace) ?? []), line]);
  }
  for (const [marketplace, lines] of byMarket) saveFetch(db, { marketplace }, lines, false, NOW);
  return db;
}

test('ad karşılaştırması harf, boşluk ve ", one size" farkını saymaz', () => {
  assert.equal(normalizeName('Pınar 5 Raflı  Kitaplık, one size'), normalizeName('PINAR 5 raflı kitaplık'.replace('PINAR', 'Pınar')));
  assert.equal(normalizeName(' Masa   Beyaz '), 'masa beyaz');
  assert.equal(normalizeName('5 Raflı Kitaplık - Beyaz RMTY0000013, one size'), normalizeName('5 Raflı Kitaplık - Beyaz, RMTY0000013,'));
});

test('hatalı kodlar: boş, HB:, merchantSku, yalnızca rakam', () => {
  assert.equal(codeProblem(''), 'Stok kodu boş');
  assert.match(codeProblem('HB:HBV00001')!, /Hepsiburada/);
  assert.match(codeProblem('merchantSku')!, /merchantSku/);
  assert.match(codeProblem('0000013')!, /rakam/);
  assert.equal(codeProblem('RMKM-1P-0001'), null);
});

test('aynı kod farklı ad, aynı ad farklı kod ve aynı mağaza işareti bulunur', () => {
  const db = seed([
    // Kod iki ada verilmiş, Trendyol'da iki farklı ürün: aynı mağazada.
    ['trendyol', 'RMKM-1', 'Kitaplık Beyaz', 3],
    ['trendyol', 'RMKM-1', 'Masa Ceviz', 1],
    // Yalnızca yazım farkı: çakışma sayılmaz.
    ['trendyol', 'RMKM-2', 'Sehpa', 1],
    ['hepsiburada', 'rmkm-2 ', 'SEHPA, one size', 1],
    // Aynı ad iki koda dağılmış, farklı mağazalarda.
    ['trendyol', 'RMKDEM-1', 'Demir Raf', 2],
    ['n11', 'RMKFSN-9', 'Demir Raf', 1],
    // Farklı mağazada farklı ad.
    ['trendyol', 'RMKM-3', 'Dolap A', 1],
    ['idefix', 'RMKM-3', 'Dolap B', 1],
    // Hatalı kodlar çakışma listelerine girmez.
    ['hepsiburada', 'HB:HBV1', 'Kitaplık Beyaz', 1],
    ['n11', '', 'Masa Ceviz', 2],
  ]);
  const audit = buildSkuAudit(db, NOW);

  assert.deepEqual(
    audit.codeConflicts.map((c) => [c.code, c.sameStore, c.names.map((n) => n.value)]),
    [
      ['RMKM-1', true, ['Kitaplık Beyaz', 'Masa Ceviz']],
      ['RMKM-3', false, ['Dolap A', 'Dolap B']],
    ],
  );
  assert.equal(audit.codeConflicts[0]!.group, 'MODULER');

  assert.equal(audit.nameConflicts.length, 1);
  const raf = audit.nameConflicts[0]!;
  assert.equal(raf.name, 'Demir Raf');
  assert.equal(raf.sameStore, false);
  assert.deepEqual(raf.codes.map((c) => [c.value, c.group, c.marketplaces]), [
    ['RMKDEM-1', 'DEMIRHANE', ['trendyol']],
    ['RMKFSN-9', 'FASON', ['n11']],
  ]);

  assert.deepEqual(
    audit.badCodes.map((b) => [b.marketplace, b.code, b.qty]),
    [
      ['n11', '', 2],
      ['hepsiburada', 'HB:HBV1', 1],
    ],
  );
});
