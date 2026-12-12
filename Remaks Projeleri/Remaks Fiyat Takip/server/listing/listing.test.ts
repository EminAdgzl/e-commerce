import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../db.ts';
import type { Listing, Store } from '../domain.ts';
import type { HttpGet } from '../http-client.ts';
import { saveListings } from '../sync.ts';
import {
  adjustPrice,
  autofillAttributes,
  initialDraft,
  matchValue,
  norm,
  parseDraft,
  searchCategories,
  suggestCategories,
  validateDraft,
  type SourceProduct,
  type TargetAttribute,
} from './model.ts';
import { createListingService } from './service.ts';
import { flattenTree, shortGroupCode, parseHbAttributeGroups, parseHbStatus, parsePazaramaCreate, parseTrendyolCreate, parseTrendyolSource } from './targets.ts';
import { isStore } from '../domain.ts';

const source = (extra: Partial<SourceProduct> = {}): SourceProduct => ({
  store: 'trendyol',
  barcode: '8680000000011',
  stockCode: 'RMKFSN-1P-2026',
  productMainId: 'RMKFSN-1P-2026',
  title: 'Remaks Komodin 2 Çekmeceli Beyaz',
  description: '<p>Komodin</p>',
  images: ['https://cdn.dsmcdn.com/a.jpg'],
  brand: 'Remaks',
  categoryId: '917',
  categoryName: 'Komodin',
  categoryPath: 'Ev & Mobilya / Mobilya / Yatak Odası / Komodin',
  attributes: [
    { id: '47', name: 'Renk', valueId: '', value: 'BEYAZMERMER' },
    { id: '348', name: 'Renk', valueId: '6998', value: 'Beyaz' },
    { id: '146', name: 'Genişlik', valueId: '249025', value: '45 cm' },
    { id: '999', name: 'Menşei', valueId: '1', value: 'TR' },
  ],
  vatRate: 10,
  desi: 12,
  salePrice: 199_990,
  listPrice: 249_990,
  quantity: 7,
  deliveryDays: 3,
  ...extra,
});

test('norm: Türkçe harfler ve birimler sadeleşir', () => {
  assert.equal(norm('ŞİFONYER Çekmeceli'), 'sifonyer cekmeceli');
  assert.equal(norm('45,5 cm'), '45.5 cm');
});

test('kategori önerisi: yaprak adı eşleşen kategori öne çıkar', () => {
  const cats = [
    { id: '1', name: 'Kitaplık', path: 'Mobilya / Kitaplık' },
    { id: '2', name: 'Komodinler', path: 'Mobilya / Yatak Odası Mobilyası / Komodinler' },
    { id: '3', name: 'Komodin Lambası', path: 'Aydınlatma / Komodin Lambası' },
  ];
  const s = suggestCategories(source(), cats);
  assert.equal(s[0]!.id, '2');
  assert.deepEqual(searchCategories('yatak komod', cats).map((c) => c.id), ['2']);
});

test('değer eşleme: birebir, boşluksuz ve sayı + birim', () => {
  const values = [
    { id: '1', name: '45cm' },
    { id: '2', name: '50 cm' },
    { id: '3', name: 'Beyaz' },
  ];
  assert.equal(matchValue('45 cm', values)?.id, '1');
  assert.equal(matchValue('beyaz', values)?.id, '3');
  assert.equal(matchValue('50', values)?.id, '2');
  assert.equal(matchValue('Siyah', values), null);
});

const attrs: TargetAttribute[] = [
  { id: 'm', name: 'Marka', required: true, allowCustom: true, varianter: false, values: [] },
  { id: 'r', name: 'Renk', required: true, allowCustom: false, varianter: true, values: [{ id: 'b', name: 'Beyaz' }, { id: 's', name: 'Siyah' }] },
  { id: 'g', name: 'En', required: false, allowCustom: true, varianter: false, values: [{ id: '50', name: '50 cm' }] },
  { id: 'k', name: 'Kurulum', required: true, allowCustom: false, varianter: false, values: [{ id: 'e', name: 'Evet' }] },
  { id: 'x', name: 'Garanti', required: false, allowCustom: true, varianter: false, values: [] },
];

test('özellik doldurma: başka pazaryerinde ad/eş ad, marka ve hatırlanan değer', () => {
  const remembered = new Map([['k', { valueId: 'e', text: 'Evet' }]]);
  const out = autofillAttributes(source(), 'hepsiburada', attrs, remembered, 'Remaks');
  assert.deepEqual(out.m, { valueId: '', text: 'Remaks', from: 'marka' });
  // İlk "Renk" (özel değer BEYAZMERMER) listede yok ve özel değere izin yok; ikinci "Renk" eşleşir.
  assert.deepEqual(out.r, { valueId: 'b', text: 'Beyaz', from: 'kaynak' });
  // "Genişlik" ile "En" eş ad; 45 cm listede yok ama özel değer serbest.
  assert.deepEqual(out.g, { valueId: '', text: '45 cm', from: 'kaynak' });
  assert.deepEqual(out.k, { valueId: 'e', text: 'Evet', from: 'hatirlandi' });
  assert.equal(out.x, undefined);
});

test('özellik doldurma: aynı pazaryerinde numarayla birebir kopyalanır', () => {
  const ty: TargetAttribute[] = [
    { id: '47', name: 'Renk', required: false, allowCustom: true, varianter: true, values: [] },
    { id: '348', name: 'Renk', required: true, allowCustom: false, varianter: false, values: [{ id: '6998', name: 'Beyaz' }] },
  ];
  const out = autofillAttributes(source(), 'trendyol', ty, new Map(), 'Remaks');
  assert.deepEqual(out['47'], { valueId: '', text: 'BEYAZMERMER', from: 'kaynak' });
  assert.deepEqual(out['348'], { valueId: '6998', text: 'Beyaz', from: 'kaynak' });
});

test('taslak denetimi: zorunlu alanlar ve pazaryeri kuralları', () => {
  const d = initialDraft(source({ desi: 0 }), 'pazarama', { id: 'c', name: 'Komodin', path: 'Mobilya / Komodin' }, {}, { sale: 100_00, list: 90_00 }, {});
  d.title = 'x'.repeat(120);
  const fields = validateDraft(d, attrs, false).map((i) => i.field);
  for (const f of ['title', 'desi', 'brand', 'attr:m', 'attr:r', 'attr:k']) assert.ok(fields.includes(f), f);
  assert.ok(!fields.includes('listPrice'), 'liste fiyatı satıştan düşükse satış fiyatına çekilir');

  const n11 = initialDraft(source(), 'n11', { id: 'c', name: 'Komodin', path: 'Komodin' }, { m: { valueId: '', text: 'Remaks', from: 'marka' }, r: { valueId: 'b', text: 'Beyaz', from: 'kaynak' }, k: { valueId: 'e', text: 'Evet', from: 'elle' } }, { sale: 100_00, list: 120_00 }, {});
  assert.deepEqual(validateDraft(n11, attrs, null).map((i) => i.field), ['extra:kargoSablonu']);
  n11.extras.kargoSablonu = 'Ücretsiz Kargo';
  assert.deepEqual(validateDraft(n11, attrs, null), []);
  n11.attributes.r = { valueId: '', text: 'Mor', from: 'elle' };
  assert.deepEqual(validateDraft(n11, attrs, null).map((i) => i.field), ['attr:r']);

  assert.deepEqual(validateDraft({ ...n11, store: 'koctas' }, attrs, null).map((i) => i.field), ['store']);
});

test('mağaza farkı, Pazarama grup kodu ve taslak ayrıştırma', () => {
  assert.equal(adjustPrice(110_00, 10, 0), 100_00);
  assert.equal(adjustPrice(100_00, 0, 15), 115_00);
  assert.equal(shortGroupCode('RMK-12'), 'RMK-12');
  assert.equal(shortGroupCode('RMKFSN-1P-2026').length, 10);
  assert.equal(shortGroupCode('RMKFSN-1P-2026'), shortGroupCode('RMKFSN-1P-2026'));
  assert.equal(parseDraft({ store: 'yok' }, isStore), 'Geçersiz mağaza');
  const d = parseDraft({ store: 'n11', title: 'A', salePrice: 1000.4, images: ['https://a', 5], attributes: { r: { valueId: 'b', text: 'Beyaz', from: 'uydurma' } }, hack: 1 }, isStore);
  assert.ok(typeof d !== 'string');
  assert.equal(d.salePrice, 1000);
  assert.deepEqual(d.images, ['https://a']);
  assert.equal(d.attributes.r!.from, 'elle');
  assert.ok(!('hack' in d));
});

test('Trendyol kaynak ürün ve oluşturma sonucu ayrıştırma', () => {
  const body = {
    content: [
      {
        productMainId: 'PM1',
        brand: { id: 1, name: 'Remaks' },
        category: { id: 917, name: 'Komodin' },
        title: 'Komodin',
        description: '<p>x</p>',
        images: [{ url: 'https://i/1.jpg' }],
        attributes: [{ attributeId: 47, attributeName: 'Renk', attributeValue: 'BEYAZ' }],
        variants: [{ barcode: 'B1', stockCode: 'S1', price: { salePrice: 1999.9, listPrice: 2499.9 }, stock: { quantity: 4 }, vatRate: 10, dimensionalWeight: 0 }],
      },
    ],
  };
  const s = parseTrendyolSource(body, 'B1', 'trendyol')!;
  assert.equal(s.stockCode, 'S1');
  assert.equal(s.salePrice, 199_990);
  assert.equal(s.categoryId, '917');
  assert.deepEqual(s.attributes, [{ id: '47', name: 'Renk', valueId: '', value: 'BEYAZ' }]);
  assert.equal(parseTrendyolSource(body, 'YOK', 'trendyol'), null);

  const d = initialDraft(s, 'trendyol_modaks', null, {}, { sale: 1, list: 1 }, {});
  assert.deepEqual(parseTrendyolCreate({ status: 'IN_PROGRESS', items: [] }, [d]), { done: false, results: [] });
  const r = parseTrendyolCreate({ status: 'COMPLETED', items: [{ requestItem: { product: { barcode: 'B1' } }, status: 'FAILED', failureReasons: ['Kategori özelliği eksik'] }] }, [d]);
  assert.deepEqual(r, { done: true, results: [{ barcode: 'B1', ok: false, message: 'Kategori özelliği eksik' }] });
});

test('Hepsiburada, Pazarama ve ağaç ayrıştırma', () => {
  const groups = parseHbAttributeGroups({
    data: {
      baseAttributes: [{ id: 'merchantSku', name: 'Satıcı Stok Kodu', type: 'string', mandatory: true }],
      attributes: [
        { id: 'renk', name: 'Renk', type: 'enum', mandatory: true },
        { id: 'img', name: 'Paket Görseli', type: 'media', mandatory: false },
      ],
      variantAttributes: [{ id: 'secenek', name: 'Seçenek', type: 'string', mandatory: false }],
    },
  });
  assert.deepEqual(groups.map((g) => [g.id, g.enum, g.varianter]), [['renk', true, false], ['secenek', false, true]]);

  const d = initialDraft(source({ stockCode: 'rmk 1' }), 'hepsiburada', null, {}, { sale: 1, list: 1 }, {});
  assert.equal(parseHbStatus({ data: [] }, [d]).done, false);
  assert.equal(parseHbStatus({ data: [{ merchantSku: 'RMK1', productStatus: 'WAITING' }] }, [d]).done, false);
  assert.deepEqual(parseHbStatus({ data: [{ merchantSku: 'RMK1', productStatus: 'REJECTED', taskDetails: [{ reason: 'Görsel açılmadı' }] }] }, [d]).results[0]!.ok, false);
  assert.equal(parseHbStatus({ data: [{ merchantSku: 'RMK1', productStatus: 'MATCHED' }] }, [d]).results[0]!.ok, true);

  const p = initialDraft(source(), 'pazarama', null, {}, { sale: 1, list: 1 }, {});
  assert.equal(parsePazaramaCreate({ data: { status: 1 } }, [p]).done, false);
  assert.deepEqual(parsePazaramaCreate({ data: { status: 2, failedProducts: [{ productCode: p.barcode, errorReason: 'Marka hatalı' }] } }, [p]).results, [
    { barcode: p.barcode, ok: false, message: 'Marka hatalı' },
  ]);

  assert.deepEqual(flattenTree([{ id: 1, name: 'A', subs: [{ id: 2, name: 'B', subs: [] }, { id: 3, name: 'C' }] }], 'subs'), [
    { id: '2', name: 'B', path: 'A / B' },
    { id: '3', name: 'C', path: 'A / C' },
  ]);
});

const tyListing = (store: Store, key: string, stockCode: string): Listing => ({
  store,
  key,
  stockCode,
  barcode: key,
  title: `Remaks Komodin ${stockCode}`,
  imageUrl: '',
  productUrl: '',
  salePrice: 150_000,
  listPrice: null,
  quantity: 9,
  onSale: true,
  status: 'Satışta',
  vatRate: 10,
  commissionRate: 20,
  locked: false,
  lockReason: '',
  ref: { barcode: key },
});

test('ürün gönderimi (demo): hazırla → eksik varsa reddet → gönder → sonuç', async () => {
  const db = openDb(':memory:');
  saveListings(db, 'trendyol', [tyListing('trendyol', 'B1', 'RMK-1')], 1);
  saveListings(db, 'n11', [tyListing('n11', 'N1', 'RMK-1')], 1);
  let t = 1_000;
  const http: HttpGet = async () => {
    throw new Error('demo modunda ağa çıkılmamalı');
  };
  const svc = createListingService(db, { http, demo: true, stored: {}, now: () => t });

  const src = await svc.source('trendyol', 'B1');
  assert.ok(src.stores.some((s) => s.store === 'koctas' && !s.enabled));
  assert.deepEqual(src.stores.find((s) => s.store === 'n11')!.exists, { barcode: false, stockCode: true, sent: false });

  const [hb, pz] = await svc.prepare('trendyol', 'B1', [{ store: 'hepsiburada' }, { store: 'pazarama' }]);
  assert.equal(hb!.error, undefined);
  assert.equal(hb!.categoryFrom, 'oneri');
  assert.equal(hb!.draft!.categoryPath, 'Mobilya / Yatak Odası / Komodin');
  assert.equal(hb!.draft!.attributes['47']!.valueId, '700', 'Renk: Beyaz listeden');
  assert.equal(hb!.draft!.attributes['1']!.from, 'marka');
  assert.ok(hb!.issues!.some((i) => i.field === 'attr:200'), 'Menşei zorunlu ve kaynakta yok');
  assert.ok(pz!.issues!.some((i) => i.field === 'desi'));

  const bad = await svc.submit('trendyol', 'B1', [hb!.draft], 'Deneme');
  assert.ok('error' in bad && bad.problems?.[0]?.store === 'hepsiburada');

  const fixed = { ...hb!.draft!, attributes: { ...hb!.draft!.attributes, '200': { valueId: '900', text: 'TR', from: 'elle' as const } } };
  const ok = await svc.submit('trendyol', 'B1', [fixed], 'Deneme');
  assert.ok('ids' in ok, JSON.stringify(ok));
  await svc.kick();
  t += 10_000;
  await svc.kick();
  const rows = svc.uploads();
  assert.equal(rows[0]!.status, 'basarili');
  assert.equal(rows[0]!.store, 'hepsiburada');

  // Seçimler hatırlanır: kategori ve elle seçilen Menşei sonraki üründe gelir.
  const again = await svc.prepare('trendyol', 'B1', [{ store: 'hepsiburada' }]);
  assert.equal(again[0]!.categoryFrom, 'hatirlandi');
  assert.deepEqual(again[0]!.draft!.attributes['200'], { valueId: '900', text: 'TR', from: 'hatirlandi' });
  // Aynı ürün aynı mağazaya ikinci kez gönderilmez; seçim ekranında da işaretlenir.
  assert.equal((await svc.source('trendyol', 'B1')).stores.find((s) => s.store === 'hepsiburada')!.exists.sent, true);
  const twice = await svc.submit('trendyol', 'B1', [again[0]!.draft], 'Deneme');
  assert.ok('error' in twice && twice.problems?.[0]?.issues.some((i) => i.message.includes('daha önce')));
});
