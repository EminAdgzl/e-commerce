import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCatalog } from './catalog.ts';
import { openDb } from './db.ts';
import type { Adapter, BuyboxCompetitor, Listing, Store } from './domain.ts';
import { computeTarget, runRules, saveRules, setAutoEnabled, type CompetitionRule } from './repricer.ts';
import { saveBuybox, saveListings } from './sync.ts';

const rule = (over: Partial<CompetitionRule> = {}): CompetitionRule => ({
  store: 'hepsiburada',
  key: 'A',
  enabled: true,
  minPrice: 90000,
  maxPrice: 150000,
  step: 100,
  target: 'alti',
  useBuybox: true,
  minRating: null,
  excluded: [],
  updatedAt: 0,
  updatedBy: 't',
  lastRunAt: null,
  lastResult: '',
  ...over,
});
const c = (rank: number, merchant: string, price: number, rating = 9, isUs = false): BuyboxCompetitor => ({ rank, merchant, price, dispatchDays: 1, rating, isUs });
const bb = (rank: number, buyboxPrice: number, competitors: BuyboxCompetitor[] = [], hasMultiple: boolean | null = true) => ({ rank, buyboxPrice, hasMultiple, competitors });

test('buybox başkasında: buybox fiyatının basamak kadar altı; eşit ve üstü seçenekleri', () => {
  const comp = [c(1, 'Rakip', 100000), c(2, 'Biz', 105000, 9.5, true)];
  assert.equal(computeTarget(rule(), 105000, bb(2, 100000, comp)).price, 99900);
  assert.equal(computeTarget(rule({ target: 'esit' }), 105000, bb(2, 100000, comp)).price, 100000);
  assert.equal(computeTarget(rule({ target: 'ustu' }), 105000, bb(2, 100000, comp)).price, 100100);
});

test('taban ve tavan aşılmaz; tabana takılınca sebebi yazar', () => {
  const r = computeTarget(rule({ minPrice: 99950 }), 105000, bb(2, 100000, [c(1, 'Rakip', 100000), c(2, 'Biz', 105000, 9, true)]));
  assert.equal(r.price, 99950);
  assert.equal(r.clamped, 'taban');
  assert.match(r.reason, /taban/);
  assert.equal(computeTarget(rule({ maxPrice: 120000 }), 110000, bb(1, 110000, [c(1, 'Biz', 110000, 9, true), c(2, 'Rakip', 200000)])).price, 120000);
});

test('buybox bizde: ikinci satıcının basamak altına çıkar (kâr artırma); rakip yoksa tavana', () => {
  const comp = [c(1, 'Biz', 100000, 9, true), c(2, 'Rakip', 130000)];
  assert.equal(computeTarget(rule(), 100000, bb(1, 100000, comp)).price, 129900);
  const alone = computeTarget(rule(), 100000, bb(1, 100000, [c(1, 'Biz', 100000, 9, true)], false));
  assert.equal(alone.price, 150000);
  assert.match(alone.reason, /tavan/);
  assert.equal(computeTarget(rule({ maxPrice: null }), 100000, bb(1, 100000, [c(1, 'Biz', 100000, 9, true)], false)).price, null);
});

test('düşük puanlı ve hariç tutulan rakipler hesaba katılmaz', () => {
  const comp = [c(1, 'Ucuzcu', 95000, 6.5), c(2, 'Kara Liste', 97000, 9.8), c(3, 'Rakip', 100000, 9.2), c(4, 'Biz', 105000, 9.5, true)];
  const r = computeTarget(rule({ minRating: 8, excluded: ['kara liste'] }), 105000, bb(4, 95000, comp));
  assert.equal(r.reference, 100000);
  assert.equal(r.price, 99900);
});

test('Trendyol: rakip listesi yok; buybox başkasındaysa buybox fiyatı, bizdeyse fiyat korunur', () => {
  assert.equal(computeTarget(rule({ store: 'trendyol' }), 105000, bb(2, 100000, [])).price, 99900);
  const own = computeTarget(rule({ store: 'trendyol' }), 100000, bb(1, 100000, [], true));
  assert.equal(own.price, null);
  assert.match(own.reason, /bilinmiyor/);
  assert.equal(computeTarget(rule({ store: 'trendyol' }), 100000, bb(1, 100000, [], false)).price, 150000, 'tek satıcı: tavana');
});

test('buybox kaybedilirken fiyat zaten düşükse yükseltilmez (canlı vaka: 589,90 → 594,25 gönderilmişti)', () => {
  const r = rule({ store: 'trendyol_modaks', minPrice: 56500, maxPrice: null, step: 490 });
  const res = computeTarget(r, 58990, bb(2, 59915, []));
  assert.equal(res.price, null);
  assert.match(res.reason, /yükseltilmez/);
  // "Üstünde kal" kuralı ve taban koruması yine yükseltebilir.
  assert.equal(computeTarget({ ...r, target: 'ustu' }, 58990, bb(2, 59915, [])).price, 60405);
  assert.equal(computeTarget({ ...r, minPrice: 60000 }, 58990, bb(2, 59915, [])).price, 60000);
});

test('fiyat zaten hedefteyse değişiklik yok; kural kapalıysa çalışmaz', () => {
  assert.equal(computeTarget(rule(), 99900, bb(2, 100000, [c(1, 'Rakip', 100000), c(2, 'Biz', 99900, 9, true)])).price, null);
  assert.equal(computeTarget(rule({ enabled: false }), 105000, bb(2, 100000, [])).price, null);
});

// ---------------- Çalıştırma ----------------

const listing = (store: Store, key: string, sale: number): Listing => ({
  store,
  key,
  stockCode: key,
  barcode: key,
  title: key,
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
  ref: { hepsiburadaSku: key, merchantSku: key },
});

const adapter = (store: Store): Adapter => ({
  store,
  isConfigured: () => true,
  testConnection: async () => {},
  fetchListings: async () => [],
  submitPrices: async () => ({ batchId: 'x' }),
});

test('otomatik: anahtar kapalıyken yalnızca hedef yazılır; açıkken iş oluşturulur; %50 üstü gönderilmez', () => {
  const db = openDb(':memory:');
  saveListings(db, 'hepsiburada', [listing('hepsiburada', 'A', 105000), listing('hepsiburada', 'B', 100000), listing('hepsiburada', 'N', 50000)], 1);
  saveBuybox(
    db,
    'hepsiburada',
    [
      { key: 'A', rank: 2, buyboxPrice: 100000, sellerCount: 2, hasMultipleSellers: true, competitors: [c(1, 'Rakip', 100000), c(2, 'Biz', 105000, 9, true)] },
      { key: 'B', rank: 1, buyboxPrice: 100000, sellerCount: 1, hasMultipleSellers: false, competitors: [c(1, 'Biz', 100000, 9, true)] },
    ],
    2,
  );
  assert.equal(typeof saveRules(db, { items: [{ store: 'trendyol', key: 'A' }], minPrice: 900, step: 1 }, 'u', 3), 'string', 'buybox vermeyen ya da olmayan ilana kural kurulmaz');
  const saved = saveRules(db, { items: [{ store: 'hepsiburada', key: 'A' }, { store: 'hepsiburada', key: 'B' }], minPrice: '900', maxPrice: '1.600', step: '1,00', target: 'alti', useBuybox: true }, 'u', 3);
  assert.deepEqual(saved, { saved: 2, stores: ['hepsiburada'] });
  const adapters = new Map<Store, Adapter>([['hepsiburada', adapter('hepsiburada')]]);

  let s = runRules(db, 'hepsiburada', adapters, 4);
  assert.equal(s.sent, 0, 'genel anahtar kapalı');
  const rows = buildCatalog(db).flatMap((r) => r.listings);
  assert.match(rows.find((l) => l.key === 'A')!.rule!.lastResult, /kapalı; hedef 999,00 TL/);

  setAutoEnabled(db, true, 'u', 5);
  s = runRules(db, 'hepsiburada', adapters, 6);
  // A: 999,00 TL (buybox 1000 − 1). B: tek satıcı, tavan 1.600 TL ama %60 artış → otomatik sınırı aşar, gönderilmez.
  assert.equal(s.sent, 1);
  const items = db.prepare('SELECT listing_key, new_sale, status FROM price_job_items').all() as Array<{ listing_key: string; new_sale: number }>;
  assert.deepEqual(items.map((i) => [i.listing_key, i.new_sale]), [['A', 99900]]);
  assert.equal((db.prepare('SELECT created_by FROM price_jobs').get() as { created_by: string }).created_by, 'Otomatik rekabet');
  const b = db.prepare("SELECT last_result FROM competition_rules WHERE listing_key = 'B'").get() as { last_result: string };
  assert.match(b.last_result, /otomatik sınır %50/);

  // Aynı ilan için gönderim sürerken ikinci çalıştırma yeni iş açmaz.
  assert.equal(runRules(db, 'hepsiburada', adapters, 7).sent, 0);
});
