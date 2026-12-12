import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTrendyolAdapter } from './adapters/trendyol.ts';
import { openDb } from './db.ts';
import type { NormalizedLine } from './domain.ts';
import { PermanentError } from './http-client.ts';
import { createHepsiburadaAdapter } from './adapters/hepsiburada.ts';
import { createIdefixAdapter } from './adapters/idefix.ts';
import { createN11Adapter } from './adapters/n11.ts';
import { checkSplitPlan, describeSplitError, hepsiburadaSplitBody, idefixSplitBody, logSplit, recentSplit, splitLog, trendyolSplitBody } from './split.ts';
import { saveFetch } from './sync.ts';

const NOW = Date.parse('2026-11-14T10:00:00+03:00');

const line = (packageId: string, lineId: string, quantity: number, rawStatus = 'Picking'): NormalizedLine => ({
  marketplace: 'trendyol',
  packageId,
  lineId,
  orderNumber: `S-${packageId}`,
  rawStockCode: 'RMK-1',
  productName: 'Koltuk',
  customerName: 'Örnek',
  cargoCompany: 'Aras Kargo Marketplace',
  cargoCode: '',
  quantity,
  amountKurus: null,
  rawStatus,
  deadlineAt: NOW + 3_600_000,
  extensionDeadlineAt: null,
  orderDate: NOW - 3_600_000,
  sourceModifiedAt: NOW - 3_600_000,
});

function db() {
  const d = openDb(':memory:');
  saveFetch(d, { marketplace: 'trendyol' }, [line('P1', '111', 3), line('P1', '222', 1), line('P2', '333', 2, 'Delivered')], false, NOW);
  return d;
}

test('bölme planı: her adet tam bir kez dağıtılmalı, en az iki dolu paket, yalnızca açık Trendyol paketi', () => {
  const d = db();
  const ok = checkSplitPlan(d, 'trendyol', 'P1', [
    [{ lineId: '111', quantity: 1 }, { lineId: '222', quantity: 1 }],
    [{ lineId: '111', quantity: 2 }],
    [],
  ]);
  assert.deepEqual(ok, {
    orderNumber: 'S-P1',
    plan: [[{ lineId: '111', quantity: 1 }, { lineId: '222', quantity: 1 }], [{ lineId: '111', quantity: 2 }]],
  });
  assert.match(String(checkSplitPlan(d, 'trendyol', 'P1', [[{ lineId: '111', quantity: 3 }, { lineId: '222', quantity: 1 }]])), /En az iki/);
  assert.match(String(checkSplitPlan(d, 'trendyol', 'P1', [[{ lineId: '111', quantity: 1 }], [{ lineId: '111', quantity: 1 }]])), /eksik ya da fazla/);
  assert.match(String(checkSplitPlan(d, 'trendyol', 'P1', [[{ lineId: '999', quantity: 1 }]])), /ait olmayan/);
  assert.match(String(checkSplitPlan(d, 'trendyol', 'P1', [[{ lineId: '111', quantity: 1.5 }]])), /tam sayı/);
  assert.match(String(checkSplitPlan(d, 'trendyol', 'P2', [[{ lineId: '333', quantity: 1 }], [{ lineId: '333', quantity: 1 }]])), /açık değil/);
  assert.match(String(checkSplitPlan(d, 'pazarama', 'P1', [])), /Pazarama/);
  assert.match(String(checkSplitPlan(d, 'koctas', 'P1', [])), /Koçtaş/);
  assert.match(String(checkSplitPlan(d, 'trendyol', 'YOK', [])), /bulunamadı/);
});

test("Trendyol'a ilk grup (paketin kalanı) gönderilmez; diğerleri barkod bazlı bölme gövdesi olur", async () => {
  const plan = [[{ lineId: '111', quantity: 1 }, { lineId: '222', quantity: 1 }], [{ lineId: '111', quantity: 2 }]];
  assert.deepEqual(trendyolSplitBody(plan), { splitPackages: [{ packageDetails: [{ orderLineId: 111, quantities: 2 }] }] });

  const calls: Array<{ url: string; body: unknown; method?: string; once?: boolean }> = [];
  const adapter = createTrendyolAdapter({ sellerId: '1234', apiKey: 'k', apiSecret: 's', deadlineShiftMs: 0 }, async (url, _h, post) => {
    calls.push({ url, body: JSON.parse(String(post?.body)), method: post?.method, once: post?.once });
    return null;
  }, 0);
  await adapter.splitPackage!('3345678', plan);
  assert.deepEqual(calls, [
    {
      url: 'https://apigw.trendyol.com/integration/order/sellers/1234/shipment-packages/3345678/split-packages',
      body: { splitPackages: [{ packageDetails: [{ orderLineId: 111, quantities: 2 }] }] },
      method: undefined,
      once: true,
    },
  ]);
});

test('bölme kaydı: kabul edilen istekten sonra paket 30 dakika yeniden gönderilmez; reddedilen hemen denenebilir', () => {
  const d = db();
  const entry = { marketplace: 'trendyol' as const, packageId: 'P1', orderNumber: 'S-P1', plan: [[{ lineId: '111', quantity: 1 }]], actor: 'Emin' };
  logSplit(d, { ...entry, at: NOW - 60_000, result: 'hata', error: 'Trendyol kabul etmedi' });
  assert.equal(recentSplit(d, 'trendyol', 'P1', NOW), null);
  logSplit(d, { ...entry, at: NOW - 60_000, result: 'ok', error: null });
  assert.equal(recentSplit(d, 'trendyol', 'P1', NOW)?.result, 'ok');
  assert.equal(recentSplit(d, 'trendyol', 'P1', NOW + 30 * 60_000), null);
  assert.deepEqual(splitLog(d, NOW).map((r) => r.result), ['ok', 'hata']);
  assert.deepEqual(splitLog(d, NOW)[0]!.plan, [[{ lineId: '111', quantity: 1 }]]);
});

test('bölme hatası okunur mesaja çevrilir', () => {
  const rejected = new PermanentError('apigw.trendyol.com/x isteği reddetti (400)');
  rejected.detail = '{"errors":[{"message":"Paket statüsü bölmeye uygun değil."}]}';
  assert.deepEqual(describeSplitError(rejected), { result: 'hata', message: 'Trendyol kabul etmedi (hata 400): Paket statüsü bölmeye uygun değil. Bölünmedi.' });
  assert.equal(describeSplitError(new Error('bağlantı hatası: TimeoutError')).result, 'belirsiz');
});

test('pazaryerine göre bölme kuralları: n11 yalnızca Picking, İdefix kalem bazlı, Hepsiburada bütün paketleri gönderir', async () => {
  const d = openDb(':memory:');
  const base = line('X', '1', 1);
  saveFetch(d, { marketplace: 'n11' }, [{ ...base, marketplace: 'n11', packageId: 'N1', lineId: '11', quantity: 2, rawStatus: 'Created' }], false, NOW);
  saveFetch(
    d,
    { marketplace: 'idefix' },
    [
      { ...base, marketplace: 'idefix', packageId: 'I1', lineId: '21', quantity: 2, rawStatus: 'shipment_picking' },
      { ...base, marketplace: 'idefix', packageId: 'I1', lineId: '22', quantity: 1, rawStatus: 'shipment_picking' },
    ],
    false,
    NOW,
  );
  saveFetch(d, { marketplace: 'hepsiburada' }, [{ ...base, marketplace: 'hepsiburada', packageId: 'H1', lineId: 'abc-guid', quantity: 2, rawStatus: 'Packaged' }], false, NOW);

  assert.match(String(checkSplitPlan(d, 'n11', 'N1', [[{ lineId: '11', quantity: 1 }], [{ lineId: '11', quantity: 1 }]])), /Picking/);
  // İdefix: kalem bütün olarak tek pakete gider.
  assert.match(String(checkSplitPlan(d, 'idefix', 'I1', [[{ lineId: '21', quantity: 1 }, { lineId: '22', quantity: 1 }], [{ lineId: '21', quantity: 1 }]])), /adet bazlı/);
  assert.equal(typeof checkSplitPlan(d, 'idefix', 'I1', [[{ lineId: '21', quantity: 2 }], [{ lineId: '22', quantity: 1 }]]), 'object');
  // Hepsiburada kalem numarası sayı değildir (GUID); kabul edilir.
  assert.equal(typeof checkSplitPlan(d, 'hepsiburada', 'H1', [[{ lineId: 'abc-guid', quantity: 1 }], [{ lineId: 'abc-guid', quantity: 1 }]]), 'object');

  const plan = [[{ lineId: '21', quantity: 2 }], [{ lineId: '22', quantity: 1 }]];
  assert.deepEqual(idefixSplitBody(plan), { splitPackageDetails: [{ items: [{ id: 22 }] }] });
  assert.deepEqual(hepsiburadaSplitBody([[{ lineId: 'a', quantity: 1 }], [{ lineId: 'a', quantity: 1 }]]), {
    packageDetails: [
      { parcelQuantity: 1, lines: [{ orderLineId: 'a', quantity: 1 }] },
      { parcelQuantity: 1, lines: [{ orderLineId: 'a', quantity: 1 }] },
    ],
  });
});

test('n11, İdefix ve Hepsiburada bölme ve Hepsiburada kargo istekleri doğru adrese gider', async () => {
  const calls: Array<{ url: string; body: unknown; method?: string }> = [];
  const http = async (url: string, _h: Record<string, string>, post?: { body: string | Uint8Array; method?: 'PUT' | 'GET' }) => {
    calls.push({ url, body: post ? JSON.parse(String(post.body)) : null, method: post?.method });
    return url.includes('changablecargocompanies') ? [{ Name: 'Yurtiçi Kargo', ShortName: 'YK', IsActive: true }] : { code: 200, message: 'success' };
  };
  const plan = [[{ lineId: '11', quantity: 1 }], [{ lineId: '11', quantity: 2 }]];
  await createN11Adapter({ appKey: 'k', appSecret: 's', deadlineShiftMs: 0 }, http).splitPackage!('N1', plan);
  await createIdefixAdapter({ vendorId: '9', apiKey: 'k', apiSecret: 's', baseUrl: 'https://merchantapi.idefix.com' }, http, 0).splitPackage!('77', plan);
  const hb = createHepsiburadaAdapter({ merchantId: 'm1', username: 'u', password: 'p', userAgent: 'ua', baseUrl: 'https://oms-external.hepsiburada.com' }, http);
  await hb.splitPackage!('PK1', plan);
  await hb.changeCargo!('PK1', 'YK');
  await hb.changeCargo!('kalem:L9', 'HX');
  assert.deepEqual(await hb.cargoOptions!('PK1'), [{ code: 'YK', name: 'Yurtiçi Kargo' }]);
  assert.deepEqual(
    calls.map((c) => [c.method ?? (c.body ? 'POST' : 'GET'), c.url]),
    [
      ['POST', 'https://api.n11.com/rest/delivery/v1/splitPackageByQuantity'],
      ['POST', 'https://merchantapi.idefix.com/oms/9/77/split-package'],
      ['POST', 'https://oms-external.hepsiburada.com/packages/merchantid/m1/packagenumber/PK1/split'],
      ['PUT', 'https://oms-external.hepsiburada.com/packages/merchantid/m1/packagenumber/PK1/changecargocompany'],
      ['PUT', 'https://oms-external.hepsiburada.com/lineitems/merchantid/m1/orderlineid/L9/cargocompany'],
      ['GET', 'https://oms-external.hepsiburada.com/packages/merchantid/m1/packagenumber/PK1/changablecargocompanies'],
    ],
  );
  assert.deepEqual(calls[0]!.body, { splitPackages: [{ packageDetails: [{ orderLineId: 11, quantities: 2 }] }] });
  assert.deepEqual(calls[3]!.body, { CargoCompanyShortName: 'YK' });
  // n11 hata durumunda 200 ile code döndürürse hata sayılır.
  const failing = createN11Adapter({ appKey: 'k', appSecret: 's', deadlineShiftMs: 0 }, async () => ({ code: 400, message: 'Paket Picking değil' }));
  await assert.rejects(failing.splitPackage!('N1', plan), PermanentError);
});

test('İdefix bölünen gönderiyi kalemsiz döndürür: eksik bilgi sayılmaz, eski kalemler kapanır', async () => {
  const { parseIdefixShipment } = await import('./adapters/idefix.ts');
  const { closePackages } = await import('./sync.ts');
  // Canlıda görüldü (2026-11-16): status shipment_split, items alanı yok.
  assert.deepEqual(parseIdefixShipment({ id: 63910417, orderNumber: 'X1', status: 'shipment_split' }), {
    lines: [],
    skipped: 0,
    closed: { packageId: '63910417', rawStatus: 'shipment_split' },
  });
  assert.equal(parseIdefixShipment({ id: 1, orderNumber: 'X1', status: 'shipment_ready' }).skipped, 1);

  const d = openDb(':memory:');
  const base = line('X', '1', 1);
  saveFetch(d, { marketplace: 'idefix' }, [{ ...base, marketplace: 'idefix', packageId: '63910417', lineId: '20066446', rawStatus: 'shipment_picking' }], false, NOW);
  closePackages(d, 'idefix', [{ packageId: '63910417', rawStatus: 'shipment_split' }], NOW + 1000);
  const row = d.prepare("SELECT raw_status, panel_status FROM order_lines WHERE package_id = '63910417'").get() as { raw_status: string; panel_status: string };
  assert.deepEqual({ ...row }, { raw_status: 'shipment_split', panel_status: 'PASIF' });
});
