import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../db.ts';
import { createHttpGet, type HttpGet } from '../http-client.ts';
import { listQuestions, markAnswered, questionStatus, upsertQuestions } from '../questions.ts';
import { createSyncer } from '../sync.ts';
import { withStore } from './common.ts';
import { answerDeadline, createTrendyolAdapter, parseTrendyolQuestion } from './trendyol.ts';

const CONFIG = { sellerId: '123', apiKey: 'k', apiSecret: 's', deadlineShiftMs: 0 };
const ASKED = Date.parse('2026-11-04T10:00:00+03:00'); // Çarşamba

const raw = (overrides: Record<string, unknown> = {}) => ({
  id: 77,
  text: 'Montaj dahil mi?',
  status: 'WAITING_FOR_ANSWER',
  creationDate: ASKED,
  productName: 'Koltuk',
  productMainId: 'RMK-1',
  webUrl: 'https://www.trendyol.com/ty/ty-p-4692542?merchantId=123',
  userName: 'Ayşe Yılmaz',
  customerId: 999,
  ...overrides,
});

test('soru ortak biçime çevrilir, müşteri bilgisi alınmaz', () => {
  const question = parseTrendyolQuestion(raw());
  assert.deepEqual(question, {
    marketplace: 'trendyol',
    questionId: '77',
    stockCode: 'RMK-1',
    productName: 'Koltuk',
    productUrl: 'https://www.trendyol.com/ty/ty-p-4692542?merchantId=123',
    text: 'Montaj dahil mi?',
    status: 'BEKLIYOR',
    answerText: null,
    askedAt: ASKED,
    answerDeadlineAt: answerDeadline(ASKED),
    answeredAt: null,
    customerRef: '999',
  });
  assert.ok(!JSON.stringify(question).includes('Yılmaz'));
});

test('statüler eşlenir, cevaplı sorunun süresi olmaz, eksik kayıt atlanır', () => {
  const answered = parseTrendyolQuestion(raw({ status: 'ANSWERED', answer: { text: 'Evet', creationDate: ASKED + 5 } }));
  assert.equal(answered?.status, 'CEVAPLANDI');
  assert.equal(answered?.answerText, 'Evet');
  assert.equal(answered?.answeredAt, ASKED + 5);
  assert.equal(answered?.answerDeadlineAt, null);
  for (const status of ['REPORTED', 'REJECTED', 'UNANSWERED']) {
    assert.equal(parseTrendyolQuestion(raw({ status }))?.status, 'KAPANDI');
  }
  assert.equal(parseTrendyolQuestion(raw({ status: 'YENI' })), null);
  assert.equal(parseTrendyolQuestion(raw({ text: '' })), null);
  assert.equal(parseTrendyolQuestion(raw({ creationDate: 0 })), null);
});

test('cevap süresi 12 mesai saatidir: 08.00-20.00 sayılır, gece ve pazar sayılmaz', () => {
  const at = (text: string) => Date.parse(`${text}+03:00`);
  const check = (asked: string, due: string) => assert.equal(answerDeadline(at(asked)), at(due), asked);
  check('2026-11-04T08:00:00', '2026-11-04T20:00:00'); // Çarşamba sabah, aynı gün biter
  check('2026-11-04T10:00:00', '2026-11-05T10:00:00'); // Çarşamba, ertesi gün aynı saat
  check('2026-11-04T23:00:00', '2026-11-05T20:00:00'); // Gece gelen soru sabah 08.00'de başlar
  check('2026-11-04T03:00:00', '2026-11-04T20:00:00'); // Sabaha karşı gelen de aynı gün 08.00'de başlar
  check('2026-11-07T09:53:00', '2026-11-09T09:53:00'); // Cumartesi, pazar atlanır
  check('2026-11-08T14:00:00', '2026-11-09T20:00:00'); // Pazar gelen soru pazartesi başlar
});

test('sorular adım adım çekilir, mağazaya yazılır, tüm sayfalar okunur', async () => {
  const urls: string[] = [];
  const http: HttpGet = async (url) => {
    urls.push(url);
    const parsed = new URL(url);
    if (parsed.searchParams.get('status') !== 'WAITING_FOR_ANSWER') return { content: [], totalPages: 0 };
    const page = Number(parsed.searchParams.get('page'));
    return { content: [raw({ id: `${parsed.searchParams.get('startDate')}-${page}` }), { bozuk: true }], totalPages: 2 };
  };
  const adapter = withStore(createTrendyolAdapter(CONFIG, http, 0), 'trendyol_modaks');
  const result = await adapter.fetchQuestions!(ASKED);

  assert.equal(result.questions.length, 4); // iki pencere, ikişer sayfa
  assert.equal(result.skipped, 4);
  assert.ok(result.questions.every((q) => q.marketplace === 'trendyol_modaks'));
  const first = new URL(urls[0]!);
  assert.equal(first.host + first.pathname, 'apigw.trendyol.com/integration/qna/sellers/123/questions/filter');
  assert.equal(first.searchParams.get('supplierId'), '123');
  assert.equal(first.searchParams.get('size'), '50');
  for (const url of urls) {
    const params = new URL(url).searchParams;
    assert.ok(Number(params.get('endDate')) - Number(params.get('startDate')) <= 14 * 86_400_000);
  }
});

test('cevap tek POST ile gider, sunucu hatasında yeniden gönderilmez', async () => {
  const calls: RequestInit[] = [];
  let url = '';
  const fetchImpl = (async (target: string, init: RequestInit) => {
    url = target;
    calls.push(init);
    return new Response('', { status: 503 });
  }) as unknown as typeof fetch;
  const adapter = createTrendyolAdapter(CONFIG, createHttpGet({ fetchImpl, sleep: async () => {} }), 0);

  await assert.rejects(adapter.answerQuestion!('77', 'Evet, montaj dahildir.'));
  assert.equal(calls.length, 1);
  assert.equal(url, 'https://apigw.trendyol.com/integration/qna/sellers/123/questions/77/answers');
  assert.equal(calls[0]!.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0]!.body as string), { text: 'Evet, montaj dahildir.' });
  assert.equal((calls[0]!.headers as Record<string, string>)['Content-Type'], 'application/json');
});

test('kabul edilen cevabın gövdesi boşsa gönderim başarılı sayılır', async () => {
  const fetchImpl = (async () => new Response('', { status: 200 })) as unknown as typeof fetch;
  const adapter = createTrendyolAdapter(CONFIG, createHttpGet({ fetchImpl, sleep: async () => {} }), 0);
  await adapter.answerQuestion!('77', 'Evet, montaj dahildir.');
});

test('cevaplanan soru işaretlenir, reddedilirse sonraki çekim yeniden bekleyene alır', () => {
  const db = openDb(':memory:');
  const question = parseTrendyolQuestion(raw())!;
  upsertQuestions(db, [question], 1);
  markAnswered(db, 'trendyol', '77', 'Evet, montaj dahildir.', 2);
  assert.equal(questionStatus(db, 'trendyol', '77'), 'CEVAPLANDI');
  assert.equal(listQuestions(db)[0]!.answerDeadlineAt, null);
  upsertQuestions(db, [question], 3);
  assert.equal(questionStatus(db, 'trendyol', '77'), 'BEKLIYOR');
  assert.equal(questionStatus(db, 'trendyol', 'yok'), null);
});

test('soru çekimi hata verirse siparişler etkilenmez, hata mağazaya yazılır', async () => {
  const db = openDb(':memory:');
  const adapter = {
    marketplace: 'trendyol' as const,
    isConfigured: () => true,
    testConnection: async () => {},
    fetchLines: async () => ({ lines: [], skipped: 0, isSnapshot: false }),
    fetchQuestions: async () => {
      throw new Error('soru servisi kapalı');
    },
  };
  const syncer = createSyncer(db, [adapter]);
  await syncer.syncOne(adapter);

  const run = db.prepare('SELECT status FROM sync_runs').get() as { status: string };
  assert.equal(run.status, 'ok');
  assert.deepEqual(syncer.questionSources(), [{ marketplace: 'trendyol', answerLimits: null, lastSuccessAt: null, error: 'soru servisi kapalı' }]);
});

test('API bilgileri çekim sırasında değişirse eski hesabın soruları yazılmaz', async () => {
  const db = openDb(':memory:');
  let syncer: ReturnType<typeof createSyncer>;
  const adapter = {
    marketplace: 'trendyol' as const,
    isConfigured: () => true,
    testConnection: async () => {},
    fetchLines: async () => ({ lines: [], skipped: 0, isSnapshot: false }),
    fetchQuestions: async () => {
      syncer.invalidate('trendyol');
      return { questions: [parseTrendyolQuestion(raw())!], skipped: 0 };
    },
  };
  syncer = createSyncer(db, [adapter]);
  await syncer.syncQuestions(adapter);
  assert.equal(listQuestions(db).length, 0);
});
