import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Listing, PriceChange } from '../domain.ts';
import { parseHepsiburadaBuybox, parseHepsiburadaListings, parseHepsiburadaUpload } from './hepsiburada.ts';
import { applyIdefixInventory, parseIdefixInventory, parseIdefixProducts, parseIdefixResult } from './idefix.ts';
import { koctasResults, parseKoctasImport, parseKoctasOffers } from './koctas.ts';
import { parsePttavmProducts, parsePttavmTracking, pttavmSalePrice } from './pttavm.ts';
import { createN11Adapter, createPazaramaAdapter, jsonWithMoney, parseN11Products, parseN11Task, parsePazaramaBatch, parsePazaramaProducts } from './n11-pazarama.ts';
import type { HttpGet } from '../http-client.ts';
import { parseTrendyolApproved, parseTrendyolBatch } from './trendyol.ts';

const change = (key: string, extra: Partial<PriceChange> = {}): PriceChange => ({ key, ref: {}, stockCode: key, barcode: key, newSale: 10000, newList: null, ...extra });

test('Trendyol onaylı ürün v2: varyant başına ilan, komisyon ve durum', () => {
  const body = {
    content: [
      {
        contentId: 1,
        productMainId: 'PORT',
        title: 'Portmanto',
        images: [{ url: 'https://img/1.jpg' }],
        variants: [
          { barcode: 'B1', stockCode: 'RMK-1', onSale: true, archived: false, locked: false, price: { salePrice: 579.9, listPrice: 699.9 }, commission: 17.5, productUrl: 'https://t/p-1' },
          { barcode: 'B2', stockCode: 'RMK-2', onSale: true, archived: true, price: { salePrice: 100, listPrice: 100 } },
        ],
      },
    ],
  };
  const [a, b] = parseTrendyolApproved(body, 'trendyol');
  assert.equal(a!.salePrice, 57990);
  assert.equal(a!.listPrice, 69990);
  assert.equal(a!.commissionRate, 17.5);
  assert.equal(a!.onSale, true);
  assert.equal(b!.onSale, false);
  assert.equal(b!.status, 'Arşivde');
  assert.equal(b!.listPrice, null, 'liste fiyatı satışa eşitse gösterilmez');
});

test('Trendyol işlem sonucu: COMPLETED olunca barkod bazında sonuç', () => {
  const changes = [change('B1'), change('B2')];
  const body = { status: 'COMPLETED', items: [{ requestItem: { barcode: 'B1' }, status: 'SUCCESS' }, { requestItem: { barcode: 'B2' }, status: 'FAILED', failureReasons: ['Fiyat hatalı'] }] };
  const r = parseTrendyolBatch(body, changes);
  assert.equal(r.done, true);
  assert.deepEqual(r.results.map((x) => [x.key, x.ok, x.message]), [['B1', true, ''], ['B2', false, 'Fiyat hatalı']]);
  assert.equal(parseTrendyolBatch({ status: 'IN_PROGRESS', items: [] }, changes).done, false);
});

test('Hepsiburada listing: satış durumu, kilit, kampanya fiyatı', () => {
  const [l] = parseHepsiburadaListings(
    { listings: [{ hepsiburadaSku: 'HBCV1', merchantSku: 'RMK-1', price: 1427.79, availableStock: 5, isSalable: true, isLocked: false, deactivationReasons: ['ByMerchant'], pricings: [{ finalPrice: 1427 }], dispatchTime: 1 }] },
    'hepsiburada',
  );
  assert.equal(l!.key, 'HBCV1');
  assert.equal(l!.stockCode, 'RMK-1');
  assert.equal(l!.salePrice, 142779);
  assert.equal(l!.ref.campaignPrice, 142700);
  assert.equal(l!.onSale, true);
  const [off] = parseHepsiburadaListings({ listings: [{ hepsiburadaSku: 'HBCV2', price: 0, isSalable: false, deactivationReasons: ['ByMerchant'] }] }, 'hepsiburada');
  assert.equal(off!.salePrice, null);
  assert.equal(off!.status, 'Satıcı kapattı');
});

test('Hepsiburada buybox: bizim satırımızı fiyat ve kargo süresinden bulur, mağaza adını öğrenir', () => {
  const own = (key: string, sale: number): Listing =>
    ({ store: 'hepsiburada', key, stockCode: key, salePrice: sale, onSale: true, ref: { dispatchTime: 1, campaignPrice: null } }) as unknown as Listing;
  const body = {
    variants: [
      { sku: 'A', buyboxOrders: [{ rank: 1, merchantName: 'Rakip', price: 90, dispatchTime: 2 }, { rank: 2, merchantName: 'Remaks', price: 100, dispatchTime: 1 }] },
      { sku: 'B', buyboxOrders: [{ rank: 1, merchantName: 'Remaks', price: 50, dispatchTime: 1 }] },
    ],
  };
  const r = parseHepsiburadaBuybox(body, [own('A', 10000), own('B', 5000)], null);
  assert.equal(r.ourName, 'Remaks');
  assert.equal(r.infos[0]!.rank, 2);
  assert.equal(r.infos[0]!.buyboxPrice, 9000);
  assert.equal(r.infos[1]!.rank, 1);
  // Tek satıcı ve adı boş: satıştaki ilanımızsa o satıcı biziz.
  const single = parseHepsiburadaBuybox({ variants: [{ sku: 'C', buyboxOrders: [{ rank: 1, merchantName: '', price: 77, dispatchTime: 3 }] }] }, [own('C', 9999)], null);
  assert.equal(single.infos[0]!.rank, 1);
});

test('Hepsiburada fiyat sonucu: hata ve fiyat aralığı kilidi', () => {
  const body = {
    status: 'Done',
    errors: [{ hepsiburadaSku: 'A', errors: ['InvalidPrice'] }],
    priceValidations: [{ hepsiburadaSku: 'B', type: 'MinLock', minPrice: 899.8, maxPrice: 13767 }],
  };
  const r = parseHepsiburadaUpload(body, [change('A'), change('B'), change('C')]);
  assert.equal(r.done, true);
  assert.equal(r.results[0]!.ok, false);
  assert.match(r.results[1]!.message, /Düşük fiyat nedeniyle kilitlendi/);
  assert.equal(r.results[2]!.ok, true);
  assert.equal(parseHepsiburadaUpload({ status: 'InProgress' }, [change('A')]).done, false);
});

test('PttAVM: KDV dahil fiyat kdVsiz ve orandan hesaplanır, iskonto düşülür', () => {
  assert.equal(pttavmSalePrice({ kdVsiz: 1635.4545, kdVli: 0, kdvOran: 10, iskonto: 0 }), 179900);
  assert.equal(pttavmSalePrice({ kdVsiz: 1000, kdVli: 0, kdvOran: 20, iskonto: 10 }), 108000);
  const [l] = parsePttavmProducts([{ barkod: 'X', urunKodu: 'RMK', kdVsiz: 1000, kdvOran: 20, miktar: 3, aktif: true, iskonto: 5, urunUrl: 'a-p-1' }], 'pttavm');
  assert.equal(l!.ref.iskonto, 5);
  assert.equal(l!.productUrl, 'https://www.pttavm.com/a-p-1');
  const t = parsePttavmTracking({ status: 'Completed', progress: 100, productsSubTrackingResult: { productBasedInfos: [{ barcode: 'X', status: 'Cancelled', failureReasons: ['Kilitli'] }] } }, [change('X'), change('Y')]);
  assert.deepEqual(t.results.map((r) => r.ok), [false, true]);
});

test('İdefix: fiyatsız "ready_for_sale" ilan satışta sayılmaz', () => {
  const ls = parseIdefixProducts({ products: [{ barcode: 'A', vendorStockCode: 'RMK-A', status: 'ready_for_sale', price: 0, inventoryQuantity: 5 }, { barcode: 'B', status: 'ready_for_sale', price: 1199, comparePrice: 1399, inventoryQuantity: 2 }] }, 'idefix');
  assert.equal(ls[0]!.onSale, false);
  assert.equal(ls[0]!.status, 'Fiyat yok');
  assert.equal(ls[1]!.listPrice, 139900);
  const r = parseIdefixResult({ status: 'COMPLETED', items: [{ barcode: 'A', status: 'completed' }, { barcode: 'B', status: 'decline', failureReasons: ['CATALOG_PRICE_LOCKED'] }] }, [change('A'), change('B')]);
  assert.deepEqual(r.results.map((x) => [x.ok, x.message]), [[true, ''], [false, 'CATALOG_PRICE_LOCKED']]);
  assert.equal(parseIdefixResult({ status: 'PENDING', items: [{ barcode: 'A', status: 'created' }] }, [change('A')]).done, false);
});

test('Koçtaş: indirimli teklif işaretlenir, hata raporu satır bazında', () => {
  const [o] = parseKoctasOffers({ offers: [{ shop_sku: 'S1', product_title: 'Sehpa', price: 1059.99, applicable_pricing: { price: 999.99, unit_origin_price: 1059.99, unit_discount_price: 999.99 }, quantity: 3, active: true }] }, 'koctas');
  assert.equal(o!.salePrice, 99999);
  assert.equal(o!.listPrice, 105999);
  assert.equal(o!.ref.hasDiscount, true);
  assert.deepEqual(parseKoctasImport({ data: [{ status: 'COMPLETE', lines_in_error: 1 }] }), { done: true, errorLines: 1, failed: false });
  const r = koctasResults('"offer-sku";"error-message"\n"S1";"Price too low"\n', [change('S1', { ref: { shopSku: 'S1' } }), change('S2', { ref: { shopSku: 'S2' } })], false);
  assert.deepEqual(r.results.map((x) => [x.ok, x.message]), [[false, 'Price too low'], [true, '']]);
});

test('n11 SOAP ürün listesi ve Pazarama ürünleri okunur', () => {
  const xml =
    '<ns3:GetProductListResponse><result><status>success</status></result><products><product><id>7</id><productSellerCode>kod</productSellerCode><title>Sehpa &amp; Ünite</title><saleStatus>2</saleStatus><price>2599.00</price><displayPrice>2079.00</displayPrice><stockItems><stockItem><sellerStockCode>kod-1</sellerStockCode><displayPrice>2079.00</displayPrice><optionPrice>2599.00</optionPrice><id>99</id><quantity>4</quantity></stockItem></stockItems></product></products></ns3:GetProductListResponse>';
  const [n] = parseN11Products(xml, 'n11');
  assert.equal(n!.key, '99');
  assert.equal(n!.title, 'Sehpa & Ünite');
  assert.equal(n!.salePrice, 207900);
  assert.equal(n!.listPrice, 259900);
  assert.equal(n!.onSale, true);
  const [p] = parsePazaramaProducts({ data: [{ code: 'RMTY1', stockCode: 'RMTY1', name: 'Ada', listPrice: 900, salePrice: 800, stockCount: 0 }] }, 'pazarama');
  assert.equal(p!.salePrice, 80000);
  assert.equal(p!.onSale, false);
});

test('n11 fiyat isteği: liste ve satış fiyatı iki haneli, liste satıştan düşük olmaz; task sonucu stok koduna göre', async () => {
  assert.equal(jsonWithMoney({ a: { __money: 1600.5 }, b: { __money: 12 } }), '{"a":1600.50,"b":12.00}');
  const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
  const http: HttpGet = async (url, headers, post) => {
    calls.push({ url, headers, body: String(post?.body ?? '') });
    return { id: 1092, type: 'SKU_UPDATE', status: 'IN_QUEUE', reasons: ['1 sku işlenmeye alındı.'] };
  };
  const a = createN11Adapter('n11', { appKey: 'k', appSecret: 's' }, http);
  const r = await a.submitPrices!([change('99', { stockCode: 'remakstvmeşe', newSale: 207950, newList: null })]);
  assert.equal(r.batchId, '1092');
  assert.equal(calls[0]!.url, 'https://api.n11.com/ms/product/tasks/price-stock-update');
  assert.equal(calls[0]!.headers.appKey, 'k');
  assert.match(calls[0]!.body, /"stockCode":"remakstvmeşe","listPrice":2079.50,"salePrice":2079.50,"currencyType":"TL"/);
  assert.doesNotMatch(calls[0]!.body, /quantity/, 'stok gönderilmez');
  const done = parseN11Task({ status: 'PROCESSED', skus: { content: [{ itemCode: 'REMAKSTVMEŞE', status: 'FAIL', reasons: ['Fiyat hatalı'] }] } }, [change('99', { stockCode: 'remakstvmeşe' })]);
  assert.deepEqual(done.results, [{ key: '99', ok: false, message: 'Fiyat hatalı' }]);
  assert.equal(parseN11Task({ status: 'IN_QUEUE' }, [change('99')]).done, false);
});

test('Pazarama fiyat isteği ve batch sonucu: işleniyor, başarılı, onaya gönderildi, hata', async () => {
  const bodies: string[] = [];
  const http: HttpGet = async (url, _h, post) => {
    if (url.includes('connect/token')) return { data: { accessToken: 't' } };
    bodies.push(String(post?.body ?? ''));
    return { data: 'b14a42a6', success: true };
  };
  const a = createPazaramaAdapter('pazarama', { clientId: 'c', clientSecret: 's' }, http);
  const r = await a.submitPrices!([change('RMTY1', { ref: { code: 'RMTY1' }, newSale: 79990, newList: 90000 })]);
  assert.equal(r.batchId, 'b14a42a6');
  assert.equal(bodies[0], '{"items":[{"code":"RMTY1","listPrice":900.00,"salePrice":799.90}]}');
  const changes = [change('A', { ref: { code: 'A' } }), change('B', { ref: { code: 'B' } }), change('C', { ref: { code: 'C' } })];
  const row = (code: string, status: number, detail = '') => ({ code, price: { status, operationDetail: detail } });
  assert.equal(parsePazaramaBatch({ data: { data: [row('A', 0), row('B', 3), row('C', 0)] } }, changes).done, false);
  const res = parsePazaramaBatch({ data: { data: [row('A', 0), row('B', 5, 'Ürün fiyat onayına gönderildi'), row('C', 2, 'Hatalı fiyat')] } }, changes);
  assert.deepEqual(res.results.map((x) => [x.ok, x.message.slice(0, 20)]), [[true, ''], [true, 'Pazarama fiyat onayı'], [false, 'Hatalı fiyat']]);
  const rejected: HttpGet = async (url) => (url.includes('connect/token') ? { data: { accessToken: 't' } } : { success: false, userMessage: 'Yetki yok' });
  await assert.rejects(createPazaramaAdapter('pazarama_modaks', { clientId: 'c', clientSecret: 's' }, rejected).submitPrices!([change('A', { ref: { code: 'A' } })]), /reddetti/);
});

test('İdefix: fiyat ve stok havuzdan değil güncel envanterden alınır (canlı: havuz 999.999 TL, gerçek 989,90 TL)', () => {
  const [l] = parseIdefixProducts({ products: [{ barcode: 'RMTY0000914', vendorStockCode: 'RMTY0000914', status: 'ready_for_sale', price: 999999, comparePrice: 999999, inventoryQuantity: 999 }] }, 'idefix');
  assert.equal(l!.salePrice, 99999900);
  const inv = parseIdefixInventory({ items: [{ barcode: 'RMTY0000914', stockCode: 'RMTY0000914', price: 989.9, comparePrice: 989.9, inventoryQuantity: 0, active: true }] });
  applyIdefixInventory(l!, inv.get('RMTY0000914'), 'ready_for_sale');
  assert.equal(l!.salePrice, 98990);
  assert.equal(l!.listPrice, null);
  assert.equal(l!.quantity, 0);
  assert.equal(l!.onSale, false);
  assert.equal(l!.status, 'Stok yok');
  const [m] = parseIdefixProducts({ products: [{ barcode: 'B', status: 'not_matched', price: 0 }] }, 'idefix');
  applyIdefixInventory(m!, { price: 50000, comparePrice: 60000, quantity: 3, active: true }, 'not_matched');
  assert.equal(m!.listPrice, 60000);
  assert.equal(m!.onSale, false, 'eşleşmemiş ürün satışta sayılmaz');
  assert.equal(m!.status, 'Eşleşmedi');
});

test('Trendyol işlem sonucu: üst düzey status yoksa kalemlerin sonucundan bitti sayılır (canlı yanıt 2026-11-24)', () => {
  const live = { batchRequestId: 'x', items: [{ requestItem: { barcode: 'B1', salePrice: 1089, listPrice: 1199.9 }, status: 'SUCCESS', failureReasons: [] }], itemCount: 1, failedItemCount: 0 };
  const r = parseTrendyolBatch(live, [change('B1')]);
  assert.equal(r.done, true);
  assert.deepEqual(r.results, [{ key: 'B1', ok: true, message: '' }]);
  assert.equal(parseTrendyolBatch({ items: [], itemCount: 1 }, [change('B1')]).done, false, 'kalem henüz yoksa bekler');
});

test('stok sonuçları: Koçtaş hata raporu satır numarasıyla, Pazarama stock alanıyla eşlenir', async () => {
  const { koctasStockResults } = await import('./koctas.ts');
  const { parsePazaramaBatch } = await import('./n11-pazarama.ts');
  const changes = [
    { key: 'A', ref: { shopSku: 'A' }, stockCode: 'A', barcode: '' },
    { key: 'B', ref: { shopSku: 'B' }, stockCode: 'B', barcode: '' },
  ];
  const k = koctasStockResults('"line";"error"\n"3";"Teklif bulunamadı"', changes, false);
  assert.deepEqual(k.results.map((r) => r.ok), [true, false]);
  assert.equal(k.results[1]!.message, 'Teklif bulunamadı');
  const pz = parsePazaramaBatch(
    { data: { data: [{ code: 'A', price: null, stock: { status: 0 } }, { code: 'B', price: null, stock: { status: 2, operationDetail: 'Stok hatalı' } }] } },
    changes.map((c) => ({ ...c, ref: { code: c.key } })),
    'stock',
  );
  assert.deepEqual(pz.results.map((r) => [r.ok, r.message]), [[true, ''], [false, 'Stok hatalı']]);
});
