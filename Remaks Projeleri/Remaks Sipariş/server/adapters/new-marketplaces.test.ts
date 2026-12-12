import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toPanelStatus } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { createIdefixAdapter, parseIdefixShipment } from './idefix.ts';
import { createKoctasAdapter, parseMiraklOrder } from './koctas.ts';
import { createPazaramaAdapter, parsePazaramaOrder } from './pazarama.ts';
import { createPttavmAdapter, parsePttavmOrder, pttavmDeadline } from './pttavm.ts';

const NOW = Date.parse('2026-11-06T12:00:00+03:00');

// --- İdefix: doküman örneğinin ilgili alanları, müşteri verisiyle birlikte
const idefixShipment = {
  shippingAddress: { fullName: 'Derya Kaya', identificationNumber: '52369854125' },
  customerContactName: 'Derya Kaya',
  id: 60000003,
  orderNumber: 'IDE642eabe9bd3b2',
  status: 'shipment_ready',
  orderDate: '2023-04-06T11:24:25+03:00',
  updatedAt: '2023-04-07T17:23:56+03:00',
  estimatedDeliveryDate: '2023-04-07T15:00:59+03:00',
  cargoCompany: 'Yurtiçi Kargo',
  items: [{ productName: 'Ürün', id: 10000043, barcode: '978', merchantSku: 'RMK-9', lastShipmentDate: '2023-07-04T15:00:59+03:00' }],
};

test('İdefix: sevkiyat ayrıştırılır, adet alanı yoksa satır bir adettir, son tarih kargo tarihidir', () => {
  const { lines, skipped } = parseIdefixShipment(idefixShipment);
  assert.equal(skipped, 0);
  assert.equal(lines[0]?.packageId, '60000003');
  assert.equal(lines[0]?.lineId, '10000043');
  assert.equal(lines[0]?.rawStockCode, 'RMK-9');
  assert.equal(lines[0]?.quantity, 1);
  assert.equal(lines[0]?.deadlineAt, Date.parse('2023-07-04T15:00:59+03:00'));
  assert.equal(lines[0]?.customerName, 'Derya Kaya');
  assert.equal(lines[0]?.cargoCompany, 'Yurtiçi Kargo');
  assert.ok(!JSON.stringify(lines).includes('52369854125'));
});

test('İdefix: statüler kullanıcı kararına göre eşlenir', () => {
  assert.equal(toPanelStatus('idefix', 'shipment_ready'), 'ONAY_BEKLIYOR');
  assert.equal(toPanelStatus('idefix', 'shipment_picking'), 'ISLEMDE');
  assert.equal(toPanelStatus('idefix', 'created'), 'ODEME_BEKLIYOR');
  assert.equal(toPanelStatus('idefix', 'shipment_approved'), 'KAPANDI');
  assert.equal(toPanelStatus('idefix', 'shipment_split'), 'PASIF');
});

test('İdefix: X-API-KEY base64 gönderilir, tüm sayfalar okunur, tarih biçimi dokümana uyar', async () => {
  const urls: URL[] = [];
  const keys: string[] = [];
  const http: HttpGet = async (url, headers) => {
    const parsed = new URL(url);
    urls.push(parsed);
    keys.push(headers['X-API-KEY'] ?? '');
    return { pageCount: 2, items: [idefixShipment] };
  };
  const adapter = createIdefixAdapter({ vendorId: '3', apiKey: 'k', apiSecret: 's', baseUrl: 'https://idefix.test' }, http, 0);
  const result = await adapter.fetchLines(NOW);
  assert.equal(urls.length, 2);
  assert.equal(urls[0]?.pathname, '/oms/3/list');
  assert.equal(urls[1]?.searchParams.get('page'), '2');
  assert.equal(urls[0]?.searchParams.get('vendor'), '3');
  assert.match(urls[0]?.searchParams.get('startDate') ?? '', /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal(keys[0], Buffer.from('k:s').toString('base64'));
  assert.equal(result.lines.length, 2);
});

test('İdefix: beklenmeyen yanıt boş sayılmaz', async () => {
  const adapter = createIdefixAdapter({ vendorId: '3', apiKey: 'k', apiSecret: 's', baseUrl: 'https://idefix.test' }, async () => ({ message: 'x' }), 0);
  await assert.rejects(adapter.fetchLines(NOW), PermanentError);
});

// --- Pazarama: doküman örneğinin ilgili alanları
const pazaramaOrder = {
  orderNumber: 283534307,
  orderDate: '2026-02-17 17:23',
  customerName: 'GIZLI AD',
  shipmentAddress: { phoneNumber: '05000000000' },
  items: [
    {
      orderItemId: 'd5f968f9',
      orderItemStatus: 3,
      estimatedShippingDate: '2026-02-18T19:00:00+03:00',
      quantity: 2,
      cargo: { companyId: '6d6e004a', companyName: 'Aras Kargo', trackingNumber: '655675687' },
      product: { name: 'Ürün', stockCode: '212', code: 'testurunu001' },
    },
  ],
};

test('Pazarama: sipariş ayrıştırılır, statü kodu metne çevrilir, müşteriden yalnızca ad alınır', () => {
  const { lines } = parsePazaramaOrder(pazaramaOrder);
  assert.equal(lines[0]?.lineId, 'd5f968f9');
  assert.equal(lines[0]?.rawStatus, '3');
  assert.equal(lines[0]?.rawStockCode, '212');
  assert.equal(lines[0]?.quantity, 2);
  assert.equal(lines[0]?.deadlineAt, Date.parse('2026-02-18T19:00:00+03:00'));
  assert.equal(lines[0]?.orderDate, Date.parse('2026-02-17T17:23+03:00'));
  assert.equal(lines[0]?.customerName, 'GIZLI AD');
  assert.equal(lines[0]?.cargoCompany, 'Aras Kargo');
  assert.ok(!JSON.stringify(lines).includes('05000000000'));
});

test('Pazarama: statüler dokümana göre eşlenir, iptal süreci toplanmaz', () => {
  assert.equal(toPanelStatus('pazarama', '3'), 'ONAY_BEKLIYOR');
  assert.equal(toPanelStatus('pazarama', '12'), 'ISLEMDE');
  assert.equal(toPanelStatus('pazarama', '18'), 'ODEME_BEKLIYOR');
  assert.equal(toPanelStatus('pazarama', '5'), 'KAPANDI');
  assert.equal(toPanelStatus('pazarama', '13'), 'PASIF');
  assert.equal(toPanelStatus('pazarama', '99'), 'BILINMIYOR');
});

test('Pazarama: token bir kez alınır, Bearer ile kullanılır, sayfa dolmayınca durur, bitiş günü yarındır', async () => {
  const calls: Array<{ url: string; headers: Record<string, string>; body?: string }> = [];
  const http: HttpGet = async (url, headers, post) => {
    calls.push({ url, headers, body: post ? String(post.body) : undefined });
    if (url.endsWith('/connect/token')) return { data: { accessToken: 'TOKEN-1', expiresIn: 3600 } };
    return { data: JSON.parse(String(post!.body)).pageNumber === 1 ? Array.from({ length: 100 }, () => pazaramaOrder) : [pazaramaOrder] };
  };
  const adapter = createPazaramaAdapter(
    { clientId: 'id', clientSecret: 'sec', baseUrl: 'https://pz.test', tokenUrl: 'https://giris.test/connect/token' },
    http,
    0,
  );
  const result = await adapter.fetchLines(NOW);
  await adapter.fetchLines(NOW);

  assert.equal(calls.filter((c) => c.url.endsWith('/connect/token')).length, 1, 'token önbellekten kullanılmalı');
  const tokenCall = calls[0]!;
  assert.equal(tokenCall.headers.Authorization, `Basic ${Buffer.from('id:sec').toString('base64')}`);
  assert.match(tokenCall.body ?? '', /grant_type=client_credentials/);
  assert.match(tokenCall.body ?? '', /scope=merchantgatewayapi\.fullaccess/);

  const list = calls[1]!;
  assert.equal(list.headers.Authorization, 'Bearer TOKEN-1');
  const body = JSON.parse(list.body!);
  assert.equal(body.endDate, '2026-11-07');
  assert.equal(body.startDate, '2026-10-09');
  assert.equal(result.lines.length, 101);
});

test('Pazarama: reddedilen token anlaşılır hata verir, başka biçimdeki token de okunur', async () => {
  const reject = createPazaramaAdapter(
    { clientId: 'id', clientSecret: 'yanlis', baseUrl: 'https://pz.test', tokenUrl: 'https://giris.test/t' },
    async () => {
      throw new PermanentError('reddetti');
    },
    0,
  );
  await assert.rejects(reject.testConnection(NOW), /Pazarama API bilgilerini kabul etmedi/);

  let bearer = '';
  const other = createPazaramaAdapter(
    { clientId: 'id', clientSecret: 's', baseUrl: 'https://pz.test', tokenUrl: 'https://giris.test/t' },
    async (url, headers) => {
      if (url.endsWith('/t')) return { access_token: 'TOKEN-2' };
      bearer = headers.Authorization ?? '';
      return { data: [] };
    },
    0,
  );
  await other.testConnection(NOW);
  assert.equal(bearer, 'Bearer TOKEN-2');
});

// --- Koçtaş (Mirakl)
const miraklOrder = {
  order_id: 'KT-100',
  order_state: 'SHIPPING',
  created_date: '2026-11-01T10:00:00Z',
  last_updated_date: '2026-11-05T10:00:00Z',
  shipping_deadline: '2026-11-07T15:00:00Z',
  customer: { firstname: 'Ali', lastname: 'Veli', shipping_address: { street_1: 'GIZLI ADRES' } },
  shipping_company: 'Sürat Kargo',
  order_lines: [
    { order_line_id: 'KT-100-1', order_line_state: 'WAITING_ACCEPTANCE', quantity: 2, offer_sku: 'RMK-3', product_shop_sku: 'X', product_sku: 'Y', product_title: 'Masa' },
  ],
};

test('Koçtaş: satır statüsü ve satıcı kodu kullanılır, son tarih sipariş düzeyinden gelir', () => {
  const { lines } = parseMiraklOrder(miraklOrder);
  assert.equal(lines[0]?.rawStatus, 'WAITING_ACCEPTANCE');
  assert.equal(lines[0]?.rawStockCode, 'RMK-3');
  assert.equal(lines[0]?.deadlineAt, Date.parse('2026-11-07T15:00:00Z'));
  assert.equal(toPanelStatus('koctas', 'WAITING_ACCEPTANCE'), 'ONAY_BEKLIYOR');
  assert.equal(toPanelStatus('koctas', 'SHIPPING'), 'ISLEMDE');
  assert.equal(toPanelStatus('koctas', 'WAITING_DEBIT'), 'ODEME_BEKLIYOR');
  assert.equal(toPanelStatus('koctas', 'CANCELED'), 'PASIF');
  assert.equal(toPanelStatus('koctas', 'INCIDENT_OPEN'), 'BILINMIYOR');
  assert.equal(lines[0]?.customerName, 'Ali Veli');
  assert.equal(lines[0]?.cargoCompany, 'Sürat Kargo');
  assert.ok(!JSON.stringify(lines).includes('GIZLI'));
});

test('Koçtaş: anahtar önek olmadan gider, en fazla 100 kayıt istenir, eski açık siparişler de sorgulanır', async () => {
  const urls: URL[] = [];
  const auth: string[] = [];
  const http: HttpGet = async (url, headers) => {
    const parsed = new URL(url);
    urls.push(parsed);
    auth.push(headers.Authorization ?? '');
    const isUpdates = parsed.searchParams.has('start_update_date');
    if (!isUpdates) return { orders: [miraklOrder], total_count: 1 };
    const offset = Number(parsed.searchParams.get('offset'));
    return { orders: offset === 0 ? Array.from({ length: 100 }, () => miraklOrder) : [miraklOrder], total_count: 101 };
  };
  const adapter = createKoctasAdapter({ apiKey: 'ANAHTAR', baseUrl: 'https://kt.test' }, http, 0);
  const result = await adapter.fetchLines(NOW);
  assert.equal(auth[0], 'ANAHTAR');
  assert.equal(urls[0]?.pathname, '/api/orders');
  assert.equal(urls[0]?.searchParams.get('max'), '100');
  assert.equal(urls[1]?.searchParams.get('offset'), '100');
  assert.equal(urls[2]?.searchParams.get('order_state_codes'), 'WAITING_ACCEPTANCE,SHIPPING');
  assert.equal(urls.length, 3);
  assert.equal(result.lines.length, 102);
  assert.equal(result.isSnapshot, false);
});

// --- PttAVM
const pttOrder = {
  siparisNo: 'PTT-55',
  islemTarihi: '2026-01-23T10:40:02.399Z',
  urunAdi: 'Koltuk',
  urunKodu: 'RMK-KLT',
  musteriAdi: 'Ayşe',
  musteriSoyadi: 'Demir',
  tckn: '11111111111',
  siparisUrunler: [{ lineItemId: 7, toplamIslemAdedi: 3, siparisDurumu: 'kargo_yapilmasi_bekleniyor', urunBarkod: '869000', urun: null }],
};

test('PttAVM: tek ürünlü siparişte stok kodu ve ad sipariş düzeyinden gelir', () => {
  const { lines } = parsePttavmOrder(pttOrder);
  assert.equal(lines[0]?.lineId, '7');
  assert.equal(lines[0]?.rawStockCode, 'RMK-KLT');
  assert.equal(lines[0]?.productName, 'Koltuk');
  assert.equal(lines[0]?.quantity, 3);
  // 23 Ocak 2026 cuma: pazartesi, salı, çarşamba → 28 Ocak 23:59 İstanbul
  assert.equal(lines[0]?.deadlineAt, Date.parse('2026-01-28T23:59:59.999+03:00'));
  assert.equal(lines[0]?.customerName, 'Ayşe Demir');
  assert.equal(lines[0]?.cargoCompany, '');
  assert.ok(!JSON.stringify(lines).includes('11111111111'));
});

test('PttAVM: çok ürünlü siparişte sipariş düzeyindeki kod her satıra yazılmaz, barkod kullanılır', () => {
  const order = {
    ...pttOrder,
    siparisUrunler: [
      { lineItemId: 1, toplamIslemAdedi: 1, siparisDurumu: 'iptal', urunBarkod: 'B1', urun: 'A' },
      { lineItemId: 2, toplamIslemAdedi: 1, siparisDurumu: null, urunBarkod: 'B2', urun: 'C' },
    ],
  };
  const { lines } = parsePttavmOrder(order);
  assert.deepEqual(lines.map((l) => l.rawStockCode), ['B1', 'B2']);
  assert.equal(lines[1]?.rawStatus, 'belirsiz');
  assert.equal(toPanelStatus('pttavm', 'belirsiz'), 'BILINMIYOR');
});

test('PttAVM: statüler eşlenir, dokümandaki Türkçe karakterli yazım da tanınır', () => {
  assert.equal(toPanelStatus('pttavm', 'kargo_yapilmasi_bekleniyor'), 'ONAY_BEKLIYOR');
  assert.equal(toPanelStatus('pttavm', 'onay_surecinde'), 'ONAY_BEKLIYOR');
  assert.equal(toPanelStatus('pttavm', 'havale_onayi_bekleniyor'), 'ODEME_BEKLIYOR');
  // Gönderime hazır ve kargodaki siparişler aynı "gönderilmiş" geliyor; kullanıcı kararıyla kapanmış sayılır.
  assert.equal(toPanelStatus('pttavm', 'gonderilmiş'), 'KAPANDI');
  assert.equal(toPanelStatus('pttavm', 'gonderilmis'), 'KAPANDI');
  assert.equal(toPanelStatus('pttavm', 'gondericisine_teslim_edildi'), 'KAPANDI');
  assert.equal(toPanelStatus('pttavm', 'tamamlandi'), 'KAPANDI');
  assert.equal(toPanelStatus('pttavm', 'iptal'), 'PASIF');
});

test('PttAVM son tarihi: 3 iş günü, hafta sonu atlanır, gün sonu İstanbul saati', () => {
  const at = (iso: string) => pttavmDeadline(Date.parse(iso));
  // Pazartesi gece yarısından hemen önce → perşembe
  assert.equal(at('2026-11-16T23:30:00+03:00'), Date.parse('2026-11-19T23:59:59.999+03:00'));
  // Salı gece 00:40 (UTC'de hâlâ pazartesi) → cuma
  assert.equal(at('2026-11-17T00:40:00+03:00'), Date.parse('2026-11-20T23:59:59.999+03:00'));
  // Cumartesi → çarşamba
  assert.equal(at('2026-11-21T10:00:00+03:00'), Date.parse('2026-11-25T23:59:59.999+03:00'));
  assert.equal(pttavmDeadline(null), null);
});

test('PttAVM: başlıklar ve tarih aralığı dokümana uyar, her istekte yeni kimlik gider', async () => {
  const urls: URL[] = [];
  const heads: Array<Record<string, string>> = [];
  const http: HttpGet = async (url, headers) => {
    urls.push(new URL(url));
    heads.push(headers);
    return [pttOrder];
  };
  const adapter = createPttavmAdapter({ apiKey: 'K', accessToken: 'T', baseUrl: 'https://ptt.test' }, http);
  const result = await adapter.fetchLines(NOW);
  await adapter.testConnection(NOW);

  assert.equal(urls[0]?.pathname, '/api/v1/orders/search');
  assert.equal(urls[0]?.searchParams.get('isActiveOrders'), 'false');
  assert.match(urls[0]?.searchParams.get('startDate') ?? '', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  const span = Date.parse(urls[0]!.searchParams.get('endDate')!) - Date.parse(urls[0]!.searchParams.get('startDate')!);
  assert.ok(span <= 40 * 86_400_000, 'PttAVM 40 günden uzun aralık kabul etmez');
  assert.equal(heads[0]?.['Api-Key'], 'K');
  assert.equal(heads[0]?.['access-token'], 'T');
  assert.ok(heads[0]?.['X-Correlation-Id']);
  assert.notEqual(heads[0]?.['X-Correlation-Id'], heads[1]?.['X-Correlation-Id']);
  assert.equal(result.lines.length, 1);
});

test('PttAVM: dizi olmayan yanıt boş sayılmaz', async () => {
  const adapter = createPttavmAdapter({ apiKey: 'K', accessToken: 'T', baseUrl: 'https://ptt.test' }, async () => ({ hata: 'x' }));
  await assert.rejects(adapter.fetchLines(NOW), PermanentError);
});

test('eksik bilgiyle bağlı sayılmazlar', () => {
  const http: HttpGet = async () => ({});
  assert.equal(createIdefixAdapter({ vendorId: '', apiKey: 'k', apiSecret: 's', baseUrl: 'x' }, http).isConfigured(), false);
  assert.equal(createPazaramaAdapter({ clientId: 'a', clientSecret: '', baseUrl: 'x', tokenUrl: 'y' }, http).isConfigured(), false);
  assert.equal(createKoctasAdapter({ apiKey: '', baseUrl: 'x' }, http).isConfigured(), false);
  assert.equal(createPttavmAdapter({ apiKey: 'a', accessToken: '', baseUrl: 'x' }, http).isConfigured(), false);
});
