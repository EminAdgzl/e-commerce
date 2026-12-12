import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHepsiburadaAdapter } from './adapters/hepsiburada.ts';
import { createTrendyolAdapter } from './adapters/trendyol.ts';
import { openDb } from './db.ts';
import type { NormalizedLine } from './domain.ts';
import { PermanentError, type HttpGet } from './http-client.ts';
import { describeLabelError, downloadLabel, mutualBarcodeNote, labelPrecheck, logLabelFetch, parseLabelPayload, recentLabelFetches } from './labels.ts';
import { saveFetch } from './sync.ts';

const NOW = Date.parse('2026-11-17T10:00:00+03:00');
const ZPL = '^XA^PW800^LL800^FO40,40^A0N,40,40^FDDENEME^FS^XZ';
const b64 = (s: string | Uint8Array) => Buffer.from(s).toString('base64');

const line = (marketplace: NormalizedLine['marketplace'], packageId: string, rawStatus: string, cargoCode: string): NormalizedLine => ({
  marketplace,
  packageId,
  lineId: `${packageId}-1`,
  orderNumber: `S-${packageId}`,
  rawStockCode: 'RMK-1',
  productName: 'Koltuk',
  customerName: 'Örnek',
  cargoCompany: 'Aras Kargo Marketplace',
  cargoCode,
  quantity: 1,
  amountKurus: null,
  rawStatus,
  deadlineAt: NOW + 3_600_000,
  extensionDeadlineAt: null,
  orderDate: NOW - 3_600_000,
  sourceModifiedAt: NOW - 3_600_000,
});

test('etiket yanıtı: Trendyol ZPL, Hepsiburada base64 ZPL, PDF, PNG ve adres ayrılır', () => {
  assert.deepEqual(parseLabelPayload({ data: [{ label: ZPL, format: 'ZPL' }] }), { files: [{ kind: 'zpl', data: ZPL }], urls: [] });
  assert.deepEqual(parseLabelPayload({ data: [b64(ZPL)], format: 'BASE64ZPL', hasMerchantMutualBarcode: true }).files, [{ kind: 'zpl', data: ZPL }]);
  const pdf = b64('%PDF-1.7 deneme dosyasi');
  assert.deepEqual(parseLabelPayload({ data: [pdf] }).files, [{ kind: 'pdf', base64: pdf }]);
  const png = b64(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]));
  assert.deepEqual(parseLabelPayload({ data: [png] }).files, [{ kind: 'png', base64: png }]);
  assert.deepEqual(parseLabelPayload({ data: [{ format: 'PDF', label: 'https://cdn.dsmcdn.com/x/etiket.pdf' }] }), {
    files: [],
    urls: ['https://cdn.dsmcdn.com/x/etiket.pdf'],
  });
  // Tanınmayan içerik ve boş yanıt etiket sayılmaz.
  assert.deepEqual(parseLabelPayload({ data: ['merhaba'] }).files, []);
  assert.deepEqual(parseLabelPayload(null), { files: [], urls: [] });
});

test('etiket adresi yalnızca pazaryerinin https alan adından indirilir', async () => {
  let called = 0;
  const fake = (async () => {
    called++;
    return new Response(new TextEncoder().encode('%PDF-1.4 etiket'), { status: 200 });
  }) as typeof fetch;
  await assert.rejects(downloadLabel('https://kotu.example.com/etiket.pdf', fake), /beklenmeyen bir adresten/);
  await assert.rejects(downloadLabel('http://cdn.dsmcdn.com/etiket.pdf', fake), /beklenmeyen bir adresten/);
  assert.equal(called, 0);
  assert.deepEqual(await downloadLabel('https://cdn.dsmcdn.com/etiket.pdf', fake), { kind: 'pdf', base64: b64('%PDF-1.4 etiket') });
});

test('Trendyol etiketi: yoksa önce oluşturulur (ZPL, koli sayısıyla), sonra okunur', async () => {
  const calls: Array<{ url: string; method: string; body?: unknown }> = [];
  let created = false;
  const http: HttpGet = async (url, _h, post) => {
    const method = post?.method ?? (post ? 'POST' : 'GET');
    calls.push({ url, method, ...(method === 'POST' && { body: JSON.parse(String(post!.body)) }) });
    if (method === 'POST') {
      created = true;
      return null;
    }
    if (!created) throw new PermanentError('apigw.trendyol.com/... isteği reddetti (400)');
    return { data: [{ label: ZPL, format: 'ZPL' }, { label: ZPL, format: 'ZPL' }] };
  };
  const adapter = createTrendyolAdapter({ sellerId: '1234', apiKey: 'k', apiSecret: 's', deadlineShiftMs: 0 }, http, 0);
  const { files, note } = await adapter.fetchLabel!({ packageId: '99', cargoCode: '7330001', boxes: 2 });
  assert.equal(files.length, 2);
  assert.equal(note, null);
  const url = 'https://apigw.trendyol.com/integration/sellers/1234/common-label/7330001';
  assert.deepEqual(calls, [
    { url, method: 'GET' },
    { url, method: 'POST', body: { format: 'ZPL', boxQuantity: 2 } },
    { url, method: 'GET' },
  ]);

  // Daha önce oluşturulmuşsa tekrar oluşturma istenmez.
  calls.length = 0;
  await adapter.fetchLabel!({ packageId: '99', cargoCode: '7330001', boxes: 1 });
  assert.deepEqual(calls, [{ url, method: 'GET' }]);
});

test('Trendyol etiketi: oluşturma reddedilirse sebebiyle hata döner, yetki hatası oluşturmaya geçmez', async () => {
  const rejected: HttpGet = async (_url, _h, post) => {
    if (post?.method === 'GET') throw new PermanentError('isteği reddetti (400)');
    const error = new PermanentError('isteği reddetti (400)');
    error.detail = JSON.stringify({ errors: [{ message: 'Bu kargo firması ortak etiket sürecinde değil' }] });
    throw error;
  };
  const adapter = createTrendyolAdapter({ sellerId: '1', apiKey: 'k', apiSecret: 's', deadlineShiftMs: 0 }, rejected, 0);
  const error = await adapter.fetchLabel!({ packageId: '1', cargoCode: 'K1', boxes: 1 }).catch((e: unknown) => e);
  const { result, message } = describeLabelError(error, 'trendyol');
  assert.equal(result, 'hata');
  assert.match(message, /Trendyol etiketi vermedi \(hata 400\): Bu kargo firması ortak etiket sürecinde değil/);

  let posts = 0;
  const unauthorized: HttpGet = async (_url, _h, post) => {
    if (post?.method !== 'GET') posts++;
    throw new PermanentError('Pazaryeri API bilgilerini kabul etmedi. (hata 401).');
  };
  const denied = createTrendyolAdapter({ sellerId: '1', apiKey: 'k', apiSecret: 's', deadlineShiftMs: 0 }, unauthorized, 0);
  const authError = await denied.fetchLabel!({ packageId: '1', cargoCode: 'K1', boxes: 1 }).catch((e: unknown) => e);
  assert.equal(posts, 0);
  assert.match(describeLabelError(authError, 'trendyol_modaks').message, /Trendyol etiket için yetki vermedi/);
});

test('Hepsiburada etiketi paket numarasıyla, Png olarak tek GET ile istenir', async () => {
  const calls: Array<{ url: string; method?: string; detail?: boolean }> = [];
  const adapter = createHepsiburadaAdapter(
    { merchantId: 'm-1', username: 'u', password: 'p', userAgent: 'remaks', baseUrl: 'https://oms-external.hepsiburada.com' },
    async (url, _h, post) => {
      calls.push({ url, method: post?.method, detail: post?.detail });
      return { data: [b64(ZPL)], format: 'zpl', description: 'Merchant kargo barkod aktif değil.', code: '102', hasMerchantMutualBarcode: false };
    },
  );
  const result = await adapter.fetchLabel!({ packageId: 'PK 1', cargoCode: '', boxes: 1 });
  assert.deepEqual(result.files, [{ kind: 'zpl', data: ZPL }]);
  // Canlıdaki yanıt: ortak kargo barkodu kapalıysa yalnızca irsaliye kısmı gelir, kullanıcı uyarılır.
  assert.match(result.note!, /Merchant kargo barkod aktif değil.*yalnızca irsaliye kısmı/);
  assert.equal(mutualBarcodeNote({ data: [], hasMerchantMutualBarcode: true }), null);
  assert.deepEqual(calls, [
    { url: 'https://oms-external.hepsiburada.com/packages/merchantid/m-1/packagenumber/PK%201/labels?format=Png', method: 'GET', detail: true },
  ]);
});

test('etiket öncesi denetim: paketlenmemiş, kapanmış ve kargo kodu olmayan paket istenmez; kayıt son denemeyi verir', () => {
  const db = openDb(':memory:');
  saveFetch(db, { marketplace: 'trendyol' }, [line('trendyol', 'P1', 'Picking', '7330001'), line('trendyol', 'P2', 'Delivered', '7330002'), line('trendyol', 'P3', 'Created', '')], false, NOW);
  assert.equal(labelPrecheck(db, 'trendyol', 'P1').skip, null);
  assert.equal(labelPrecheck(db, 'trendyol', 'P1').pkg?.cargoCode, '7330001');
  assert.match(labelPrecheck(db, 'trendyol', 'P2').skip!, /açık değil/);
  assert.match(labelPrecheck(db, 'trendyol', 'P3').skip!, /kargo kodu vermemiş/);
  assert.match(labelPrecheck(db, 'trendyol', 'YOK').skip!, /bulunamadı/);
  assert.match(labelPrecheck(db, 'hepsiburada', 'kalem:55').skip!, /paketlenmemiş/);
  assert.match(labelPrecheck(db, 'n11', 'P1').skip!, /yalnızca Trendyol, Hepsiburada ve PttAVM/);

  logLabelFetch(db, { marketplace: 'trendyol', packageId: 'P1', orderNumber: 'S-P1', at: NOW - 60_000, actor: 'Ayşe', result: 'hata', error: 'x', count: 0 });
  logLabelFetch(db, { marketplace: 'trendyol', packageId: 'P1', orderNumber: 'S-P1', at: NOW, actor: 'Ayşe', result: 'ok', error: null, count: 2 });
  logLabelFetch(db, { marketplace: 'trendyol', packageId: 'ESKI', orderNumber: 'S-E', at: NOW - 4 * 86_400_000, actor: 'Ali', result: 'ok', error: null, count: 1 });
  const recent = recentLabelFetches(db, NOW);
  assert.equal(recent.length, 1);
  assert.equal(recent[0]!.result, 'ok');
  assert.equal(recent[0]!.count, 2);
});

test('Trendyol iç içe hata gövdesi okunur; ortak etiket yetkisi yoksa ne yapılacağı söylenir', () => {
  const error = new PermanentError('apigw.trendyol.com/integration/sellers/1/common-label/K1 isteği reddetti (400)');
  error.detail = JSON.stringify({
    error: { status: 400, errors: [{ code: 400, type: 'COMMON_LABEL_NOT_ALLOWED', title: 'Bu servisi kullanmak için yetkiniz bulunmamaktadır. Kategori sorumlunuz ile iletişime geçiniz.' }] },
  });
  const { result, message } = describeLabelError(error, 'trendyol_modaks');
  assert.equal(result, 'hata');
  assert.match(message, /ortak etiket servisini açmamış \("Bu servisi kullanmak için yetkiniz bulunmamaktadır\. Kategori sorumlunuz ile iletişime geçiniz"\)/);
  assert.match(message, /kategori sorumlunuzdan/);
  assert.doesNotMatch(message, /\{/);
});

test('Hepsiburada sunucu hatası anlaşılır yazılır', () => {
  assert.match(describeLabelError(new Error('oms-external.hepsiburada.com/packages sunucu hatası (500)'), 'hepsiburada').message, /etiket servisi hata verdi \(hata 500\)/);
});