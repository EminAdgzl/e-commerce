import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildBoard, NO_CODE_GROUP } from './board.ts';
import { openDb } from './db.ts';
import type { Adapter, Marketplace, NormalizedLine } from './domain.ts';
import { createSyncer, reclassifyUnknown, saveFetch } from './sync.ts';

const NOW = Date.parse('2026-11-06T12:00:00+03:00');
const HOUR = 3_600_000;

function line(overrides: Partial<NormalizedLine> = {}): NormalizedLine {
  return {
    marketplace: 'trendyol',
    packageId: 'P1',
    lineId: 'L1',
    orderNumber: 'O1',
    rawStockCode: 'RMK-1',
    productName: 'Koltuk',
    customerName: 'Ayşe Demir',
    cargoCompany: 'Aras Kargo',
    cargoCode: '7330012345678901',
    quantity: 2,
    rawStatus: 'Created',
    deadlineAt: NOW + 2 * HOUR,
    extensionDeadlineAt: null,
    orderDate: NOW - 24 * HOUR,
    sourceModifiedAt: NOW - HOUR,
    ...overrides,
  };
}

test('müşteri adı, kargo firması ve kargo kodu panele gelir, sonraki listede boş gelse de silinmez, değişirse güncellenir', async () => {
  const db = openDb(':memory:');
  const responses = [
    line(),
    line({ customerName: '', cargoCompany: '', cargoCode: '' }),
    line({ cargoCompany: 'Yurtiçi Kargo', cargoCode: '7330099999999999' }),
  ];
  const adapter = fakeAdapter('trendyol', () => ({ lines: [responses.shift()!] }));
  const syncer = createSyncer(db, [adapter], () => NOW);
  const shown = () => {
    const first = buildBoard(db, { nowMs: NOW, cutoffHour: 17, demo: false, syncIntervalMs: 300_000, configured: { trendyol: true } }).groups[0]!.lines[0]!;
    return [first.customerName, first.cargoCompany, first.cargoCode];
  };

  await syncer.syncAll();
  assert.deepEqual(shown(), ['Ayşe Demir', 'Aras Kargo', '7330012345678901']);
  await syncer.syncAll();
  assert.deepEqual(shown(), ['Ayşe Demir', 'Aras Kargo', '7330012345678901']);
  await syncer.syncAll();
  assert.deepEqual(shown(), ['Ayşe Demir', 'Yurtiçi Kargo', '7330099999999999']);
});

test('eski veritabanı açılınca yeni sütunlar eklenir, kayıtlar korunur', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'remaks-'));
  const path = join(dir, 'eski.db');
  try {
    const old = openDb(path);
    const adapter = fakeAdapter('trendyol', () => ({ lines: [line()] }));
    await createSyncer(old, [adapter], () => NOW).syncAll();
    old.exec(`
      DROP INDEX order_lines_sent;
      DROP INDEX order_lines_line;
      ALTER TABLE order_lines DROP COLUMN shipped_at;
      ALTER TABLE order_lines DROP COLUMN delivered_at;
      ALTER TABLE order_lines DROP COLUMN closed_seen_at;
      ALTER TABLE order_lines DROP COLUMN customer_name;
      ALTER TABLE order_lines DROP COLUMN cargo_company;
      ALTER TABLE order_lines DROP COLUMN cargo_code;
      ALTER TABLE order_lines DROP COLUMN amount_kurus;
      DROP INDEX questions_customer;
      ALTER TABLE questions DROP COLUMN customer_key;
      DROP TABLE local_secrets;
      ALTER TABLE questions DROP COLUMN product_url;
      DROP INDEX order_lines_order_date;
      DROP INDEX order_lines_stock_code;
      DROP INDEX order_lines_order_number;
      DROP TABLE picking_updates;
      DROP TABLE label_fetches;
      DROP TABLE line_cancellations;
      DROP TABLE package_splits;
      DROP TABLE cargo_changes;
      DROP TABLE sessions;
      DROP TABLE users;
      DROP TABLE claim_actions;
      DROP TABLE claims;
      DROP TABLE stock_levels;
      DROP TABLE history_runs;
      DROP TABLE answer_templates;
      DROP TABLE product_names;
      PRAGMA user_version = 3;
    `);
    old.close();

    const db = openDb(path);
    const row = db.prepare('SELECT order_number, customer_name, cargo_company, cargo_code, amount_kurus FROM order_lines').get() as Record<string, string>;
    assert.deepEqual({ ...row }, { order_number: 'O1', customer_name: '', cargo_company: '', cargo_code: '', amount_kurus: null });
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM stock_levels').get() as { n: number }).n, 0);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function fakeAdapter(marketplace: Marketplace, script: () => { lines: NormalizedLine[]; isSnapshot?: boolean }): Adapter {
  return {
    marketplace,
    isConfigured: () => true,
    testConnection: async () => {},
    fetchLines: async () => {
      const { lines, isSnapshot } = script();
      return { lines, skipped: 0, isSnapshot: isSnapshot ?? false };
    },
  };
}

function setup(adapters: Adapter[]) {
  const db = openDb(':memory:');
  let clock = NOW;
  const syncer = createSyncer(db, adapters, () => clock);
  const board = () =>
    buildBoard(db, {
      nowMs: clock,
      cutoffHour: 17,
      demo: false,
      syncIntervalMs: 300_000,
      configured: { trendyol: true, hepsiburada: true, n11: true },
    });
  return { db, syncer, board, tick: (ms = 300_000) => (clock += ms) };
}

test('Trendyol gibi pazaryerlerinde arada yalnızca açık statüler çekilir, kapanan kalem listeden çıkar, saatte bir tam çekim yapılır', async () => {
  const calls: Array<boolean> = [];
  let open = [line({ lineId: 'A' }), line({ lineId: 'B', packageId: 'P2' })];
  const adapter: Adapter = {
    marketplace: 'trendyol',
    supportsOpenOnly: true,
    isConfigured: () => true,
    testConnection: async () => {},
    fetchLines: async (_now, options) => {
      const openOnly = options?.openOnly === true;
      calls.push(openOnly);
      // Tam çekimde B kargoya verilmiş olarak gelir; açık çekimde hiç gelmez.
      const closed = open.length === 1 ? [line({ lineId: 'B', packageId: 'P2', rawStatus: 'Shipped' })] : [];
      return { lines: openOnly ? open : [...open, ...closed], skipped: 0, isSnapshot: openOnly };
    },
  };
  const { db, syncer, tick } = setup([adapter]);
  // Sorgu penceresinden eski açık kalem: açık çekim görmez, dokunulmamalı.
  saveFetch(db, adapter, [line({ lineId: 'ESKI', packageId: 'P9', orderDate: NOW - 40 * 86_400_000 })], false, NOW - 86_400_000);
  const status = (id: string) => (db.prepare('SELECT panel_status AS s FROM order_lines WHERE line_id = ?').get(id) as { s: string }).s;

  await syncer.syncAll();
  open = [line({ lineId: 'A' })];
  tick();
  await syncer.syncAll();
  assert.deepEqual(calls, [false, true]);
  assert.equal(status('A'), 'ONAY_BEKLIYOR');
  assert.equal(status('B'), 'LISTE_DISI');
  assert.equal(status('ESKI'), 'ONAY_BEKLIYOR');

  tick(60 * 60_000);
  await syncer.syncAll();
  assert.deepEqual(calls, [false, true, false]);
  assert.equal(status('B'), 'KAPANDI');

  // "Şimdi yenile" beklemeden tam çeker.
  tick();
  await syncer.syncAll({ full: true });
  assert.deepEqual(calls, [false, true, false, false]);
});

test('sorular da arada yalnızca bekleyenler olarak çekilir; cevaplanınca listeden çıkan soru beklemeden düşer', async () => {
  const calls: boolean[] = [];
  const waiting = (id: string) => ({
    marketplace: 'trendyol' as const,
    questionId: id,
    stockCode: 'K',
    productName: 'Ürün',
    productUrl: '',
    text: 'Soru?',
    status: 'BEKLIYOR' as const,
    answerText: null,
    askedAt: NOW - HOUR,
    answerDeadlineAt: NOW + HOUR,
    answeredAt: null,
  });
  let list = [waiting('S1'), waiting('S2')];
  const adapter: Adapter = {
    marketplace: 'trendyol',
    supportsOpenOnly: true,
    isConfigured: () => true,
    testConnection: async () => {},
    fetchLines: async () => ({ lines: [], skipped: 0, isSnapshot: false }),
    fetchQuestions: async (_now, options) => {
      calls.push(options?.openOnly === true);
      return { questions: list, skipped: 0, waitingIsComplete: true };
    },
  };
  const { db, syncer, tick } = setup([adapter]);
  const status = (id: string) => (db.prepare('SELECT status AS s FROM questions WHERE question_id = ?').get(id) as { s: string }).s;
  await syncer.syncAll();
  list = [waiting('S1')];
  tick();
  await syncer.syncAll();
  assert.deepEqual(calls, [false, true]);
  assert.equal(status('S1'), 'BEKLIYOR');
  assert.equal(status('S2'), 'KAPANDI');
  tick(60 * 60_000);
  await syncer.syncAll();
  assert.deepEqual(calls, [false, true, false]);
});

test('aynı veri iki kez çekilse de adet iki katına çıkmaz', async () => {
  const { syncer, board, tick } = setup([fakeAdapter('trendyol', () => ({ lines: [line()] }))]);
  await syncer.syncAll();
  tick();
  await syncer.syncAll();
  assert.equal(board().groups[0]?.approvalQty, 2);
  assert.equal(board().counts.approval.lines, 1);
});

test('aynı kalem iki statüde gelirse en güncel olan kalır', async () => {
  const { syncer, board } = setup([
    fakeAdapter('trendyol', () => ({
      lines: [
        line({ rawStatus: 'Picking', sourceModifiedAt: NOW - 10 }),
        line({ rawStatus: 'Created', sourceModifiedAt: NOW - 1000 }),
      ],
    })),
  ]);
  await syncer.syncAll();
  assert.equal(board().groups[0]?.lines[0]?.rawStatus, 'Picking');
});

test('paket bölününce eski paket sayılmaz, adet iki kez toplanmaz', async () => {
  let split = false;
  const { syncer, board, tick } = setup([
    fakeAdapter('trendyol', () => ({
      lines: split
        ? [
            line({ rawStatus: 'UnPacked', sourceModifiedAt: NOW }),
            line({ packageId: 'P2', lineId: 'L2', quantity: 1, sourceModifiedAt: NOW }),
            line({ packageId: 'P3', lineId: 'L3', quantity: 1, sourceModifiedAt: NOW }),
          ]
        : [line()],
    })),
  ]);
  await syncer.syncAll();
  assert.equal(board().groups[0]?.approvalQty, 2);
  split = true;
  tick();
  await syncer.syncAll();
  assert.equal(board().groups[0]?.approvalQty, 2);
  assert.equal(board().groups[0]?.lines.length, 2);
});

test('statü işlemdeye geçince onay bekleyenden düşer, iptal olunca panelden çıkar', async () => {
  let status = 'Created';
  const { syncer, board, tick } = setup([fakeAdapter('trendyol', () => ({ lines: [line({ rawStatus: status })] }))]);
  await syncer.syncAll();
  assert.equal(board().counts.approval.qty, 2);
  status = 'Picking';
  tick();
  await syncer.syncAll();
  assert.equal(board().counts.approval.qty, 0);
  assert.equal(board().counts.processing.qty, 2);
  status = 'Cancelled';
  tick();
  await syncer.syncAll();
  assert.equal(board().groups.length, 0);
});

test('anlık görüntüde listeden çıkan Hepsiburada kalemi LISTE_DISI olur', async () => {
  let lines = [line({ marketplace: 'hepsiburada', packageId: '', rawStatus: 'Open' })];
  const { syncer, board, tick } = setup([fakeAdapter('hepsiburada', () => ({ lines, isSnapshot: true }))]);
  await syncer.syncAll();
  assert.equal(board().counts.approval.qty, 2);
  lines = [];
  tick();
  await syncer.syncAll();
  assert.equal(board().counts.approval.qty, 0);
  assert.equal(board().counts.offList.lines, 1);
});

test('başarısız çekim mevcut veriyi bozmaz ve hata panelde görünür', async () => {
  let fail = false;
  const adapter: Adapter = {
    marketplace: 'hepsiburada',
    isConfigured: () => true,
    testConnection: async () => {},
    fetchLines: async () => {
      if (fail) throw new Error('hepsiburada isteği reddetti (401)');
      return { lines: [line({ marketplace: 'hepsiburada', packageId: '', rawStatus: 'Open' })], skipped: 0, isSnapshot: true };
    },
  };
  const { syncer, board, tick } = setup([adapter]);
  await syncer.syncAll();
  fail = true;
  tick();
  await syncer.syncAll();

  const result = board();
  assert.equal(result.counts.approval.qty, 2, 'hata anlık görüntü sayılmamalı');
  const health = result.health.find((h) => h.marketplace === 'hepsiburada');
  assert.equal(health?.state, 'error');
  assert.match(health?.lastError ?? '', /401/);
  assert.ok(health?.lastSuccessAt, 'son başarılı çekim korunur');
  assert.equal(health?.failCount, 1);
  assert.ok(health?.failingSince, 'hata dizisinin başlangıcı');

  tick();
  await syncer.syncAll();
  const again = board().health.find((h) => h.marketplace === 'hepsiburada');
  assert.equal(again?.failCount, 2, 'art arda hatalar sayılır');
  assert.equal(again?.failingSince, health?.failingSince, 'başlangıç ilk hatada kalır');

  fail = false;
  tick();
  await syncer.syncAll();
  const fixed = board().health.find((h) => h.marketplace === 'hepsiburada');
  assert.equal(fixed?.failCount, 0, 'başarılı çekim diziyi sıfırlar');
  assert.equal(fixed?.failingSince, null);
});

test('bir pazaryeri hata verse diğeri çalışır', async () => {
  const broken: Adapter = {
    marketplace: 'n11',
    isConfigured: () => true,
    testConnection: async () => {},
    fetchLines: async () => {
      throw new Error('kopma');
    },
  };
  const { syncer, board } = setup([broken, fakeAdapter('trendyol', () => ({ lines: [line()] }))]);
  await syncer.syncAll();
  assert.equal(board().counts.approval.qty, 2);
});

test('çekim sürerken ikinci çekim başlamaz', async () => {
  let calls = 0;
  let release: () => void = () => {};
  const slow: Adapter = {
    marketplace: 'trendyol',
    isConfigured: () => true,
    testConnection: async () => {},
    fetchLines: async () => {
      calls++;
      await new Promise<void>((resolve) => (release = resolve));
      return { lines: [], skipped: 0, isSnapshot: false };
    },
  };
  const { syncer } = setup([slow]);
  const first = syncer.syncAll();
  await syncer.syncAll();
  assert.equal(calls, 1);
  release();
  await first;
});

test('stok koduna göre pazaryerleri arası toplanır, en acil termin öne çıkar', async () => {
  const { syncer, board } = setup([
    fakeAdapter('trendyol', () => ({ lines: [line({ quantity: 2, deadlineAt: NOW - HOUR })] })),
    fakeAdapter('n11', () => ({
      lines: [
        line({ marketplace: 'n11', packageId: 'N1', lineId: 'NL', quantity: 3, rawStatus: 'Picking', deadlineAt: NOW + HOUR }),
        line({ marketplace: 'n11', packageId: 'N2', lineId: 'NL2', rawStockCode: 'RMK-2', deadlineAt: NOW + 72 * HOUR }),
      ],
    })),
  ]);
  await syncer.syncAll();
  const result = board();
  assert.equal(result.groups[0]?.sku, 'RMK-1');
  assert.equal(result.groups[0]?.approvalQty, 2);
  assert.equal(result.groups[0]?.processingQty, 3);
  assert.deepEqual(result.groups[0]?.qtyByMarketplace, { trendyol: 2, n11: 3 });
  assert.equal(result.groups[0]?.worstUrgency, 'GECIKMIS');
  assert.equal(result.counts.GECIKMIS.qty, 2);
  assert.equal(result.counts.BUGUN.qty, 3);
  assert.equal(result.groups[1]?.sku, 'RMK-2');
});

test('ödeme bekleyen sipariş gecikme sayacına ve toplama adedine girmez', async () => {
  const { syncer, board } = setup([
    fakeAdapter('trendyol', () => ({ lines: [line({ rawStatus: 'Awaiting', deadlineAt: NOW - HOUR })] })),
  ]);
  await syncer.syncAll();
  const result = board();
  assert.equal(result.counts.GECIKMIS.qty, 0);
  assert.equal(result.counts.payment.qty, 2);
  assert.equal(result.groups[0]?.approvalQty, 0);
  assert.equal(result.groups[0]?.otherQty, 2);
});

test('tanınmayan statü ve stok kodu olmayan kalem görünür kalır', async () => {
  const { syncer, board } = setup([
    fakeAdapter('trendyol', () => ({
      lines: [line({ rawStatus: 'Repack' }), line({ packageId: 'P2', lineId: 'L2', rawStockCode: '' })],
    })),
  ]);
  await syncer.syncAll();
  const result = board();
  assert.equal(result.counts.unknown.lines, 1);
  const noCode = result.groups.find((g) => g.sku === NO_CODE_GROUP);
  assert.equal(noCode?.needsMapping, true);
});

test('eşleme farklı kodları tek ana kodda toplar', async () => {
  const { db, syncer, board } = setup([
    fakeAdapter('trendyol', () => ({ lines: [line({ rawStockCode: 'TY-KOD' })] })),
    fakeAdapter('hepsiburada', () => ({
      lines: [line({ marketplace: 'hepsiburada', packageId: '', rawStatus: 'Open', rawStockCode: 'HB:HBV1', quantity: 1 })],
    })),
  ]);
  await syncer.syncAll();
  assert.equal(board().groups.length, 2);
  const insert = db.prepare('INSERT INTO sku_map (marketplace, raw_stock_code, master_sku, updated_at) VALUES (?, ?, ?, ?)');
  insert.run('trendyol', 'TY-KOD', 'RMK-ANA', NOW);
  insert.run('hepsiburada', 'HB:HBV1', 'RMK-ANA', NOW);
  const result = board();
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0]?.approvalQty, 3);
  assert.equal(result.groups[0]?.needsMapping, false);
});

test('yanıtta artık gelmeyen eski tanınmayan kayıtlar yeni kurala göre düzelir, diğerlerine dokunulmaz', () => {
  const { db } = setup([]);
  const insert = db.prepare(`INSERT INTO order_lines VALUES ('trendyol','p',?,'o','s','n',1,?,?,NULL,NULL,NULL,NULL,1,1,'','','',NULL,NULL,NULL,NULL)`);
  insert.run('a', 'UnDeliveredAndReturned', 'BILINMIYOR');
  insert.run('b', 'ReadyToShip', 'BILINMIYOR');
  insert.run('c', 'HalaBilinmeyen', 'BILINMIYOR');
  // Hepsiburada listesinden çıkmış gibi işaretlenmiş kayıt geri alınmamalı
  insert.run('d', 'Picking', 'LISTE_DISI');

  assert.equal(reclassifyUnknown(db), 2);
  const status = (id: string) =>
    (db.prepare('SELECT panel_status s FROM order_lines WHERE line_id = ?').get(id) as { s: string }).s;
  assert.equal(status('a'), 'KAPANDI');
  assert.equal(status('b'), 'ONAY_BEKLIYOR');
  assert.equal(status('c'), 'BILINMIYOR');
  assert.equal(status('d'), 'LISTE_DISI');
  assert.equal(reclassifyUnknown(db), 0);
});

test('şema geçersiz veriyi kabul etmez', () => {
  const { db } = setup([]);
  const insert = db.prepare(`INSERT INTO order_lines VALUES ('trendyol','p','l','o','s','n',?,'r',?,NULL,NULL,NULL,NULL,1,1,'','','',NULL,NULL,NULL,NULL)`);
  assert.throws(() => insert.run(0, 'ISLEMDE'));
  assert.throws(() => insert.run(1, 'UYDURMA'));
  assert.throws(() =>
    db.prepare(`INSERT INTO sku_map VALUES ('uydurma','a','b',1)`).run(),
  );
});

test('kapanmada yarım kalan çekim açılışta hata olarak işaretlenir', () => {
  const dir = mkdtempSync(join(tmpdir(), 'remaks-test-'));
  const path = join(dir, 'test.db');
  try {
    const first = openDb(path);
    first.prepare(`INSERT INTO sync_runs (marketplace, started_at, status) VALUES ('n11', 1, 'running')`).run();
    first.close();

    const second = openDb(path);
    const row = second.prepare(`SELECT status, error FROM sync_runs`).get() as { status: string; error: string };
    second.close();
    assert.equal(row.status, 'error');
    assert.match(row.error, /kapandı/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
