import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTrendyolAdapter } from './adapters/trendyol.ts';
import { cargoLog, cargoPrecheck, parseCargoOptions, sameCarrier, describeCargoError, logCargoChange, marketplaceErrorText, recentCargoChanges } from './cargo.ts';
import { openDb } from './db.ts';
import { cargoProviderOf, type NormalizedLine } from './domain.ts';
import { PermanentError } from './http-client.ts';
import { saveFetch } from './sync.ts';

const NOW = Date.parse('2026-11-14T10:00:00+03:00');

const line = (packageId: string, rawStatus: string, cargoCompany: string): NormalizedLine => ({
  marketplace: 'trendyol',
  packageId,
  lineId: `${packageId}-1`,
  orderNumber: `S-${packageId}`,
  rawStockCode: 'RMK-1',
  productName: 'Koltuk',
  customerName: 'Örnek',
  cargoCompany,
  cargoCode: '',
  quantity: 1,
  amountKurus: null,
  rawStatus,
  deadlineAt: NOW + 3_600_000,
  extensionDeadlineAt: null,
  orderDate: NOW - 3_600_000,
  sourceModifiedAt: NOW - 3_600_000,
});

function dbWithPackages() {
  const db = openDb(':memory:');
  saveFetch(
    db,
    { marketplace: 'trendyol' },
    [line('P1', 'Picking', 'Aras Kargo Marketplace'), line('P2', 'Delivered', 'Aras Kargo Marketplace'), line('P3', 'Created', 'Trendyol Express Marketplace')],
    false,
    NOW,
  );
  return db;
}

test('Trendyol kargo değişikliği doğru adrese, PUT ve tek denemeyle gider', async () => {
  const calls: Array<{ url: string; body: unknown; method?: string; once?: boolean }> = [];
  const adapter = createTrendyolAdapter({ sellerId: '1234', apiKey: 'k', apiSecret: 's', deadlineShiftMs: 0 }, async (url, _h, post) => {
    calls.push({ url, body: JSON.parse(String(post?.body)), method: post?.method, once: post?.once });
    return null;
  }, 0);
  await adapter.changeCargo!('3345678', 'ARASMP');
  assert.deepEqual(calls, [
    {
      url: 'https://apigw.trendyol.com/integration/order/sellers/1234/shipment-packages/3345678/cargo-providers',
      body: { cargoProvider: 'ARASMP' },
      method: 'PUT',
      once: true,
    },
  ]);
});

test('pazaryerinin kargo adından firma kodu bulunur', () => {
  assert.equal(cargoProviderOf('Trendyol Express Marketplace'), 'TEXMP');
  assert.equal(cargoProviderOf('Aras Kargo Marketplace'), 'ARASMP');
  assert.equal(cargoProviderOf('Yurtiçi Kargo Marketplace'), 'YKMP');
  assert.equal(cargoProviderOf('Kolay Gelsin Marketplace'), 'KOLAYGELSINMP');
  assert.equal(cargoProviderOf('MNG Kargo Marketplace'), 'DHLECOMMP');
  assert.equal(cargoProviderOf('Bilinmeyen Kargo'), null);
});

test('yerel denetim: kapanmış paket, aynı firma ve 5 dakika kuralı Trendyol\'a gönderilmez', () => {
  const db = dbWithPackages();
  assert.equal(cargoPrecheck(db, 'trendyol', 'P1', 'TEXMP', NOW).skip, null);
  assert.match(String(cargoPrecheck(db, 'trendyol', 'P1', 'ARASMP', NOW).skip), /zaten Aras Kargo/);
  assert.match(String(cargoPrecheck(db, 'trendyol', 'P2', 'TEXMP', NOW).skip), /açık değil/);
  assert.match(String(cargoPrecheck(db, 'trendyol', 'YOK', 'TEXMP', NOW).skip), /bulunamadı/);
  assert.match(String(cargoPrecheck(db, 'n11', 'P1', 'TEXMP', NOW).skip), /yalnızca Trendyol ve Hepsiburada/);

  const entry = { marketplace: 'trendyol' as const, packageId: 'P1', orderNumber: 'S-P1', fromCompany: 'Aras Kargo Marketplace', toProvider: 'TEXMP', toName: 'Trendyol Express', actor: 'Emin' };
  // Canlıda görüldü: Trendyol reddettiği denemeden sonra da 5 dakika bekletiyor; panel o süre göndermez.
  logCargoChange(db, { ...entry, at: NOW - 60_000, result: 'hata', error: 'Trendyol kabul etmedi' });
  assert.match(String(cargoPrecheck(db, 'trendyol', 'P1', 'YKMP', NOW).skip), /reddetti.*4 dakika sonra başka firmayla/);
  assert.equal(cargoPrecheck(db, 'trendyol', 'P1', 'YKMP', NOW + 5 * 60_000).skip, null);
  logCargoChange(db, { ...entry, at: NOW - 60_000, result: 'ok', error: null });
  assert.match(String(cargoPrecheck(db, 'trendyol', 'P1', 'YKMP', NOW).skip), /5 dakikada bir.*4 dakika sonra/);
  assert.equal(cargoPrecheck(db, 'trendyol', 'P1', 'YKMP', NOW + 5 * 60_000).skip, null);

  // Ekranda paket başına yalnızca son deneme görünür.
  const recent = recentCargoChanges(db, NOW);
  assert.equal(recent.length, 1);
  assert.equal(recent[0]!.result, 'ok');
  // Son işlemler listesinde iki deneme de, yeniden eskiye görünür.
  assert.deepEqual(cargoLog(db, NOW).map((r) => r.result), ['ok', 'hata']);
});

test('Hepsiburada değiştirilebilir kargo listesi canlı yanıt biçiminden okunur; kapalı firma atlanır', () => {
  const live = [
    { Id: 1, Name: 'Yurtiçi Kargo', ShortName: 'YK', LogoUrl: 'x', IsActive: true, MinDeci: 0, MaxDeci: 100 },
    { Id: 2, Name: 'HepsiJet', ShortName: 'HX', LogoUrl: 'x', IsActive: true, MinDeci: 0, MaxDeci: 30 },
    { Id: 3, Name: 'Eski Kargo', ShortName: 'EK', LogoUrl: 'x', IsActive: false, MinDeci: 0, MaxDeci: 30 },
  ];
  assert.deepEqual(parseCargoOptions(live), [
    { code: 'YK', name: 'Yurtiçi Kargo' },
    { code: 'HX', name: 'HepsiJet' },
  ]);
  assert.deepEqual(parseCargoOptions({ items: ['AR'] }), [{ code: 'AR', name: 'AR' }]);
  assert.deepEqual(parseCargoOptions(null), []);
  // Hepsiburada kısa adı ile pazaryerinin verdiği firma adı aynı firmayı gösterir.
  assert.equal(sameCarrier('Yurtiçi Kargo', 'YK', 'Yurtiçi Kargo'), true);
  assert.equal(sameCarrier('Aras Kargo', 'HX', 'HepsiJet'), false);
  assert.equal(sameCarrier('HepsiJet', 'HX', 'HepsiJet'), true);
});

test('Trendyol hatası okunur mesaja çevrilir; yanıt gelmezse sonuç belirsiz sayılır', () => {
  assert.equal(marketplaceErrorText('{"errors":[{"key":"x","message":"Paket statüsü uygun değil"}]}'), 'Paket statüsü uygun değil');
  assert.equal(marketplaceErrorText('{"message":"CPE001"}'), 'CPE001');
  assert.equal(marketplaceErrorText('{"message":"Değiştirilemez."}'), 'Değiştirilemez');
  assert.equal(marketplaceErrorText('<html>hata</html>'), '');
  assert.equal(marketplaceErrorText(undefined), '');

  const rejected = new PermanentError('apigw.trendyol.com/... isteği reddetti (400)');
  rejected.detail = '{"errors":[{"message":"Paket statüsü uygun değil"}]}';
  assert.deepEqual(describeCargoError(rejected), {
    result: 'hata',
    message: 'Trendyol kabul etmedi (hata 400): Paket statüsü uygun değil. Değiştirilmedi.',
  });
  assert.match(describeCargoError(new PermanentError('Pazaryeri API bilgilerini kabul etmedi. (hata 403)')).message, /yetki vermedi/);
  assert.equal(describeCargoError(new Error('apigw.trendyol.com/x istek sınırı aşıldı (429)')).result, 'hata');
  assert.equal(describeCargoError(new Error('apigw.trendyol.com/x bağlantı hatası: TimeoutError')).result, 'belirsiz');
});
