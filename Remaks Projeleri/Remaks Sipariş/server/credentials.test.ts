import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { withStore } from './adapters/common.ts';
import { createTrendyolAdapter } from './adapters/trendyol.ts';
import { buildBoard } from './board.ts';
import type { Config } from './config.ts';
import {
  accountIdentity,
  applyEntry,
  applyStored,
  clearEntry,
  connectionFailureMessage,
  describeCredentials,
  duplicateStoreError,
  loadCredentials,
  mergeEntry,
  saveCredentials,
} from './credentials.ts';
import { openDb } from './db.ts';
import { baseMarketplace, MARKETPLACES, storeOf, storesOf, toPanelStatus, type Adapter } from './domain.ts';
import { createSyncer, saveFetch } from './sync.ts';

function emptyConfig(): Config {
  return {
    host: '127.0.0.1',
    port: 1,
    dbPath: ':memory:',
    syncIntervalMs: 1,
    cutoffHour: 17,
    panelPassword: '',
    tlsCertFile: '',
    tlsKeyFile: '',
    publicOrigin: '',
    demo: false,
    credentialsPath: '',
    backupDir: '',
    backupKeep: 14,
    baseUrlOverride: {},
    trendyol: { sellerId: '', apiKey: '', apiSecret: '', baseUrl: 'https://live', deadlineShiftMs: 0 },
    trendyol_modaks: { sellerId: '', apiKey: '', apiSecret: '', baseUrl: 'https://live', deadlineShiftMs: 0 },
    hepsiburada: { merchantId: '', username: '', password: '', userAgent: '', baseUrl: 'https://live' },
    hepsiburada_modaks: { merchantId: '', username: '', password: '', userAgent: '', baseUrl: 'https://live' },
    hepsiburada_violet: { merchantId: '', username: '', password: '', userAgent: '', baseUrl: 'https://live' },
    n11: { appKey: '', appSecret: '', deadlineShiftMs: 0 },
    n11_modaks: { appKey: '', appSecret: '', deadlineShiftMs: 0 },
    idefix: { vendorId: '', apiKey: '', apiSecret: '', baseUrl: 'https://live' },
    idefix_modaks: { vendorId: '', apiKey: '', apiSecret: '', baseUrl: 'https://live' },
    pazarama: { clientId: '', clientSecret: '', baseUrl: 'https://live', tokenUrl: 'https://token' },
    pazarama_modaks: { clientId: '', clientSecret: '', baseUrl: 'https://live', tokenUrl: 'https://token' },
    koctas: { apiKey: '', baseUrl: 'https://live' },
    koctas_modaks: { apiKey: '', baseUrl: 'https://live' },
    pttavm: { apiKey: '', accessToken: '', baseUrl: 'https://live' },
    pttavm_modaks: { apiKey: '', accessToken: '', baseUrl: 'https://live' },
  };
}

test('şifre boş bırakılırsa kayıtlı şifre korunur, yeni yazılırsa değişir', () => {
  const current = { sellerId: '1', apiKey: 'eski-key', apiSecret: 'eski-secret' };
  const keep = mergeEntry('trendyol', current, { values: { sellerId: '2', apiKey: '', apiSecret: '' } });
  assert.deepEqual(keep.entry?.values, { sellerId: '2', apiKey: 'eski-key', apiSecret: 'eski-secret' });
  const change = mergeEntry('trendyol', current, { values: { sellerId: '2', apiKey: 'yeni', apiSecret: '' } });
  assert.equal(change.entry?.values.apiKey, 'yeni');
});

test('eksik alan hangi alanın eksik olduğunu söyler', () => {
  const result = mergeEntry('trendyol', {}, { values: { sellerId: '1', apiKey: 'k' } });
  assert.match(result.error ?? '', /API Secret/);
  assert.equal(result.entry, undefined);
});

test('kontrol karakteri, çok uzun değer ve metin olmayan değer reddedilir', () => {
  assert.ok(mergeEntry('n11', {}, { values: { appKey: 'a\r\nX-Evil: 1', appSecret: 'b' } }).error);
  assert.ok(mergeEntry('n11', {}, { values: { appKey: 'a'.repeat(501), appSecret: 'b' } }).error);
  assert.ok(mergeEntry('n11', {}, { values: { appKey: 5, appSecret: 'b' } }).error);
});

test('e-postadan kopyalanırken araya giren boşluk silinir', () => {
  const result = mergeEntry('hepsiburada_violet', {}, {
    environment: 'test',
    values: { merchantId: ' 048f-a75a- 58f9 ', username: '048f-a75a- 58f9', password: 'gi zli', userAgent: 'theviolet_dev​' },
  });
  assert.deepEqual(result.entry?.values, { merchantId: '048f-a75a-58f9', username: '048f-a75a-58f9', password: 'gizli', userAgent: 'theviolet_dev' });
});

test('tanımsız alan kayda geçmez, test ortamı olmayan pazaryeri canlı kalır', () => {
  const result = mergeEntry('n11', {}, { environment: 'test', values: { appKey: 'a', appSecret: 'b', baseUrl: 'https://kotu' } });
  assert.deepEqual(result.entry, { environment: 'live', values: { appKey: 'a', appSecret: 'b' } });
});

test('tarayıcıya giden görünümde şifre bulunmaz', () => {
  const config = emptyConfig();
  applyEntry(config, 'trendyol', { environment: 'live', values: { sellerId: '777', apiKey: 'GIZLI1', apiSecret: 'GIZLI2' } });
  const view = describeCredentials(config, {});
  const serialized = JSON.stringify(view);
  assert.ok(!serialized.includes('GIZLI1'));
  assert.ok(!serialized.includes('GIZLI2'));
  const trendyol = view.find((v) => v.code === 'trendyol')!;
  assert.equal(trendyol.configured, true);
  assert.equal(trendyol.fields.find((f) => f.key === 'sellerId')?.value, '777');
  assert.equal(trendyol.fields.find((f) => f.key === 'apiKey')?.saved, true);
  assert.equal(view.find((v) => v.code === 'n11')?.configured, false);
});

test('ortam seçimi adresi yalnızca tanımlı adreslerden belirler', () => {
  const config = emptyConfig();
  const values = { sellerId: '1', apiKey: 'k', apiSecret: 's' };
  applyEntry(config, 'trendyol', { environment: 'test', values });
  assert.match(config.trendyol.baseUrl, /stageapigw\.trendyol\.com/);
  applyEntry(config, 'trendyol', { environment: 'live', values });
  assert.match(config.trendyol.baseUrl, /\/\/apigw\.trendyol\.com/);
});

test('.env adresi verildiyse ortam seçimi onu ezmez', () => {
  const config = emptyConfig();
  config.baseUrlOverride.hepsiburada = true;
  config.hepsiburada.baseUrl = 'http://127.0.0.1:9';
  applyEntry(config, 'hepsiburada', { environment: 'test', values: { merchantId: 'm', username: 'u', password: 'p', userAgent: 'a' } });
  assert.equal(config.hepsiburada.baseUrl, 'http://127.0.0.1:9');
});

test('on dört mağazanın da formu var, şifreleri görünümde bulunmaz, adresleri kullanıcıdan alınmaz', () => {
  const config = emptyConfig();
  applyEntry(config, 'pttavm', { environment: 'live', values: { apiKey: 'GIZLI-A', accessToken: 'GIZLI-B' } });
  applyEntry(config, 'pazarama', { environment: 'live', values: { clientId: 'acik-id', clientSecret: 'GIZLI-C' } });
  const view = describeCredentials(config, {});
  assert.deepEqual(view.map((v) => v.code), [...MARKETPLACES]);
  const text = JSON.stringify(view);
  assert.ok(!text.includes('GIZLI'));
  assert.ok(text.includes('acik-id'));
  assert.equal(config.pttavm.baseUrl, 'https://live');
  const merged = mergeEntry('koctas', {}, { values: { apiKey: 'a', baseUrl: 'https://kotu.test' } });
  assert.deepEqual(merged.entry?.values, { apiKey: 'a' });
});

test('reddedilen Hepsiburada bilgisinde yönlendirme eklenir, diğer hatalar ve pazaryerleri değişmez', () => {
  const rejected = 'Pazaryeri API bilgilerini kabul etmedi (hata 401).';
  const hint = connectionFailureMessage('hepsiburada', rejected);
  assert.ok(hint.startsWith(rejected));
  assert.match(hint, /Ortam seçimi/);
  assert.match(hint, /servis anahtarı/);
  assert.equal(connectionFailureMessage('hepsiburada', 'bağlantı hatası'), 'bağlantı hatası');
  assert.equal(connectionFailureMessage('n11', rejected), rejected);
});

test('kaydedilen bilgi dosyadan aynen geri okunur ve yeniden başlatınca uygulanır', () => {
  const dir = mkdtempSync(join(tmpdir(), 'remaks-cred-'));
  try {
    const path = join(dir, 'alt', 'credentials.json');
    assert.deepEqual(loadCredentials(path), {});
    saveCredentials(path, { n11: { environment: 'live', values: { appKey: 'a', appSecret: 'b' } } });
    assert.equal(JSON.parse(readFileSync(path, 'utf8')).n11.values.appKey, 'a');
    const config = emptyConfig();
    applyStored(config, loadCredentials(path));
    assert.equal(config.n11.appSecret, 'b');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bağdaştırıcı yeni bilgileri yeniden başlatmadan kullanır', async () => {
  const config = emptyConfig();
  const urls: string[] = [];
  const auth: string[] = [];
  const adapter = createTrendyolAdapter(config.trendyol, async (url, headers) => {
    urls.push(url);
    auth.push(headers.Authorization ?? '');
    return { content: [], totalPages: 0 };
  }, 0);
  assert.equal(adapter.isConfigured(), false);
  applyEntry(config, 'trendyol', { environment: 'test', values: { sellerId: '55', apiKey: 'k', apiSecret: 's' } });
  assert.equal(adapter.isConfigured(), true);
  await adapter.testConnection(0);
  assert.match(urls[0]!, /stageapigw\.trendyol\.com.*\/55\/v2\/orders/);
  assert.equal(auth[0], `Basic ${Buffer.from('k:s').toString('base64')}`);
});

test('hesap ya da ortam değişince kimlik değişir, şifre değişince değişmez', () => {
  const config = emptyConfig();
  const values = { sellerId: '1', apiKey: 'k', apiSecret: 's' };
  applyEntry(config, 'trendyol', { environment: 'live', values });
  const first = accountIdentity(config, 'trendyol');
  applyEntry(config, 'trendyol', { environment: 'live', values: { ...values, apiSecret: 'yeni' } });
  assert.equal(accountIdentity(config, 'trendyol'), first);
  applyEntry(config, 'trendyol', { environment: 'test', values });
  assert.notEqual(accountIdentity(config, 'trendyol'), first);
  clearEntry(config, 'trendyol');
  assert.equal(config.trendyol.sellerId, '');
});

test('Modaks kendi Satıcı ID ve anahtarıyla çeker, kayıtları kendi mağazasına yazılır', async () => {
  const config = emptyConfig();
  applyEntry(config, 'trendyol', { environment: 'live', values: { sellerId: '1', apiKey: 'remaks', apiSecret: 's' } });
  applyEntry(config, 'trendyol_modaks', { environment: 'live', values: { sellerId: '2', apiKey: 'modaks', apiSecret: 's' } });
  assert.equal(config.trendyol.sellerId, '1');
  const urls: string[] = [];
  const auth: string[] = [];
  const pkg = {
    shipmentPackageId: 'P',
    orderNumber: 'S',
    shipmentPackageStatus: 'Picking',
    lines: [{ lineId: 'L', quantity: 1, stockCode: 'KOD', productName: 'Ürün' }],
  };
  const adapter = withStore(createTrendyolAdapter(config.trendyol_modaks, async (url, headers) => {
    urls.push(url);
    auth.push(headers.Authorization ?? '');
    return { content: [pkg], totalPages: 1 };
  }, 0), 'trendyol_modaks');
  const { lines } = await adapter.fetchLines(Date.now());
  assert.equal(adapter.marketplace, 'trendyol_modaks');
  assert.equal(lines[0]?.marketplace, 'trendyol_modaks');
  assert.match(urls[0]!, /\/sellers\/2\/v2\/orders/);
  assert.equal(auth[0], `Basic ${Buffer.from('modaks:s').toString('base64')}`);
});

test('aynı Satıcı ID iki Trendyol mağazasına girilemez, diğer pazaryerleri etkilenmez', () => {
  const config = emptyConfig();
  applyEntry(config, 'trendyol', { environment: 'live', values: { sellerId: '1', apiKey: 'k', apiSecret: 's' } });
  const same = { environment: 'live' as const, values: { sellerId: '1', apiKey: 'x', apiSecret: 'y' } };
  assert.match(duplicateStoreError(config, 'trendyol_modaks', same) ?? '', /çift sayılır/);
  assert.equal(duplicateStoreError(config, 'trendyol', same), null);
  assert.equal(duplicateStoreError(config, 'trendyol_modaks', { ...same, values: { ...same.values, sellerId: '2' } }), null);
  assert.equal(duplicateStoreError(config, 'n11', same), null);
});

test('aynı hesap diğer pazaryerlerinde de iki mağazaya girilemez', () => {
  const config = emptyConfig();
  applyEntry(config, 'n11', { environment: 'live', values: { appKey: 'ayni', appSecret: 's' } });
  applyEntry(config, 'hepsiburada_modaks', { environment: 'live', values: { merchantId: 'm', username: 'u', password: 'p', userAgent: 'a' } });
  assert.match(duplicateStoreError(config, 'n11_modaks', { environment: 'live', values: { appKey: 'ayni', appSecret: 'x' } }) ?? '', /çift sayılır/);
  assert.equal(duplicateStoreError(config, 'n11_modaks', { environment: 'live', values: { appKey: 'farkli', appSecret: 'x' } }), null);
  assert.match(duplicateStoreError(config, 'hepsiburada', { environment: 'live', values: { merchantId: 'm', username: 'u2', password: 'p2', userAgent: 'a' } }) ?? '', /çift sayılır/);
});

test('Violet yalnızca Hepsiburada mağazasıdır; aynı hesap üç mağazanın hiçbirine ikinci kez girilemez', () => {
  assert.equal(storeOf('hepsiburada_violet'), 'violet');
  assert.equal(baseMarketplace('hepsiburada_violet'), 'hepsiburada');
  assert.deepEqual(storesOf('hepsiburada'), ['hepsiburada', 'hepsiburada_modaks', 'hepsiburada_violet']);
  assert.deepEqual(storesOf('trendyol'), ['trendyol', 'trendyol_modaks']);
  assert.equal(toPanelStatus('hepsiburada_violet', 'Open'), toPanelStatus('hepsiburada', 'Open'));

  const config = emptyConfig();
  const entry = (merchantId: string) => ({ environment: 'live' as const, values: { merchantId, username: 'u', password: 'p', userAgent: 'a' } });
  applyEntry(config, 'hepsiburada', entry('remaks'));
  applyEntry(config, 'hepsiburada_modaks', entry('modaks'));
  assert.match(duplicateStoreError(config, 'hepsiburada_violet', entry('remaks')) ?? '', /çift sayılır/);
  assert.match(duplicateStoreError(config, 'hepsiburada_violet', entry('modaks')) ?? '', /çift sayılır/);
  assert.equal(duplicateStoreError(config, 'hepsiburada_violet', entry('violet')), null);
  applyEntry(config, 'hepsiburada_violet', entry('violet'));
  assert.match(duplicateStoreError(config, 'hepsiburada', entry('violet')) ?? '', /çift sayılır/);
});

test('remaks_dev yalnızca Remaks formunda istenir, Violet ve Modaks kendi kullanıcısını girer', () => {
  const texts = (code: 'hepsiburada' | 'hepsiburada_modaks' | 'hepsiburada_violet') => {
    const view = describeCredentials(emptyConfig(), {}).find((v) => v.code === code)!;
    return { where: view.whereToFind, help: view.fields.map((f) => f.help ?? '').join(' | ') };
  };
  assert.match(texts('hepsiburada').where, /"remaks_dev" aratıp/);
  assert.match(texts('hepsiburada').help, /remaks_dev yazın\./);
  for (const code of ['hepsiburada_modaks', 'hepsiburada_violet'] as const) {
    const { where, help } = texts(code);
    assert.doesNotMatch(where, /remaks_dev/);
    assert.match(where, /bu mağaza için bildirdiği geliştirici kullanıcısını aratıp/);
    assert.doesNotMatch(help, /remaks_dev satırındaki|remaks_dev yazın/);
    assert.match(help, /remaks_dev değil/);
  }
});

test('Modaks mağazası Remaks statü kurallarını kullanır, bilgileri ve hesabı ayrı kalır', () => {
  assert.equal(toPanelStatus('n11_modaks', 'Created'), toPanelStatus('n11', 'Created'));
  assert.equal(toPanelStatus('koctas_modaks', 'WAITING_ACCEPTANCE'), 'ONAY_BEKLIYOR');
  assert.equal(toPanelStatus('pttavm_modaks', 'yok'), 'BILINMIYOR');

  const config = emptyConfig();
  applyEntry(config, 'idefix_modaks', { environment: 'live', values: { vendorId: '9', apiKey: 'k', apiSecret: 's' } });
  assert.equal(config.idefix.vendorId, '');
  assert.equal(accountIdentity(config, 'idefix_modaks'), '9');
  applyEntry(config, 'hepsiburada_modaks', { environment: 'test', values: { merchantId: 'm', username: 'u', password: 'p', userAgent: 'a' } });
  assert.match(config.hepsiburada_modaks.baseUrl, /-sit\./);
  assert.equal(config.hepsiburada.baseUrl, 'https://live');
});

test('withStore yanıttaki kalemleri verilen mağazaya yazar, bağlantı testini korur', async () => {
  let tested = false;
  const adapter = withStore(
    {
      marketplace: 'pttavm',
      isConfigured: () => true,
      testConnection: async () => { tested = true; },
      fetchLines: async () => ({
        lines: [{
          marketplace: 'pttavm', packageId: 'P', lineId: 'L', orderNumber: 'S', rawStockCode: 'K', productName: 'U',
          customerName: '', cargoCompany: '', cargoCode: '', quantity: 1, rawStatus: 'iptal', deadlineAt: null, extensionDeadlineAt: null, orderDate: null, sourceModifiedAt: null,
        }],
        skipped: 2,
        isSnapshot: true,
      }),
    },
    'pttavm_modaks',
  );
  const result = await adapter.fetchLines(0);
  await adapter.testConnection(0);
  assert.equal(adapter.marketplace, 'pttavm_modaks');
  assert.equal(result.lines[0]?.marketplace, 'pttavm_modaks');
  assert.equal(result.skipped, 2);
  assert.equal(result.isSnapshot, true);
  assert.equal(tested, true);
});

test('iki mağazanın aynı numaralı kalemi çakışmaz, aynı stok kodu tek satırda ayrı adetlerle toplanır', () => {
  const db = openDb(':memory:');
  const now = Date.now();
  const line = (marketplace: 'trendyol' | 'trendyol_modaks', quantity: number, rawStatus: string) => ({
    marketplace,
    packageId: 'AYNI-PAKET',
    lineId: 'AYNI-KALEM',
    orderNumber: `SIP-${marketplace}`,
    rawStockCode: 'RMK-1',
    productName: 'Ürün',
    customerName: '',
    cargoCompany: '',
    cargoCode: '',
    quantity,
    rawStatus,
    deadlineAt: now + 3_600_000,
    extensionDeadlineAt: null,
    orderDate: now,
    sourceModifiedAt: now,
  });
  saveFetch(db, { marketplace: 'trendyol' }, [line('trendyol', 2, 'Created')], false, now);
  saveFetch(db, { marketplace: 'trendyol_modaks' }, [line('trendyol_modaks', 3, 'Picking')], false, now);

  const board = buildBoard(db, { nowMs: now, cutoffHour: 17, demo: false, syncIntervalMs: 60_000, configured: {} });
  assert.equal(board.groups.length, 1);
  const group = board.groups[0]!;
  assert.deepEqual(group.qtyByMarketplace, { trendyol: 2, trendyol_modaks: 3 });
  assert.equal(group.approvalQty, 2);
  assert.equal(group.processingQty, 3);
  assert.equal(group.lines.length, 2);
});

test('bilgiler çekim sırasında değişirse eski sonuç yazılmaz, yeniden çekilir', async () => {
  const db = openDb(':memory:');
  let calls = 0;
  let release: () => void = () => {};
  const line = (orderNumber: string) => ({
    marketplace: 'n11' as const,
    packageId: 'P',
    lineId: orderNumber,
    orderNumber,
    rawStockCode: 'S',
    productName: 'N',
    customerName: '',
    cargoCompany: '',
    cargoCode: '',
    quantity: 1,
    rawStatus: 'Created',
    deadlineAt: null,
    extensionDeadlineAt: null,
    orderDate: null,
    sourceModifiedAt: null,
  });
  const adapter: Adapter = {
    marketplace: 'n11',
    isConfigured: () => true,
    testConnection: async () => {},
    fetchLines: async () => {
      calls++;
      if (calls === 1) {
        await new Promise<void>((resolve) => (release = resolve));
        return { lines: [line('ESKI-HESAP')], skipped: 0, isSnapshot: false };
      }
      return { lines: [line('YENI-HESAP')], skipped: 0, isSnapshot: false };
    },
  };
  const syncer = createSyncer(db, [adapter]);
  const running = syncer.syncOne(adapter);
  syncer.invalidate('n11');
  release();
  await running;
  const rows = db.prepare('SELECT order_number FROM order_lines').all() as Array<{ order_number: string }>;
  assert.deepEqual(rows.map((r) => r.order_number), ['YENI-HESAP']);
  assert.equal(calls, 2);
});
