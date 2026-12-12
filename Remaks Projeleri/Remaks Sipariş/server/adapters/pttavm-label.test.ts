import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HttpGet } from '../http-client.ts';
import { createPttavmAdapter, pttavmBarcodeState, pttavmLabelFile, pttavmOrderBarcodes, PTTAVM_SHIPMENT_URL } from './pttavm.ts';

const ZPL = '^XA\n^PW812\n^LL1218\n^FO10,10^FDPTT^FS\n^XZ';
const ORDER = 'PTT-ABC123-261126';
const config = { apiKey: 'k', accessToken: 't', baseUrl: 'https://integration-api.pttavm.com' };

/** Sahte PttAVM: çağrıları kaydeder; barkod-durum yanıtları sırayla verilir. */
function fakePtt(opts: { existing?: string[]; statuses?: unknown[]; warehouses?: number[] } = {}) {
  const calls: Array<{ url: string; body: unknown; once: boolean }> = [];
  const statuses = [...(opts.statuses ?? [{ status: 'completed', data: [{ order_id: ORDER, barcodes: ['KP123'] }], error: '' }])];
  const http: HttpGet = async (url, _headers, post) => {
    const body = post?.body ? JSON.parse(String(post.body)) : null;
    calls.push({ url, body, once: Boolean(post?.once) });
    if (url.endsWith(`/api/v1/orders/${ORDER}`)) return [{ siparisNo: ORDER, barcodes: (opts.existing ?? []).map((b) => ({ barcode: b, type: 'KARGO' })) }];
    if (url === `${PTTAVM_SHIPMENT_URL}/get-warehouse`) return { data: (opts.warehouses ?? [602878328]).map((id) => ({ id, name: 'depo' })), status: true };
    if (url === `${PTTAVM_SHIPMENT_URL}/create-barcode`) return { tracking_id: 'trk1', count: 1, success: true };
    if (url === `${PTTAVM_SHIPMENT_URL}/barcode-status`) return statuses.shift() ?? { status: 'pending' };
    if (url === `${PTTAVM_SHIPMENT_URL}/get-barcode-tag`) return ZPL;
    throw new Error(`beklenmeyen istek ${url}`);
  };
  return { calls, adapter: createPttavmAdapter(config, http, 0) };
}

const creates = (calls: Array<{ url: string }>) => calls.filter((c) => c.url.endsWith('/create-barcode')).length;

test('PttAVM: barkodu olmayan siparişte barkod açılır, ZPL etiket alınır', async () => {
  const { calls, adapter } = fakePtt();
  const result = await adapter.fetchLabel!({ packageId: ORDER, cargoCode: '', boxes: 1 });
  assert.deepEqual(result.files, [{ kind: 'zpl', data: ZPL }]);
  const create = calls.find((c) => c.url.endsWith('/create-barcode'));
  assert.deepEqual(create?.body, { orders: [{ order_id: ORDER, warehouse_id: 602878328 }] });
  assert.equal(create?.once, true, 'barkod açma tek denemedir');
  const tag = calls.find((c) => c.url.endsWith('/get-barcode-tag'));
  assert.deepEqual(tag?.body, { barcode: 'KP123', order_id: ORDER, type: 'zpl' });
});

test('PttAVM: barkodu açılmış siparişte yeni barkod açılmaz (tekrar basım)', async () => {
  const { calls, adapter } = fakePtt({ existing: ['KP999'] });
  const result = await adapter.fetchLabel!({ packageId: ORDER, cargoCode: '', boxes: 1 });
  assert.equal(result.files.length, 1);
  assert.equal(creates(calls), 0);
});

test('PttAVM: barkod gecikirse ikinci denemede aynı işlem izlenir, ikinci barkod açılmaz', async () => {
  const { calls, adapter } = fakePtt({ statuses: [...Array(10).fill({ status: 'pending' }), { status: 'completed', data: [{ order_id: ORDER, barcodes: ['KP5'] }] }] });
  await assert.rejects(adapter.fetchLabel!({ packageId: ORDER, cargoCode: '', boxes: 1 }), /hâlâ hazırlıyor/);
  assert.equal(creates(calls), 1);
  // İkinci denemede sipariş detayı henüz barkodu göstermiyor; aynı işlem numarası izlenir.
  const result = await adapter.fetchLabel!({ packageId: ORDER, cargoCode: '', boxes: 1 });
  assert.equal(result.files.length, 1);
  assert.equal(creates(calls), 1, 'bekleyen işlem varken yeniden barkod açılmaz');
});

test('PttAVM: birden çok depo varsa barkod açılmaz', async () => {
  const { calls, adapter } = fakePtt({ warehouses: [1, 2] });
  await assert.rejects(adapter.fetchLabel!({ packageId: ORDER, cargoCode: '', boxes: 1 }), /2 depo var/);
  assert.equal(creates(calls), 0);
});

test('PttAVM yanıt okuyucuları', () => {
  assert.deepEqual(pttavmOrderBarcodes([{ barcodes: [{ barcode: 'A1', type: 'KARGO' }, { barcode: null, type: null }] }]), ['A1']);
  assert.deepEqual(pttavmOrderBarcodes([{ barcodes: [] }]), []);
  assert.deepEqual(pttavmBarcodeState({ status: 'pending' }, ORDER), { state: 'pending' });
  assert.deepEqual(pttavmBarcodeState({ status: 'error', error: 'Sipariş uygun değil' }, ORDER), { state: 'error', message: 'Sipariş uygun değil' });
  assert.deepEqual(pttavmBarcodeState({ status: 'completed', data: [{ order_id: 'BASKA', barcodes: ['X'] }] }, ORDER).state, 'error');
  assert.throws(() => pttavmLabelFile('<!DOCTYPE html><html></html>'), /ZPL/);
});
