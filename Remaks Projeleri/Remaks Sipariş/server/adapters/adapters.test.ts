import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { parseDate } from './common.ts';
import { createHepsiburadaAdapter, parseAwaitingItem, parseOpenItem, parsePackage } from './hepsiburada.ts';
import { createN11Adapter, parseN11Package } from './n11.ts';
import { createTrendyolAdapter, parseTrendyolPackage } from './trendyol.ts';

const NOW = Date.parse('2026-11-06T12:00:00+03:00');

// Trendyol dokümanındaki örnek yanıtın ilgili alanları, müşteri verisiyle birlikte.
const trendyolPackage = {
  shipmentAddress: { fullName: 'John Doe', phone: '333333333', fullAddress: 'GIZLI ADRES' },
  identityNumber: '11111111111',
  customerFirstName: 'John',
  customerLastName: 'Doe',
  cargoProviderName: 'Trendyol Express',
  orderNumber: '10654411111',
  shipmentPackageId: 3330111111,
  shipmentPackageStatus: 'Created',
  agreedDeliveryDate: 1762376340000,
  orderDate: 1762253333685,
  lastModifiedDate: 1762865408581,
  lines: [{ quantity: 2, stockCode: '111111', productName: 'Tepsi', lineId: 4765111111, orderLineItemStatusName: 'Picking', lineUnitPrice: 1156.77 }],
};

test('Trendyol: satır statüsü farklı olsa da paket statüsü kullanılır, paket statüsü yoksa satırınki', () => {
  const pkg = { ...trendyolPackage, lines: [{ ...trendyolPackage.lines[0], orderLineItemStatusName: 'ReadyToShip' }] };
  assert.equal(parseTrendyolPackage(pkg, 0).lines[0]?.rawStatus, 'Created');
  const noStatus = { ...pkg, shipmentPackageStatus: undefined };
  assert.equal(parseTrendyolPackage(noStatus, 0).lines[0]?.rawStatus, 'ReadyToShip');
});

test('Trendyol: kalem ayrıştırılır', () => {
  const { lines, skipped } = parseTrendyolPackage(trendyolPackage, 0);
  assert.equal(skipped, 0);
  assert.deepEqual(lines[0], {
    marketplace: 'trendyol',
    packageId: '3330111111',
    lineId: '4765111111',
    orderNumber: '10654411111',
    rawStockCode: '111111',
    productName: 'Tepsi',
    customerName: 'John Doe',
    cargoCompany: 'Trendyol Express',
    cargoCode: '',
    quantity: 2,
    amountKurus: 231354,
    rawStatus: 'Created',
    deadlineAt: 1762376340000,
    extensionDeadlineAt: null,
    // Trendyol orderDate'i 3 saat ileride veriyor; gerçek sipariş anına çekilir.
    orderDate: 1762253333685 - 3 * 3_600_000,
    sourceModifiedAt: 1762865408581,
    shippedAt: null,
    deliveredAt: null,
  });
});

test('Trendyol: müşteriden yalnızca ad alınır; adres, telefon ve T.C. numarası kayda geçmez', () => {
  const { lines } = parseTrendyolPackage(trendyolPackage, 0);
  const serialized = JSON.stringify(lines);
  assert.equal(lines[0]?.customerName, 'John Doe');
  assert.ok(!serialized.includes('GIZLI ADRES'));
  assert.ok(!serialized.includes('333333333'));
  assert.ok(!serialized.includes('11111111111'));
});

test('Trendyol: süre uzatma tarihi yalnızca uzatılabilir pakette alınır, kaydırma uygulanır', () => {
  const pkg = { ...trendyolPackage, agreedDeliveryDateExtendible: true, agreedDeliveryExtensionEndDate: 1762376340000 };
  assert.equal(parseTrendyolPackage(pkg, 0).lines[0]?.extensionDeadlineAt, 1762376340000);
  const closed = { ...pkg, agreedDeliveryDateExtendible: false };
  assert.equal(parseTrendyolPackage(closed, 0).lines[0]?.extensionDeadlineAt, null);
  assert.equal(parseTrendyolPackage(trendyolPackage, -3_600_000).lines[0]?.deadlineAt, 1762376340000 - 3_600_000);
});

test('Trendyol: paket numarası 0 olan geçici kayıt alınmaz, uyarı olarak da sayılmaz', () => {
  const placeholder = { ...trendyolPackage, shipmentPackageId: 0, shipmentPackageStatus: 'Approved' };
  assert.deepEqual(parseTrendyolPackage(placeholder, 0), { lines: [], skipped: 0 });
});

test('Trendyol: eksik alanlı kalem atlanır ve sayılır', () => {
  const pkg = { ...trendyolPackage, lines: [{ quantity: 0, lineId: 1 }, { quantity: 1 }, trendyolPackage.lines[0]] };
  const { lines, skipped } = parseTrendyolPackage(pkg, 0);
  assert.equal(lines.length, 1);
  assert.equal(skipped, 2);
});

test('Trendyol: v2 adresi, kimlik ve User-Agent doğru gönderilir, tüm sayfalar okunur', async () => {
  const calls: Array<{ url: URL; headers: Record<string, string> }> = [];
  const http: HttpGet = async (url, headers) => {
    const parsed = new URL(url);
    calls.push({ url: parsed, headers });
    const isTarget = parsed.searchParams.get('status') === 'Created' && parsed.searchParams.get('page') !== null;
    return { content: isTarget ? [trendyolPackage] : [], totalPages: isTarget ? 2 : 0, totalElements: isTarget ? 2 : 0 };
  };
  const adapter = createTrendyolAdapter({ sellerId: '1234', apiKey: 'k', apiSecret: 's', deadlineShiftMs: 0 }, http, 0);
  const result = await adapter.fetchLines(NOW);

  const first = calls[0]!;
  assert.equal(first.url.pathname, '/integration/order/sellers/1234/v2/orders');
  assert.equal(first.headers['User-Agent'], '1234 - SelfIntegration');
  assert.equal(first.headers.Authorization, `Basic ${Buffer.from('k:s').toString('base64')}`);
  // Created iki pencere ve iki sayfa: dört paket
  assert.equal(result.lines.length, 4);
  assert.equal(result.isSnapshot, false);
  const span = Number(first.url.searchParams.get('endDate')) - Number(first.url.searchParams.get('startDate'));
  assert.ok(span <= 14 * 86_400_000, 'Trendyol iki haftadan uzun aralık kabul etmez');
});

test('Trendyol: beklenmeyen yanıt biçimi sessizce boş sayılmaz', async () => {
  const adapter = createTrendyolAdapter({ sellerId: '1', apiKey: 'k', apiSecret: 's', deadlineShiftMs: 0 }, async () => ({ data: [] }), 0);
  await assert.rejects(adapter.fetchLines(NOW), PermanentError);
});

test('Trendyol: 10 bin kayıt sınırı aşılırsa hata verir', async () => {
  const adapter = createTrendyolAdapter(
    { sellerId: '1', apiKey: 'k', apiSecret: 's', deadlineShiftMs: 0 },
    async () => ({ content: [], totalElements: 10_001, totalPages: 51 }),
    0,
  );
  await assert.rejects(adapter.fetchLines(NOW), /sınır/);
});

test('n11: doküman örneği ayrıştırılır, kalem kimliği orderLineId olur', () => {
  const pkg = {
    orderNumber: '203872347637',
    id: '112999455244259',
    tcIdentityNumber: '11111111111',
    customerfullName: 'N11 Müşteri',
    cargoProviderName: 'MNG Kargo',
    shipmentPackageStatus: 'Delivered',
    agreedDeliveryDate: 1725310828346,
    lastModifiedDate: 1724323386203,
    packageHistories: [{ createdDate: 1724274054460, status: 'Created' }],
    lines: [{ quantity: 2, productName: 'Ayakkabı', stockCode: '20242024', orderLineId: 415490391, orderItemLineItemStatusName: 'Picking' }],
  };
  const { lines } = parseN11Package(pkg, 0);
  assert.equal(lines[0]?.lineId, '415490391');
  assert.equal(lines[0]?.rawStatus, 'Picking');
  assert.equal(lines[0]?.rawStockCode, '20242024');
  assert.equal(lines[0]?.orderDate, 1724274054460);
  assert.equal(lines[0]?.customerName, 'N11 Müşteri');
  assert.equal(lines[0]?.cargoCompany, 'MNG Kargo');
  assert.ok(!JSON.stringify(lines).includes('11111111111'));
});

test('n11: statü başına tek değer ve en fazla 100 kayıt istenir', async () => {
  const urls: URL[] = [];
  const adapter = createN11Adapter({ appKey: 'a', appSecret: 'b', deadlineShiftMs: 0 }, async (url) => {
    urls.push(new URL(url));
    return { content: [], totalPages: 0 };
  }, 0);
  await adapter.fetchLines(NOW);
  for (const url of urls) {
    assert.ok(!url.searchParams.get('status')?.includes(','));
    assert.equal(url.searchParams.get('size'), '100');
  }
  assert.equal(urls.length, 14); // 7 statü, 2 pencere
});

test('Hepsiburada: satıcı stok kodu varsa o kullanılır, yoksa HB: önekiyle ayrılır', () => {
  const base = { id: 'l1', orderNumber: 'o1', quantity: 1, dueDate: '2026-11-07T10:00:00', status: 'Open' };
  assert.equal(parseOpenItem({ ...base, merchantSku: 'RMK-1', sku: 'HBV1' })?.rawStockCode, 'RMK-1');
  assert.equal(parseOpenItem({ ...base, merchantSKU: 'RMK-2', sku: 'HBV1' })?.rawStockCode, 'RMK-2');
  assert.equal(parseOpenItem({ ...base, sku: 'HBV1' })?.rawStockCode, 'HB:HBV1');
  assert.equal(parseOpenItem({ ...base })?.rawStockCode, '');
});

test('Hepsiburada: ödeme bekleyenlerin büyük harfli alan adları okunur', () => {
  const line = parseAwaitingItem({
    Id: 'a1', OrderNumber: 'o9', Quantity: 2, Name: 'Sehpa', MerchantSku: 'RMK-9', Sku: 'HBV9', OrderDate: '2026-11-24T21:00:00', MerchantId: 'm', Properties: [],
  });
  assert.equal(line?.lineId, 'a1');
  assert.equal(line?.orderNumber, 'o9');
  assert.equal(line?.quantity, 2);
  assert.equal(line?.productName, 'Sehpa');
  assert.equal(line?.rawStockCode, 'RMK-9');
  assert.equal(line?.rawStatus, 'PaymentAwaiting');
  assert.equal(line?.orderDate, Date.parse('2026-11-24T21:00:00+03:00'));
});

test('Hepsiburada: saat dilimsiz dueDate İstanbul saati kabul edilir', () => {
  const line = parseOpenItem({ id: 'l1', orderNumber: 'o1', quantity: 1, dueDate: '2026-11-07T10:00:00' });
  assert.equal(line?.deadlineAt, Date.parse('2026-11-07T10:00:00+03:00'));
  assert.equal(parseDate('2026-11-07T10:00:00Z'), Date.parse('2026-11-07T10:00:00Z'));
  assert.equal(parseDate('gecersiz'), null);
});

test('Hepsiburada: açık paket işlemde, tanınmayan paket statüsü görünür kalır', () => {
  const pkg = { packageNumber: 'P1', status: 'Open', dueDate: '2026-11-07T10:00:00', items: [{ merchantSku: 'RMK', quantity: 1, orderNumber: 'o1', lineItemId: 'li1' }] };
  assert.equal(parsePackage(pkg).lines[0]?.rawStatus, 'Packaged');
  assert.equal(parsePackage({ ...pkg, status: 'Yeni' }).lines[0]?.rawStatus, 'Yeni');
});

test('Hepsiburada: üç liste okunur, sonuç anlık görüntüdür, sayfalama limitle durur', async () => {
  const paths: string[] = [];
  const http: HttpGet = async (url) => {
    const parsed = new URL(url);
    paths.push(`${parsed.pathname}?offset=${parsed.searchParams.get('offset')}`);
    if (parsed.pathname.endsWith('/paymentawaiting')) return { items: [] };
    if (parsed.pathname.startsWith('/orders')) return { items: [{ id: 'l1', orderNumber: 'o1', quantity: 1, status: 'Open' }] };
    const offset = Number(parsed.searchParams.get('offset'));
    return offset === 0
      ? Array.from({ length: 10 }, (_, i) => ({ packageNumber: `P${i}`, status: 'Open', items: [{ orderNumber: 'o', quantity: 1, id: 'x' }] }))
      : [];
  };
  const adapter = createHepsiburadaAdapter(
    { merchantId: 'm', username: 'u', password: 'p', userAgent: 'ua', baseUrl: 'https://oms.test' },
    http,
  );
  const result = await adapter.fetchLines(NOW);
  assert.equal(result.isSnapshot, true);
  assert.equal(result.lines.length, 11);
  assert.deepEqual(paths, [
    '/orders/merchantid/m/paymentawaiting?offset=0',
    '/orders/merchantid/m?offset=0',
    '/packages/merchantid/m?offset=0',
    '/packages/merchantid/m?offset=10',
  ]);
});

test('Hepsiburada: sipariş yokken null gelen liste boş sayılır, toplam varken hata verir ve yalnızca alan adlarını gösterir', async () => {
  const run = (paymentAwaiting: unknown) =>
    createHepsiburadaAdapter(
      { merchantId: 'gizli-kimlik', username: 'u', password: 'p', userAgent: 'ua', baseUrl: 'https://oms.test' },
      async (url) => (url.includes('/paymentawaiting') ? paymentAwaiting : []),
    ).fetchLines(NOW);

  const empty = await run({ totalCount: 0, limit: 50, offset: 0, pageCount: 0, items: null });
  assert.equal(empty.lines.length, 0);
  await assert.rejects(run({ totalCount: 3, secret: 'DEGER', items: null }), (error: Error) => {
    assert.match(error.message, /paymentawaiting/);
    assert.match(error.message, /totalCount, secret, items/);
    assert.ok(!error.message.includes('DEGER'));
    assert.ok(!error.message.includes('gizli-kimlik'));
    return true;
  });
});

test('Hepsiburada: liste içermeyen yanıt boş sayılmaz', async () => {
  const adapter = createHepsiburadaAdapter(
    { merchantId: 'm', username: 'u', password: 'p', userAgent: 'ua', baseUrl: 'https://oms.test' },
    async () => ({ message: 'degisti' }),
  );
  await assert.rejects(adapter.fetchLines(NOW), PermanentError);
});

test('bilgisi eksik pazaryeri yapılandırılmamış sayılır', () => {
  const http: HttpGet = async () => ({});
  assert.equal(createTrendyolAdapter({ sellerId: '', apiKey: 'k', apiSecret: 's', deadlineShiftMs: 0 }, http).isConfigured(), false);
  assert.equal(createN11Adapter({ appKey: 'a', appSecret: '', deadlineShiftMs: 0 }, http).isConfigured(), false);
  assert.equal(
    createHepsiburadaAdapter({ merchantId: 'm', username: 'u', password: 'p', userAgent: '', baseUrl: 'x' }, http).isConfigured(),
    false,
  );
});
