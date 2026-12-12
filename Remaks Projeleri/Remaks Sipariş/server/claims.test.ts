import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHepsiburadaClaim, createHepsiburadaAdapter } from './adapters/hepsiburada.ts';
import { createTrendyolAdapter, parseTrendyolClaim } from './adapters/trendyol.ts';
import {
  claimSummary,
  closeMissingOpen,
  listClaims,
  logClaimAction,
  markClaimDecision,
  recentClaimAction,
  upsertClaims,
  type Claim,
} from './claims.ts';
import { openDb } from './db.ts';
import type { HttpGet } from './http-client.ts';

const NOW = Date.parse('2026-11-11T12:00:00+03:00');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const claim = (itemId: string, overrides: Partial<Claim> = {}): Claim => ({
  marketplace: 'trendyol',
  claimId: 'C1',
  itemId,
  orderNumber: '100',
  stockCode: 'RMK-1',
  productName: 'Masa',
  customerName: 'Ali Veli',
  quantity: 1,
  claimType: '',
  reason: 'Kusurlu ürün gönderildi',
  customerNote: '',
  status: 'BEKLIYOR',
  rawStatus: 'WaitingInAction',
  claimDate: NOW - DAY,
  deadlineAt: NOW + 30 * HOUR,
  images: [],
  cargoCompany: '',
  cargoCode: '',
  cargoTrackingUrl: '',
  amountKurus: 10000,
  lastModifiedAt: NOW - HOUR,
  ...overrides,
});

const trendyolRaw = {
  id: 'claim-uuid',
  orderNumber: '10838',
  customerFirstName: 'Ayşe',
  customerLastName: 'Yılmaz',
  claimDate: NOW - 2 * DAY,
  cargoTrackingNumber: 7330029,
  cargoProviderName: 'Trendyol Express',
  cargoTrackingLink: 'https://kargotakip.example/7330029',
  lastModifiedDate: NOW - HOUR,
  items: [
    {
      orderLine: { productName: 'Sehpa', barcode: '869', merchantSku: 'RMKDEM-12', price: 1499.9 },
      claimItems: [
        {
          id: 'item-1',
          customerClaimItemReason: { name: 'Kusurlu ürün gönderildi' },
          claimItemStatus: { name: 'WaitingInAction' },
          customerNote: 'Ayağı kırık',
          autoApproveDate: NOW + 40 * HOUR,
        },
        { id: 'item-2', customerClaimItemReason: { name: 'Kusurlu ürün gönderildi' }, claimItemStatus: { name: 'Accepted' }, autoApproveDate: NOW },
      ],
    },
  ],
};

test('Trendyol iade: her adet ayrı kalem, durum çevrilir, süre yalnızca bekleyende tutulur', () => {
  const { claims, skipped } = parseTrendyolClaim(trendyolRaw);
  assert.equal(skipped, 0);
  assert.equal(claims.length, 2);
  const [waiting, accepted] = claims;
  assert.equal(waiting!.claimId, 'claim-uuid');
  assert.equal(waiting!.stockCode, 'RMKDEM-12');
  assert.equal(waiting!.status, 'BEKLIYOR');
  assert.equal(waiting!.deadlineAt, NOW + 40 * HOUR);
  assert.equal(waiting!.customerNote, 'Ayağı kırık');
  assert.equal(waiting!.amountKurus, 149990);
  assert.equal(waiting!.cargoCode, '7330029');
  assert.equal(accepted!.status, 'KABUL');
  assert.equal(accepted!.deadlineAt, null);
  assert.equal(parseTrendyolClaim({ id: 'x', items: [{ claimItems: [{ id: 'y' }] }] }).skipped, 1);
  const coded = structuredClone(trendyolRaw);
  coded.items[0]!.claimItems[0]!.customerNote = 'ba78c87a';
  assert.equal(parseTrendyolClaim(coded).claims[0]!.customerNote, '');
});

test('Hepsiburada iade: müşteri fotoğrafları, son tarih, değişim talebi ayrı tip', () => {
  const raw = {
    number: '680117125',
    status: 'AwaitingAction',
    claimType: 'MissingPart',
    quantity: 2,
    explanation: 'Vida eksik',
    orderNumber: '4000123',
    customerName: 'Mehmet K',
    claimDate: '2026-11-10T08:00:00Z',
    AwaitingActionExpireDate: '2026-11-16T10:39:52.532Z',
    MerchantSku: 'RMKM-5',
    Reason: '',
    totalPriceAmount: 1798,
    Reports: [{ ImageUrl: 'https://images.hepsiburada.net/a.jpeg', ReportedBy: 'Customer' }, { ImageUrl: 'javascript:alert(1)' }],
    RequestedProduct: null,
  };
  const c = parseHepsiburadaClaim(raw)!;
  assert.equal(c.claimId, '680117125');
  assert.equal(c.itemId, '680117125');
  assert.equal(c.status, 'BEKLIYOR');
  assert.equal(c.quantity, 2);
  assert.equal(c.deadlineAt, Date.parse('2026-11-16T10:39:52.532Z'));
  assert.deepEqual(c.images, ['https://images.hepsiburada.net/a.jpeg']);
  assert.equal(c.amountKurus, 179800);
  assert.equal(c.stockCode, 'RMKM-5');
  assert.equal(parseHepsiburadaClaim({ ...raw, RequestedProduct: { sku: 'X' } })!.claimType, 'Exchange');
  assert.equal(parseHepsiburadaClaim({ ...raw, status: 'Refunded' })!.status, 'KABUL');
  assert.equal(parseHepsiburadaClaim({ ...raw, status: 'Refunded' })!.deadlineAt, null);
});

test('iade kaydı: açık listede olmayan açık talep kapanır, özet talep sayar, liste bekleyeni öne alır', () => {
  const db = openDb(':memory:');
  upsertClaims(db, [claim('a'), claim('b'), claim('c', { claimId: 'C2', deadlineAt: NOW + 2 * HOUR })], NOW - HOUR);
  assert.deepEqual(claimSummary(db, NOW), { waiting: 2, urgent: 1, newestAt: NOW - HOUR });

  // Sonraki tam çekimde C1 görünmedi: sonuçlanmış.
  upsertClaims(db, [claim('c', { claimId: 'C2', deadlineAt: NOW + 2 * HOUR })], NOW);
  assert.equal(closeMissingOpen(db, 'trendyol', NOW), 2);
  const rows = listClaims(db, NOW);
  assert.equal(rows[0]!.itemId, 'c');
  assert.equal(rows.find((r) => r.itemId === 'a')!.status, 'KAPANDI');
  assert.equal(claimSummary(db, NOW).waiting, 1);

  // Ürün adı olmayan talep, aynı stok kodlu siparişten adını alır.
  db.prepare(`INSERT INTO order_lines (marketplace, package_id, line_id, order_number, raw_stock_code, product_name, quantity,
    raw_status, panel_status, first_seen_at, last_seen_at) VALUES ('hepsiburada', 'p', 'l', '1', 'RMKM-5', 'Kitaplık', 1, 'Open', 'ONAY_BEKLIYOR', 0, 0)`).run();
  upsertClaims(db, [claim('h1', { marketplace: 'hepsiburada', claimId: 'h1', stockCode: 'RMKM-5', productName: '' })], NOW);
  assert.equal(listClaims(db, NOW).find((r) => r.itemId === 'h1')!.productName, 'Kitaplık');
});

test('iade işlemi kaydı: aynı kaleme tekrar gönderim engellenir, hatalı deneme engellemez', () => {
  const db = openDb(':memory:');
  upsertClaims(db, [claim('a'), claim('b')], NOW);
  const base = { marketplace: 'trendyol' as const, claimId: 'C1', action: 'ONAY' as const, reasonId: null, description: null, fileNames: [] };
  logClaimAction(db, { ...base, itemIds: ['a'], at: NOW, result: 'hata', error: 'x' });
  assert.equal(recentClaimAction(db, 'trendyol', 'C1', ['a'], NOW - HOUR), null);
  logClaimAction(db, { ...base, itemIds: ['a'], at: NOW, result: 'ok', error: null });
  assert.equal(recentClaimAction(db, 'trendyol', 'C1', ['a'], NOW - HOUR), 'ok');
  assert.equal(recentClaimAction(db, 'trendyol', 'C1', ['b'], NOW - HOUR), null);
  markClaimDecision(db, 'trendyol', ['a'], 'KABUL');
  const row = listClaims(db, NOW).find((r) => r.itemId === 'a')!;
  assert.equal(row.status, 'KABUL');
  assert.equal(row.lastAction?.action, 'ONAY');
  assert.equal(row.lastAction?.result, 'ok');
});

const trendyolConfig = { sellerId: '107', apiKey: 'k', apiSecret: 's', deadlineShiftMs: 0 };

test('Trendyol iade çekimi: hızlı çekim son değişenleri, tam çekim açık durumları ve 28 günü ister', async () => {
  const urls: string[] = [];
  const http: HttpGet = async (url) => {
    urls.push(url);
    return { content: url.includes('WaitingInAction') ? [trendyolRaw] : [], totalPages: url.includes('WaitingInAction') ? 1 : 0 };
  };
  const adapter = createTrendyolAdapter(trendyolConfig, http, 0);
  const quick = await adapter.fetchClaims!(NOW, { openOnly: true });
  assert.equal(urls.length, 1);
  assert.match(urls[0]!, /\/sellers\/107\/claims\?startDate=\d+&endDate=\d+&size=200&page=0$/);
  assert.equal(quick.openSnapshot, false);

  urls.length = 0;
  const full = await adapter.fetchClaims!(NOW);
  assert.equal(full.openSnapshot, true);
  assert.equal(full.claims.length, 2);
  assert.ok(urls.some((u) => u.includes('claimItemStatus=Created')));
  assert.ok(urls.some((u) => u.includes(`startDate=${NOW - 28 * DAY}`)));
});

test('Trendyol iade onayı PUT ile kalem listesi gönderir; ret sorgu parametresi ve dosyalarla tek deneme yapılır', async () => {
  const calls: Array<{ url: string; headers: Record<string, string>; post?: Parameters<HttpGet>[2] }> = [];
  const http: HttpGet = async (url, headers, post) => {
    calls.push({ url, headers, post });
    return null;
  };
  const adapter = createTrendyolAdapter(trendyolConfig, http, 0);
  await adapter.approveClaim!({ claimId: 'C1', itemIds: ['a', 'b'], claimType: '' });
  assert.match(calls[0]!.url, /\/sellers\/107\/claims\/C1\/items\/approve$/);
  assert.equal(calls[0]!.post?.method, 'PUT');
  assert.equal(calls[0]!.post?.once, true);
  assert.deepEqual(JSON.parse(String(calls[0]!.post?.body)), { claimLineItemIdList: ['a', 'b'], params: {} });

  await adapter.rejectClaim!({
    claimId: 'C1',
    itemIds: ['a', 'b'],
    claimType: '',
    reasonId: '51',
    description: 'Kullanılmış geldi',
    files: [{ name: 'foto "1".jpg', data: Buffer.from('JPEGDATA') }],
  });
  const reject = calls[1]!;
  const url = new URL(reject.url);
  assert.equal(url.pathname, '/integration/order/sellers/107/claims/C1/issue');
  assert.equal(url.searchParams.get('claimIssueReasonId'), '51');
  assert.equal(url.searchParams.get('claimItemIdList'), 'a,b');
  assert.equal(url.searchParams.get('description'), 'Kullanılmış geldi');
  assert.equal(reject.post?.once, true);
  assert.match(reject.headers['Content-Type']!, /^multipart\/form-data; boundary=/);
  const body = Buffer.from(reject.post!.body as Uint8Array).toString('latin1');
  assert.match(body, /name="files"; filename="foto _1_.jpg"\r\nContent-Type: image\/jpeg\r\n\r\nJPEGDATA\r\n/);
});

test('Trendyol ret sebepleri: dosya zorunluluğu dokümandaki üç istisna dışında açık', async () => {
  const http: HttpGet = async () => [
    { id: 51, name: 'Kullanılmış' },
    { id: 1651, name: 'Paket teslim edilmedi' },
  ];
  const reasons = await createTrendyolAdapter(trendyolConfig, http, 0).claimReasons!();
  assert.deepEqual(reasons, [
    { id: '51', label: 'Kullanılmış', needsFile: true },
    { id: '1651', label: 'Paket teslim edilmedi', needsFile: false },
  ]);
});

const hbConfig = { merchantId: 'M1', username: 'u', password: 'p', userAgent: 'remaks', baseUrl: 'https://oms.example' };

test('Hepsiburada iade: açık listeler her çekimde, 30 gün tam çekimde; ret kod ve açıklamayla gider', async () => {
  const urls: string[] = [];
  const posts: Array<{ url: string; body: string }> = [];
  const http: HttpGet = async (url, _headers, post) => {
    if (post) {
      posts.push({ url, body: String(post.body) });
      return null;
    }
    urls.push(url);
    return url.includes('/status/AwaitingAction')
      ? [{ number: 'N1', status: 'AwaitingAction', orderNumber: 'O1', claimType: 'Return', quantity: 1 }]
      : url.includes('beginDate')
        ? [{ number: 'N1', status: 'NewRequest', orderNumber: 'O1', claimType: 'Return', quantity: 1 }]
        : [];
  };
  const adapter = createHepsiburadaAdapter(hbConfig, http);
  const quick = await adapter.fetchClaims!(NOW, { openOnly: true });
  assert.equal(urls.length, 4);
  assert.equal(quick.openSnapshot, true);
  urls.length = 0;
  const full = await adapter.fetchClaims!(NOW);
  assert.equal(urls.length, 5);
  assert.match(urls[4]!, /\/claims\/merchantId\/M1\?beginDate=2026-10-12\+12%3A00&endDate=2026-11-11\+12%3A01&offset=0&limit=100$/);
  // Açık listedeki güncel hal kalır.
  assert.equal(full.claims.length, 1);
  assert.equal(full.claims[0]!.status, 'BEKLIYOR');

  await adapter.rejectClaim!({ claimId: 'N1', itemIds: ['N1'], claimType: 'Return', reasonId: 'ProductIsDamaged', description: 'Hasarlı geldi', files: [] });
  assert.equal(posts[0]!.url, 'https://oms.example/claims/number/N1/reject');
  assert.deepEqual(JSON.parse(posts[0]!.body), { ClaimRejectionReason: 'ProductIsDamaged', MerchantStatement: 'Hasarlı geldi' });
  await adapter.approveClaim!({ claimId: 'N1', itemIds: ['N1'], claimType: 'Return' });
  assert.equal(posts[1]!.url, 'https://oms.example/claims/number/N1/accept');

  assert.equal(adapter.claimBlock!(full.claims[0]!), null);
  assert.match(adapter.claimBlock!({ ...full.claims[0]!, claimType: 'Exchange' })!, /Hepsiburada panelinden/);
  assert.match(adapter.claimBlock!({ ...full.claims[0]!, rawStatus: 'NewRequest' })!, /Aksiyon bekliyor/);
  const reasons = await adapter.claimReasons!();
  assert.ok(reasons.find((r) => r.id === 'ProductSentComplete')!.claimTypes!.includes('MissingPart'));
  assert.ok(!reasons.find((r) => r.id === 'ProductIsDamaged')!.claimTypes!.includes('MissingPart'));
});

test('n11 iade: kalan süre okunur, tarih gün/ay/yıl, alıcı iletişim bilgisi alınmaz', async () => {
  const { parseN11Claim, n11RemainingMs } = await import('./adapters/n11.ts');
  assert.equal(n11RemainingMs('1 Gün 3 Saat'), 27 * HOUR);
  assert.equal(n11RemainingMs('5 Saat 20 Dakika'), 5 * HOUR + 20 * 60_000);
  assert.equal(n11RemainingMs(''), null);
  const block = `<claimReturn><approvalRemainingTime>1 Gün 3 Saat</approvalRemainingTime><buyerEmail>a@b.c</buyerEmail><buyerName>Ali Veli</buyerName>
    <buyerPhone>555</buyerPhone><claimReturnId>28322069</claimReturnId><finalPrice>1499</finalPrice><orderNumber>228817572428</orderNumber>
    <productName>Çamaşır Makinası Dolabı</productName><quantity>1</quantity><requestDate>04/11/2026</requestDate>
    <returnReasonDescription>90 cm yerine 60 cm geldi</returnReasonDescription><returnReasonType>Hatalı Ürün</returnReasonType>
    <shipmentCompany>Aras Kargo</shipmentCompany><status>REQUESTED</status><trackingNumber>6087951060459</trackingNumber></claimReturn>`;
  const c = parseN11Claim(block, NOW)!;
  assert.equal(c.claimId, '28322069');
  assert.equal(c.status, 'BEKLIYOR');
  assert.equal(c.deadlineAt, NOW + 27 * HOUR);
  assert.equal(c.claimDate, Date.parse('2026-11-04T00:00:00+03:00'));
  assert.equal(c.amountKurus, 149900);
  assert.equal(c.customerNote, '90 cm yerine 60 cm geldi');
  assert.ok(!JSON.stringify(c).includes('a@b.c') && !JSON.stringify(c).includes('555'));
  assert.equal(parseN11Claim(block.replace('REQUESTED', 'DENIED'), NOW)!.deadlineAt, null);
});

test('n11 iade reddi: sebep 41 geri gönderimsiz, diğerleri kampanya koduyla; tur sebepleri gizlenir', async () => {
  const { createN11Adapter } = await import('./adapters/n11.ts');
  const bodies: string[] = [];
  const http: HttpGet = async (_url, _headers, post) => {
    const body = String(post!.body);
    bodies.push(body);
    if (body.includes('DenyReasonTypes')) {
      return '<result><status>success</status></result><denyReasonTypeDataList><id>2</id><value>Ürün zarar görmüş</value></denyReasonTypeDataList><denyReasonTypeDataList><id>23</id><value>Turun kalkış gününe son 24 saat</value></denyReasonTypeDataList>';
    }
    return '<result><status>success</status></result>';
  };
  const adapter = createN11Adapter({ appKey: 'k', appSecret: 's', deadlineShiftMs: 0 }, http, 0, 0);
  assert.deepEqual(await adapter.claimReasons!(), [{ id: '2', label: 'Ürün zarar görmüş', needsFile: false }]);
  await adapter.rejectClaim!({ claimId: '28', itemIds: ['28'], claimType: '', reasonId: '2', description: 'Kırık <değil>', files: [] });
  assert.match(bodies[1]!, /<claimReturnId>28<\/claimReturnId><denyReasonId>2<\/denyReasonId><denyReasonNote>Kırık &lt;değil&gt;<\/denyReasonNote><returnShipmentType>CAMPAIGN<\/returnShipmentType>/);
  await adapter.rejectClaim!({ claimId: '28', itemIds: ['28'], claimType: '', reasonId: '41', description: 'Gelmedi', files: [] });
  assert.ok(!bodies[2]!.includes('returnShipmentType'));
  await adapter.approveClaim!({ claimId: '28', itemIds: ['28'], claimType: '' });
  assert.match(bodies[3]!, /<sch:ClaimReturnApproveRequest>.*<claimReturnId>28<\/claimReturnId>/);

  const failing: HttpGet = async () => '<result><status>failure</status><errorMessage>İade bu durumda reddedilemez</errorMessage></result>';
  await assert.rejects(
    createN11Adapter({ appKey: 'k', appSecret: 's', deadlineShiftMs: 0 }, failing, 0, 0).approveClaim!({ claimId: '1', itemIds: ['1'], claimType: '' }),
    (e: Error & { detail?: string }) => e.detail === 'İade bu durumda reddedilemez',
  );
});

test('İdefix iade: kalem bazlı, satıcı stok kodu, müşteri fotoğrafı; sayfalı çekim; onay ve ret gövdesi', async () => {
  const { createIdefixAdapter, parseIdefixClaim } = await import('./adapters/idefix.ts');
  const raw = {
    id: 203664,
    orderNumber: 'IDE6ad9b7e4aaa88',
    customerName: 'Zeynep',
    createdAt: '2026-10-28T12:07:12+03:00',
    cargoCompanyName: 'Aras Kargo',
    cargoTrackingNumber: '6087094153622',
    cargoTrackingUrl: 'https://kargotakip.example/6087',
    items: [
      {
        id: 269228,
        state: 'waiting_vendor_approve',
        productName: 'Portmanto',
        merchantSku: 'RMKFSN-1P-2007',
        productCode: 'IDE-1',
        customerReason: 'Yanlış ürün gönderildi',
        customerNote: null,
        discountedTotalPrice: 1315.06,
        autoApproveDate: '2026-11-13T21:04:23+03:00',
        claimImages: ['https://images.idefix.com/a.jpg', { src: 'https://images.idefix.com/b.jpg' }, 'http://x/insecure.jpg'],
        stateUpdatedAt: '2026-11-06T21:59:40+03:00',
      },
    ],
  };
  const [c] = parseIdefixClaim(raw).claims;
  assert.equal(c!.claimId, '203664');
  assert.equal(c!.itemId, '269228');
  assert.equal(c!.stockCode, 'RMKFSN-1P-2007');
  assert.equal(c!.status, 'BEKLIYOR');
  assert.equal(c!.deadlineAt, Date.parse('2026-11-13T21:04:23+03:00'));
  assert.deepEqual(c!.images, ['https://images.idefix.com/a.jpg', 'https://images.idefix.com/b.jpg']);
  assert.equal(c!.amountKurus, 131506);

  const urls: string[] = [];
  const posts: Array<{ url: string; body: string }> = [];
  const http: HttpGet = async (url, _h, post) => {
    if (post) {
      posts.push({ url, body: String(post.body) });
      return null;
    }
    urls.push(url);
    const page = Number(new URL(url).searchParams.get('page'));
    return { items: page === 1 ? [raw] : [], pageCount: 2 };
  };
  const adapter = createIdefixAdapter({ vendorId: 'V1', apiKey: 'k', apiSecret: 's', baseUrl: 'https://idx.example' }, http, 0);
  const full = await adapter.fetchClaims!(NOW);
  assert.equal(urls.length, 2);
  assert.equal(full.openSnapshot, true);
  urls.length = 0;
  const quick = await adapter.fetchClaims!(NOW, { openOnly: true });
  assert.ok(urls[0]!.includes('lastUpdatedAt='));
  assert.equal(quick.openSnapshot, false);

  await adapter.approveClaim!({ claimId: '203664', itemIds: ['269228'], claimType: '' });
  assert.equal(posts[0]!.url, 'https://idx.example/oms/V1/203664/claim-approve');
  assert.deepEqual(JSON.parse(posts[0]!.body), { claimLineIds: ['269228'] });
  await adapter.rejectClaim!({ claimId: '203664', itemIds: ['269228'], claimType: '', reasonId: '4', description: 'Hasarlı', files: [] });
  assert.equal(posts[1]!.url, 'https://idx.example/oms/V1/203664/claim-decline-request');
  assert.deepEqual(JSON.parse(posts[1]!.body), { claimLines: [{ id: 269228, claimDeclineReasonId: 4, description: 'Hasarlı', images: [] }] });
  assert.equal(adapter.claimBlock!({ ...c!, rawStatus: 'in_cargo' })?.includes('deponuza'), true);
});

test('Pazarama iade: Türkçe tarih, durum kodları; onay/ret updateRefund ile, success:false hata sayılır', async () => {
  const { createPazaramaAdapter, parsePazaramaRefund, pazaramaDate } = await import('./adapters/pazarama.ts');
  assert.equal(pazaramaDate('6 Ekim 2021 14:53'), Date.parse('2021-10-06T14:53:00+03:00'));
  assert.equal(pazaramaDate('2026-11-10T08:00:00Z'), Date.parse('2026-11-10T08:00:00Z'));
  const raw = {
    refundId: 'ef2a',
    orderNumber: 818589784,
    refundType: 'Ürünün parçası eksik',
    refundStatus: 1,
    refundStatusName: 'İade Onayı Bekliyor',
    refundDate: '6 Ekim 2021 19:46',
    refundAmount: { value: 1.75 },
    customerName: 'Dilara',
    customerEmail: 'x@y.z',
    productName: 'Reçel',
    productCode: '201040500',
    productStockCode: null,
    shipmentCompanyName: 'MNG',
    shipmentCode: 54895647251356,
    description: 'test',
  };
  const c = parsePazaramaRefund(raw)!;
  assert.equal(c.status, 'BEKLIYOR');
  assert.equal(c.stockCode, '201040500');
  assert.equal(c.amountKurus, 175);
  assert.equal(c.orderNumber, '818589784');
  assert.ok(!JSON.stringify(c).includes('x@y.z'));
  assert.equal(parsePazaramaRefund({ ...raw, refundStatus: 3 })!.status, 'ITIRAZ');

  const posts: Array<{ url: string; body: string }> = [];
  let fail = false;
  const http: HttpGet = async (url, _h, post) => {
    if (url.endsWith('/connect/token')) return { data: { accessToken: 'T' } };
    posts.push({ url, body: String(post!.body) });
    if (url.endsWith('/getRefund')) return { success: true, data: { refundList: [raw], responsePage: { totalPages: 1 } } };
    return fail ? { success: false, userMessage: 'İade zaten onaylandı' } : { success: true };
  };
  const adapter = createPazaramaAdapter({ clientId: 'c', clientSecret: 's', baseUrl: 'https://pz.example', tokenUrl: 'https://pz.example/connect/token' }, http, 0);
  const fetched = await adapter.fetchClaims!(NOW);
  assert.equal(fetched.claims.length, 1);
  assert.match(posts[0]!.body, /"requestStartDate":"2025-11-11"/);
  await adapter.rejectClaim!({ claimId: 'ef2a', itemIds: ['ef2a'], claimType: '', reasonId: '2', description: '', files: [] });
  assert.deepEqual(JSON.parse(posts[1]!.body), { refundId: 'ef2a', status: 3, RefundRejectType: 2 });
  fail = true;
  await assert.rejects(adapter.approveClaim!({ claimId: 'ef2a', itemIds: ['ef2a'], claimType: '' }), (e: Error & { detail?: string }) => e.detail === 'İade zaten onaylandı');
});

test('iade listesi: stok kodu olmayan n11 iadesi aynı siparişin kaleminden stok kodunu alır', () => {
  const db = openDb(':memory:');
  db.prepare(`INSERT INTO order_lines (marketplace, package_id, line_id, order_number, raw_stock_code, product_name, quantity,
    raw_status, panel_status, first_seen_at, last_seen_at) VALUES ('n11', 'p', 'l', '228817572428', 'RMKM-90', 'Çamaşır Makinası Dolabı', 1, 'Delivered', 'KAPANDI', 0, 0)`).run();
  upsertClaims(db, [claim('28', { marketplace: 'n11', claimId: '28', orderNumber: '228817572428', stockCode: '', productName: 'Çamaşır Makinası Dolabı, Beyaz' })], NOW);
  assert.equal(listClaims(db, NOW)[0]!.stockCode, 'RMKM-90');
});
