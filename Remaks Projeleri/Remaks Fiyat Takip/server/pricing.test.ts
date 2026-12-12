import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCatalog, buildCompetition, saveProduct, saveSkuMap, saveSkuMapMany } from './catalog.ts';
import { openDb } from './db.ts';
import type { Adapter, Listing, PriceChange, Store } from './domain.ts';
import { PermanentError } from './http-client.ts';
import { createJob, createJobRunner, parseRequests, preview } from './pricing.ts';
import { saveBuybox, saveListings } from './sync.ts';

const listing = (store: Store, key: string, stockCode: string, sale: number, extra: Partial<Listing> = {}): Listing => ({
  store,
  key,
  stockCode,
  barcode: key,
  title: `Ürün ${stockCode}`,
  imageUrl: '',
  productUrl: '',
  salePrice: sale,
  listPrice: null,
  quantity: 5,
  onSale: true,
  status: 'Satışta',
  vatRate: 10,
  commissionRate: 20,
  locked: false,
  lockReason: '',
  ref: { barcode: key },
  ...extra,
});

function fakeAdapter(store: Store, behaviour: { reject?: boolean; network?: boolean } = {}) {
  const sent: PriceChange[][] = [];
  const adapter: Adapter = {
    store,
    isConfigured: () => true,
    testConnection: async () => {},
    fetchListings: async () => [],
    submitPrices: async (changes) => {
      if (behaviour.network) throw new Error('bağlantı koptu');
      if (behaviour.reject) throw new PermanentError('reddetti');
      sent.push(changes);
      return { batchId: `b${sent.length}` };
    },
    checkBatch: async (_id, changes) => ({ done: true, results: changes.map((c) => ({ key: c.key, ok: c.newSale !== 12345, message: c.newSale === 12345 ? 'hayır' : '' })) }),
  };
  return { adapter, sent };
}

function setup() {
  const db = openDb(':memory:');
  saveListings(db, 'trendyol', [listing('trendyol', 'T1', 'rmk-1', 100000, { listPrice: 120000, ref: { barcode: 'T1', listPriceRaw: 120000 } }), listing('trendyol', 'T2', 'RMK-2', 50000)], 1);
  saveListings(db, 'hepsiburada', [listing('hepsiburada', 'HB1', 'RMK-1', 112000), listing('hepsiburada', 'HB9', 'RMK-9', 9000, { locked: true, lockReason: 'Fiyat aralığı' })], 1);
  saveListings(db, 'pttavm', [listing('pttavm', 'P1', 'RMK-1', 105000, { ref: { barcode: 'P1', iskonto: 5 } })], 1);
  saveListings(db, 'n11', [listing('n11', 'N1', 'RMK-1', 99000)], 1);
  return db;
}

test('aynı stok kodu (büyük/küçük harf fark etmez) tek satırda toplanır; fiyat farkı işaretlenir', () => {
  const db = setup();
  const rows = buildCatalog(db);
  const r = rows.find((x) => x.sku === 'RMK-1')!;
  assert.equal(r.listings.length, 4);
  assert.equal(r.minSale, 99000);
  assert.equal(r.maxSale, 112000);
  assert.ok(r.flags.includes('fiyat-farki'));
  assert.equal(r.listings.find((l) => l.store === 'pttavm')!.writeBlock?.includes('iskonto'), true);
  assert.equal(r.listings.find((l) => l.store === 'n11')!.canWrite, true);
});

test('eşleme: yanlış yazılmış kod ana koda bağlanınca aynı satıra geçer', () => {
  const db = setup();
  assert.equal(saveSkuMap(db, { store: 'trendyol', stockCode: 'RMK-2', masterSku: 'rmk-1' }, 2), null);
  const r = buildCatalog(db).find((x) => x.sku === 'RMK-1')!;
  assert.equal(r.listings.filter((l) => l.store === 'trendyol').length, 2);
});

test('toplu eşleme: ürünün bütün ilanları tek seferde taşınır; biri geçersizse hiçbiri kaydedilmez', () => {
  const db = setup();
  saveListings(db, 'n11', [listing('n11', 'N1', 'RMK-1', 99000), listing('n11', 'N9', 'RMK-9', 9100)], 2);
  const before = buildCatalog(db);
  assert.equal(before.find((x) => x.sku === 'RMK-9')!.listings.length, 2);
  const bad = saveSkuMapMany(db, { items: [{ store: 'hepsiburada', stockCode: 'RMK-9', masterSku: 'RMK-1' }, { store: 'yok', stockCode: 'RMK-9', masterSku: 'RMK-1' }] }, 2);
  assert.equal(bad, 'Geçersiz mağaza');
  assert.equal(buildCatalog(db).find((x) => x.sku === 'RMK-9')!.listings.length, 2, 'geri alındı');
  const ok = saveSkuMapMany(db, { items: [{ store: 'hepsiburada', stockCode: 'RMK-9', masterSku: 'RMK-1' }, { store: 'n11', stockCode: 'RMK-9', masterSku: 'RMK-1' }] }, 3);
  assert.equal(ok, null);
  const after = buildCatalog(db);
  assert.ok(!after.some((x) => x.sku === 'RMK-9'));
  assert.equal(after.find((x) => x.sku === 'RMK-1')!.listings.length, 6);
  assert.equal(saveSkuMapMany(db, { items: [] }, 4), 'Bağlanacak ilan yok');
});

test('alt tireli ek kodlar (_1, _2) ana koda otomatik bağlanır; "Ayır" ile ayrı tutulur, eşleme silinince geri döner', () => {
  const db = setup();
  saveListings(db, 'trendyol', [listing('trendyol', 'T1', 'rmk-1', 100000), listing('trendyol', 'T3', 'RMK-1_1', 101000), listing('trendyol', 'T4', 'RMK-1_2', 102000), listing('trendyol', 'T5', 'RMK-1_X', 1)], 2);
  const card = () => buildCatalog(db).find((x) => x.sku === 'RMK-1')!;
  assert.deepEqual(card().listings.filter((l) => l.store === 'trendyol').map((l) => l.key).sort(), ['T1', 'T3', 'T4']);
  assert.ok(buildCatalog(db).some((x) => x.sku === 'RMK-1_X'), 'yalnızca rakamlı ek atılır');
  // Ayır: kendi koduna eşlenir, ayrı kart olur.
  assert.equal(saveSkuMap(db, { store: 'trendyol', stockCode: 'RMK-1_1', masterSku: 'RMK-1_1' }, 3), null);
  assert.ok(!card().listings.some((l) => l.key === 'T3'));
  assert.equal(buildCatalog(db).find((x) => x.sku === 'RMK-1_1')?.listings.length, 1);
  // Eşleme silinince yine ana koda döner.
  assert.equal(saveSkuMap(db, { store: 'trendyol', stockCode: 'RMK-1_1', masterSku: '' }, 4), null);
  assert.ok(card().listings.some((l) => l.key === 'T3'));
});

test('önizleme: taban, kilit, iskonto, izleme-only ve değişiklik yok engelleri; liste fiyatı korunur', () => {
  const db = setup();
  // 950 TL'nin %20 komisyon sonrası 760 TL'si 800 TL maliyetin altında kalır.
  saveProduct(db, { sku: 'RMK-1', cost: 800, minPrice: 900, maxPrice: 2000 }, 'test', 1);
  const adapters = new Map<Store, Adapter>([
    ['trendyol', fakeAdapter('trendyol').adapter],
    ['hepsiburada', fakeAdapter('hepsiburada').adapter],
    ['pttavm', fakeAdapter('pttavm').adapter],
  ]);
  const rows = preview(
    db,
    [
      { store: 'trendyol', key: 'T1', newSale: 95000, newList: null, newQty: null },
      { store: 'trendyol', key: 'T2', newSale: 50000, newList: null, newQty: null },
      { store: 'hepsiburada', key: 'HB1', newSale: 80000, newList: null, newQty: null },
      { store: 'hepsiburada', key: 'HB9', newSale: 9500, newList: null, newQty: null },
      { store: 'pttavm', key: 'P1', newSale: 100000, newList: null, newQty: null },
      { store: 'n11', key: 'N1', newSale: 100000, newList: null, newQty: null },
    ],
    adapters,
  );
  const [t1, t2, hb1, hb9, p1, n1] = rows;
  assert.equal(t1!.block, null);
  assert.equal(t1!.newList, 120000, 'mevcut liste fiyatı korunur');
  assert.ok(t1!.warnings.some((w) => w.includes('maliyetin')), 'komisyon sonrası zarar uyarısı');
  assert.equal(t2!.block, 'Fiyat zaten bu');
  assert.match(hb1!.block!, /Taban/);
  assert.match(hb9!.block!, /kilitli/);
  assert.match(p1!.block!, /iskonto/);
  assert.match(n1!.block!, /API bağlantısı yok/, 'bağdaştırıcısı olmayan mağazaya gönderilmez');
});

test('iş: engelli satır ya da onaysız büyük değişiklik iş oluşturmaz', () => {
  const db = setup();
  const adapters = new Map<Store, Adapter>([['trendyol', fakeAdapter('trendyol').adapter]]);
  const big = preview(db, [{ store: 'trendyol', key: 'T2', newSale: 90000, newList: null, newQty: null }], adapters);
  assert.equal(big[0]!.big, true);
  assert.deepEqual(createJob(db, big, 'u', false, '', 2), { error: 'Büyük değişiklikler için onay kutusunu işaretleyin' });
  assert.ok('jobId' in createJob(db, big, 'u', true, '', 2));
  // Aynı ilan için gönderim sürerken ikinci istek engellenir.
  assert.match(preview(db, [{ store: 'trendyol', key: 'T2', newSale: 60000, newList: null, newQty: null }], adapters)[0]!.block!, /bekleniyor/);
});

test('gönderim: kabul, ret, bağlantı kopması ve sonraki çekimde doğrulama', async () => {
  const db = setup();
  const ok = fakeAdapter('trendyol');
  const bad = fakeAdapter('hepsiburada', { reject: true });
  const lost = fakeAdapter('n11', { network: true });
  const adapters = new Map<Store, Adapter>([['trendyol', ok.adapter], ['hepsiburada', bad.adapter], ['n11', lost.adapter]]);
  const accepted: Store[][] = [];
  const runner = createJobRunner(db, adapters, (s) => accepted.push(s), { now: () => 1000 });
  const rows = preview(db, [{ store: 'trendyol', key: 'T1', newSale: 98000, newList: null, newQty: null }, { store: 'trendyol', key: 'T2', newSale: 12345, newList: null, newQty: null }], adapters);
  const job = createJob(db, rows, 'u', true, '', 1000) as { jobId: number };
  // Engelleri atlamak için doğrudan kalem ekle: biri reddedilen mağazada, biri bağlantısı kopan.
  db.prepare("INSERT INTO price_job_items (job_id, store, listing_key, stock_code, title, new_sale, status, updated_at, change_ref) VALUES (?, 'hepsiburada', 'HB1', 'RMK-1', '', 111000, 'gonderilmedi', 1, '{\"ref\":{},\"barcode\":\"\"}')").run(job.jobId);
  db.prepare("INSERT INTO price_job_items (job_id, store, listing_key, stock_code, title, new_sale, status, updated_at, change_ref) VALUES (?, 'n11', 'N1', 'RMK-1', '', 98000, 'gonderilmedi', 1, '{\"ref\":{},\"barcode\":\"\"}')").run(job.jobId);
  await runner.kick();
  const status = () => Object.fromEntries((db.prepare('SELECT listing_key, status FROM price_job_items').all() as Array<{ listing_key: string; status: string }>).map((r) => [r.listing_key, r.status]));
  assert.deepEqual(status(), { T1: 'basarili', T2: 'hata', HB1: 'hata', N1: 'belirsiz' });
  assert.equal(ok.sent.length, 1, 'mağaza başına tek istek');
  assert.deepEqual(accepted, [['trendyol']]);
  assert.equal((db.prepare('SELECT status FROM price_jobs').get() as { status: string }).status, 'kismi');
  // Kabul edilen fiyat çekimde görünür → doğrulandı.
  saveListings(db, 'trendyol', [listing('trendyol', 'T1', 'rmk-1', 98000), listing('trendyol', 'T2', 'RMK-2', 50000)], 2000);
  assert.equal(status().T1, 'dogrulandi');
});

test('rekabet: buybox kaybında öneri buybox fiyatının 1 TL altı, taban fiyatın altına inmez', () => {
  const db = setup();
  saveBuybox(db, 'trendyol', [{ key: 'T1', rank: 2, buyboxPrice: 95000, sellerCount: null, hasMultipleSellers: true, competitors: [] }], 5);
  let row = buildCompetition(buildCatalog(db)).find((r) => r.key === 'T1')!;
  assert.equal(row.kind, 'kayip');
  assert.equal(row.suggestion, 94900);
  saveProduct(db, { sku: 'RMK-1', minPrice: 960 }, 'test', 6);
  row = buildCompetition(buildCatalog(db)).find((r) => r.key === 'T1')!;
  assert.equal(row.suggestion, null);
  assert.match(row.suggestionNote, /taban/);
});

test('istek doğrulama', () => {
  assert.equal(typeof parseRequests({ changes: [] }), 'string');
  assert.equal(typeof parseRequests({ changes: [{ store: 'trendyol', key: 'A', newSale: 10.5 }] }), 'string', 'kuruş tam sayı olmalı');
  assert.equal(typeof parseRequests({ changes: [{ store: 'x', key: 'A', newSale: 100 }] }), 'string');
  assert.equal(typeof parseRequests({ changes: [{ store: 'trendyol', key: 'A', newSale: 100 }, { store: 'trendyol', key: 'A', newSale: 200 }] }), 'string', 'aynı ilan iki kez');
  assert.ok(Array.isArray(parseRequests({ changes: [{ store: 'trendyol', key: 'A', newSale: 100, newList: null }] })));
});

test('sonucu belirsiz kalan gönderim, yeni fiyat çekimde görülünce doğrulanır ve iş durumu düzelir', () => {
  const db = setup();
  db.prepare("INSERT INTO price_jobs (id, created_at, created_by, status) VALUES (9, 1, 'u', 'basarisiz')").run();
  db.prepare("INSERT INTO price_job_items (job_id, store, listing_key, stock_code, title, new_sale, status, sent_at, updated_at, change_ref) VALUES (9, 'trendyol', 'T2', 'RMK-2', '', 45000, 'belirsiz', 1500, 1500, '{}')").run();
  saveListings(db, 'trendyol', [listing('trendyol', 'T1', 'rmk-1', 100000), listing('trendyol', 'T2', 'RMK-2', 45000)], 3000);
  assert.equal((db.prepare('SELECT status FROM price_job_items WHERE job_id = 9').get() as { status: string }).status, 'dogrulandi');
  assert.equal((db.prepare('SELECT status FROM price_jobs WHERE id = 9').get() as { status: string }).status, 'tamamlandi');
});

test('stok: önizleme kuralları, fiyat+stok ayrı kalemler, ayrı istek ve doğrulama', async () => {
  const db = setup();
  saveListings(db, 'idefix', [listing('idefix', 'I1', 'RMK-1', 101000, { ref: { barcode: 'I1', comparePrice: 130000 } })], 1);
  saveListings(db, 'pttavm', [listing('pttavm', 'P2', 'RMK-2', 50000, { ref: { barcode: 'P2', hasVariants: true } })], 1);
  const stockSent: Array<{ store: Store; changes: import('./domain.ts').StockChange[] }> = [];
  const withStock = (store: Store) => {
    const f = fakeAdapter(store);
    f.adapter.submitStock = async (changes) => {
      stockSent.push({ store, changes });
      return { batchId: `s${stockSent.length}` };
    };
    f.adapter.checkStockBatch = async (_id, changes) => ({ done: true, results: changes.map((c) => ({ key: c.key, ok: true, message: '' })) });
    return f;
  };
  const ty = withStock('trendyol');
  const adapters = new Map<Store, Adapter>([['trendyol', ty.adapter], ['pttavm', withStock('pttavm').adapter], ['idefix', withStock('idefix').adapter]]);
  const rows = preview(
    db,
    [
      { store: 'trendyol', key: 'T1', newSale: 98000, newList: null, newQty: 40 },
      { store: 'trendyol', key: 'T2', newSale: null, newList: null, newQty: 5 },
      { store: 'pttavm', key: 'P1', newSale: null, newList: null, newQty: 3 },
      { store: 'pttavm', key: 'P2', newSale: null, newList: null, newQty: 3 },
      { store: 'idefix', key: 'I1', newSale: null, newList: null, newQty: 0 },
    ],
    adapters,
  );
  const [t1, t2, p1, p2, i1] = rows;
  assert.equal(t1!.block, null);
  assert.equal(t1!.newQty, 40);
  assert.equal(t2!.block, 'Stok zaten bu');
  assert.match(p1!.block!, /iskonto/);
  assert.match(p2!.block!, /varyant/);
  assert.equal(i1!.block, null);
  assert.ok(i1!.warnings.some((w) => w.includes('satışa kapanır')));
  // Fiyat aynı, stok farklı: yalnızca stok gider.
  const sameprice = preview(db, [{ store: 'trendyol', key: 'T2', newSale: 50000, newList: null, newQty: 9 }], adapters)[0]!;
  assert.equal(sameprice.block, null);
  assert.equal(sameprice.newSale, null);
  assert.equal(sameprice.newQty, 9);
  assert.match(preview(db, [{ store: 'trendyol', key: 'T2', newSale: null, newList: null, newQty: 25000 }], adapters)[0]!.block!, /en fazla/);

  const job = createJob(db, [t1!, i1!, sameprice], 'u', true, '', 1000) as { jobId: number };
  const items = db.prepare('SELECT listing_key, kind, new_qty, new_sale FROM price_job_items WHERE job_id = ? ORDER BY id').all(job.jobId);
  assert.deepEqual(
    items.map((i) => ({ ...i })),
    [
      { listing_key: 'T1', kind: 'fiyat', new_qty: null, new_sale: 98000 },
      { listing_key: 'T1', kind: 'stok', new_qty: 40, new_sale: 98000 },
      { listing_key: 'I1', kind: 'stok', new_qty: 0, new_sale: 101000 },
      { listing_key: 'T2', kind: 'stok', new_qty: 9, new_sale: 50000 },
    ],
  );
  // Gönderim sürerken aynı ilana yeni stok engellenir, fiyat engellenmez.
  assert.match(preview(db, [{ store: 'trendyol', key: 'T1', newSale: null, newList: null, newQty: 41 }], adapters)[0]!.block!, /stok gönderiminin/);

  const runner = createJobRunner(db, adapters, () => {}, { now: () => 1000 });
  await runner.kick();
  assert.equal(ty.sent.length, 1, 'fiyat ayrı istek');
  const tyStock = stockSent.find((s) => s.store === 'trendyol')!;
  assert.deepEqual(tyStock.changes.map((c) => [c.key, c.newQty]), [['T1', 40], ['T2', 9]]);
  const idx = stockSent.find((s) => s.store === 'idefix')!;
  assert.deepEqual(idx.changes[0]!.priceHint, { sale: 101000, list: 130000 }, 'İdefix stokla mevcut fiyatı da alır');
  assert.equal((db.prepare('SELECT status FROM price_jobs').get() as { status: string }).status, 'tamamlandi');
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM price_history WHERE source = 'panel'").get() as { n: number }).n, 1, 'stok fiyat geçmişine yazılmaz');

  // Çekimde stok görünür → doğrulandı; farklıysa (satış olmuş olabilir) başarılı kalır.
  saveListings(db, 'trendyol', [listing('trendyol', 'T1', 'rmk-1', 98000, { quantity: 40 }), listing('trendyol', 'T2', 'RMK-2', 50000, { quantity: 8 })], 2000);
  const st = Object.fromEntries((db.prepare("SELECT listing_key, status FROM price_job_items WHERE kind = 'stok'").all() as Array<{ listing_key: string; status: string }>).map((r) => [r.listing_key, r.status]));
  assert.equal(st.T1, 'dogrulandi');
  assert.equal(st.T2, 'basarili');
});

test('istek doğrulama: stok', () => {
  assert.ok(Array.isArray(parseRequests({ changes: [{ store: 'trendyol', key: 'A', newQty: 0 }] })), 'yalnız stok');
  assert.equal(typeof parseRequests({ changes: [{ store: 'trendyol', key: 'A', newQty: -1 }] }), 'string');
  assert.equal(typeof parseRequests({ changes: [{ store: 'trendyol', key: 'A', newQty: 2.5 }] }), 'string');
  assert.equal(typeof parseRequests({ changes: [{ store: 'trendyol', key: 'A' }] }), 'string', 'değişiklik yok');
});
