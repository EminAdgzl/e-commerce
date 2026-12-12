import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../db.ts';
import { createHttpGet, type HttpGet } from '../http-client.ts';
import { listQuestions } from '../questions.ts';
import { createSyncer } from '../sync.ts';
import { withStore } from './common.ts';
import { createHepsiburadaAdapter, hepsiburadaExpireDate, parseHepsiburadaQuestion } from './hepsiburada.ts';
import { createIdefixAdapter, parseIdefixQuestion } from './idefix.ts';
import { createKoctasAdapter, parseMiraklThread } from './koctas.ts';
import { createN11Adapter, parseN11Question } from './n11.ts';
import { createPazaramaAdapter, parsePazaramaQuestion } from './pazarama.ts';
import { createPttavmAdapter } from './pttavm.ts';
import { createTrendyolAdapter } from './trendyol.ts';

const NOW = Date.parse('2026-11-07T12:00:00+03:00');

/** Yazma isteklerini kaydeder; 5xx verirse aynı istek yeniden denenmemeli. */
function recorder(respond: (url: string, method: string) => Response = () => Response.json({})) {
  const calls: Array<{ url: string; method: string; body: string; headers: Record<string, string> }> = [];
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ url, method, body: String(init.body ?? ''), headers: init.headers as Record<string, string> });
    return respond(url, method);
  }) as unknown as typeof fetch;
  return { calls, http: createHttpGet({ fetchImpl, sleep: async () => {} }) };
}

const ANSWER = 'Evet, montaj dahil & ücretsiz <kargo>';

test('n11 cevabı SOAP ile gider, metin XML içinde kaçırılır, başarısız yanıt hata olur', async () => {
  const ok = recorder(() => new Response('<result><status>success</status></result>'));
  await createN11Adapter({ appKey: 'k', appSecret: 's', deadlineShiftMs: 0 }, ok.http, 0, 0).answerQuestion!('114', ANSWER);
  assert.equal(ok.calls.length, 1);
  assert.ok(ok.calls[0]!.body.includes('<sch:SaveProductAnswerRequest>'));
  assert.ok(ok.calls[0]!.body.includes('<productQuestionId>114</productQuestionId>'));
  assert.ok(ok.calls[0]!.body.includes('<answer>Evet, montaj dahil &amp; ücretsiz &lt;kargo&gt;</answer>'));

  const bad = recorder(() => new Response('<result><status>failure</status><errorMessage>Soru kapalı</errorMessage></result>'));
  await assert.rejects(createN11Adapter({ appKey: 'k', appSecret: 's', deadlineShiftMs: 0 }, bad.http, 0, 0).answerQuestion!('114', ANSWER), /Soru kapalı/);
});

test('Pazarama cevabı PUT ile tek deneme gider, success false hata olur', async () => {
  const config = { clientId: 'i', clientSecret: 's', baseUrl: 'https://pz.test', tokenUrl: 'https://g.test/t' };
  const token = (url: string) => (url.endsWith('/t') ? Response.json({ data: { accessToken: 'T' } }) : null);
  const ok = recorder((url) => token(url) ?? Response.json({ data: false, success: true }));
  await createPazaramaAdapter(config, ok.http, 0).answerQuestion!('q1', ANSWER);
  const call = ok.calls.find((c) => c.url.endsWith('/QuestionAnswer/sellerAnswer'))!;
  assert.equal(call.method, 'PUT');
  assert.deepEqual(JSON.parse(call.body), { questionId: 'q1', text: ANSWER });

  const bad = recorder((url) => token(url) ?? Response.json({ success: false }));
  await assert.rejects(createPazaramaAdapter(config, bad.http, 0).answerQuestion!('q1', ANSWER), /kabul etmedi/);

  const down = recorder((url) => token(url) ?? new Response('', { status: 503 }));
  await assert.rejects(createPazaramaAdapter(config, down.http, 0).answerQuestion!('q1', ANSWER));
  assert.equal(down.calls.filter((c) => c.url.includes('sellerAnswer')).length, 1);
});

test('İdefix cevabı answer_body ile gider', async () => {
  const { calls, http } = recorder();
  await createIdefixAdapter({ vendorId: '3', apiKey: 'k', apiSecret: 's', baseUrl: 'https://idf.test' }, http, 0).answerQuestion!('9', ANSWER);
  assert.equal(calls[0]!.url, 'https://idf.test/pim/vendor/3/question/9/answer');
  assert.equal(calls[0]!.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0]!.body), { answer_body: ANSWER });
});

test('Hepsiburada cevabı multipart Answer alanıyla, merchantId başlığıyla ve doğru ortama gider', async () => {
  const { calls, http } = recorder();
  const config = { merchantId: 'm', username: 'u', password: 'p', userAgent: 'ua', baseUrl: 'https://oms-external-sit.hepsiburada.com' };
  await createHepsiburadaAdapter(config, http).answerQuestion!('55', ANSWER);
  assert.equal(calls[0]!.url, 'https://api-asktoseller-merchant-sit.hepsiburada.com/api/v1.0/issues/55/answer');
  assert.equal(calls[0]!.headers.merchantId, 'm');
  assert.match(calls[0]!.headers['Content-Type']!, /^multipart\/form-data; boundary=/);
  assert.ok(calls[0]!.body.includes('name="Answer"'));
  assert.ok(calls[0]!.body.includes(ANSWER));
});

test('Koçtaş cevabı müşteriye adreslenir, müşteri kimliği diziden okunur, gönderim tek kez yapılır', async () => {
  const { calls, http } = recorder((_url, method) =>
    method === 'GET' ? Response.json({ authorized_participants: [{ type: 'SHOP', id: 'S' }, { type: 'CUSTOMER', id: 'C9', display_name: 'GIZLI' }] }) : Response.json({ message_id: 'x' }, { status: 201 }),
  );
  await createKoctasAdapter({ apiKey: 'A', baseUrl: 'https://kt.test' }, http, 0).answerQuestion!('T1', ANSWER);
  const post = calls.find((c) => c.method === 'POST')!;
  assert.equal(post.url, 'https://kt.test/api/inbox/threads/T1/message');
  assert.match(post.headers['Content-Type']!, /^multipart\/form-data/);
  assert.ok(post.body.includes('name="message_input"'));
  assert.ok(post.body.includes('Content-Type: application/json'));
  assert.ok(post.body.includes(JSON.stringify({ body: ANSWER, to: [{ type: 'CUSTOMER', id: 'C9' }] })));
  assert.equal(calls.filter((c) => c.method === 'POST').length, 1);
});

test('her pazaryerinin cevap sınırı kendine göredir, PttAVM cevap göndermez', () => {
  const http: HttpGet = async () => ({});
  assert.deepEqual(createTrendyolAdapter({ sellerId: '1', apiKey: 'k', apiSecret: 's', deadlineShiftMs: 0 }, http, 0).answerLimits, { min: 10, max: 2000 });
  assert.deepEqual(createN11Adapter({ appKey: 'k', appSecret: 's', deadlineShiftMs: 0 }, http, 0, 0).answerLimits, { min: 1, max: 2048 });
  const ptt = createPttavmAdapter({ apiKey: 'k', accessToken: 't', baseUrl: 'https://p.test' }, http);
  assert.equal(ptt.answerQuestion, undefined);
  assert.equal(ptt.fetchQuestions, undefined);
});

test('Hepsiburada: son tarih expireDate alanından gelir, stok kodu ve müşteri ayrımı doğru', () => {
  const question = parseHepsiburadaQuestion({
    issueNumber: 55,
    status: 'WaitingForAnswer',
    createdAt: '2026-11-07T10:00:00',
    expireDate: '2026-11-09T18:00:00',
    customerId: 'GIZLI-MUSTERI',
    lastContent: 'son metin',
    conversations: [{ from: 'Customer', content: 'Montaj var mı?', createdAt: '2026-11-07T10:00:00' }],
    product: { sku: 'HBV1', name: 'Koltuk', stockCode: 'RMK-1' },
  });
  assert.equal(question?.text, 'Montaj var mı?');
  assert.equal(question?.stockCode, 'RMK-1');
  assert.equal(question?.answerDeadlineAt, Date.parse('2026-11-09T18:00:00+03:00'));
  // Müşteri numarası yalnızca koda çevrilmek için customerRef'te; başka alana girmez, kaydedilmez.
  assert.equal(question?.customerRef, 'GIZLI-MUSTERI');
  assert.ok(!JSON.stringify({ ...question, customerRef: undefined }).includes('GIZLI'));
  const answered = parseHepsiburadaQuestion({
    issueNumber: 56, status: 'Answered', createdAt: '2026-11-07T10:00:00', expireDate: '2026-11-09T18:00:00',
    conversations: [{ from: 'Customer', content: 'S' }, { from: 'Merchant', content: 'Evet', createdAt: '2026-11-07T11:00:00' }],
  });
  assert.equal(answered?.status, 'CEVAPLANDI');
  assert.equal(answered?.answerText, 'Evet');
  assert.equal(answered?.answerDeadlineAt, null);
  assert.equal(parseHepsiburadaQuestion({ issueNumber: 1, status: 'AutoClosed', createdAt: '2026-11-07T10:00:00' })?.status, 'KAPANDI');
});

test('Hepsiburada: gece yarısı gelen süre Türkiye saatidir, saati olan süre UTC olarak okunur', () => {
  // Canlı yanıttan: panel bu soruyu 10 Kasım 00:00 değil 9 Kasım gece yarısı gösteriyor.
  assert.equal(hepsiburadaExpireDate('2026-11-10T00:00:00Z'), Date.parse('2026-11-10T00:00:00+03:00'));
  assert.equal(hepsiburadaExpireDate('2026-11-10T00:00:00.000Z'), Date.parse('2026-11-10T00:00:00+03:00'));
  assert.equal(hepsiburadaExpireDate('2026-11-10T07:33:20.292Z'), Date.parse('2026-11-10T07:33:20.292Z'));
  assert.equal(hepsiburadaExpireDate(null), null);
  const createdAt = parseHepsiburadaQuestion({ issueNumber: 1, status: 'WaitingForAnswer', createdAt: '2026-11-08T20:43:44.087Z', expireDate: '2026-11-10T00:00:00Z', lastContent: 'S' });
  assert.equal(createdAt?.askedAt, Date.parse('2026-11-08T23:43:44.087+03:00'));
});

test('Hepsiburada: test bilgisi test soru adresine, canlı bilgi canlı adrese gider, merchantId başlıkta', async () => {
  const urls: string[] = [];
  const headers: Record<string, string>[] = [];
  const http: HttpGet = async (url, h) => {
    urls.push(url);
    headers.push(h);
    return [];
  };
  const config = { merchantId: 'm', username: 'u', password: 'p', userAgent: 'ua' };
  const wrapped = await createHepsiburadaAdapter({ ...config, baseUrl: 'https://oms.test' }, async (url) =>
    url.includes('status=1')
      ? { data: [{ issueNumber: 1, status: 'WaitingForAnswer', createdAt: '2026-11-07T10:00:00', lastContent: 'S' }], currentPage: 1, totalItemCount: 1 }
      : { data: null, totalItemCount: 0 },
  ).fetchQuestions!(NOW);
  assert.equal(wrapped.questions.length, 1);
  await createHepsiburadaAdapter({ ...config, baseUrl: 'https://oms-external-sit.hepsiburada.com' }, http).fetchQuestions!(NOW);
  await createHepsiburadaAdapter({ ...config, baseUrl: 'https://oms-external.hepsiburada.com' }, http).fetchQuestions!(NOW);
  assert.ok(urls[0]!.startsWith('https://api-asktoseller-merchant-sit.hepsiburada.com/api/v1.0/issues?status=1'));
  assert.ok(urls[3]!.startsWith('https://api-asktoseller-merchant.hepsiburada.com/api/v1.0/issues?status=1'));
  assert.equal(headers[0]!.merchantId, 'm');
});

test('İdefix: cevap yoksa bekliyor, cevap varsa cevaplandı, arşivliyse kapandı, müşteri adı alınmaz', () => {
  const raw = { id: 9, question: 'Renk?', createdAt: '2025-05-20T16:35:27+03:00', product: 'Masa', vendorStockCode: 'RMK-9', barcode: 'B', customerName: 'GIZLI', productQuestionAnswer: [] };
  const waiting = parseIdefixQuestion(raw);
  assert.equal(waiting?.status, 'BEKLIYOR');
  assert.equal(waiting?.stockCode, 'RMK-9');
  assert.equal(waiting?.productName, 'Masa');
  assert.ok(!JSON.stringify(waiting).includes('GIZLI'));
  assert.equal(parseIdefixQuestion({ ...raw, productQuestionAnswer: [{ answerBody: 'Beyaz' }] })?.answerText, 'Beyaz');
  assert.equal(parseIdefixQuestion({ ...raw, isArchived: true })?.status, 'KAPANDI');
});

test('Koçtaş: müşteri mesajı soru olur, satıcı cevabı ayrılır, operatör yazışması soru sayılmaz', () => {
  const thread = {
    id: 'T1',
    entities: [{ id: 'O1', label: 'Masa', type: 'MMP_OFFER' }],
    customer_organization: { display_name: 'GIZLI' },
    metadata: { shop_reply_needed_since: '2026-11-07T08:00:00Z' },
    messages: [{ body: 'Stok var mı?', date_created: '2026-11-07T08:00:00Z', from: { type: 'CUSTOMER_USER', display_name: 'GIZLI' } }],
  };
  const waiting = parseMiraklThread(thread);
  assert.equal(waiting?.status, 'BEKLIYOR');
  assert.equal(waiting?.text, 'Stok var mı?');
  assert.equal(waiting?.productName, 'Masa');
  assert.ok(!JSON.stringify(waiting).includes('GIZLI'));
  const answered = parseMiraklThread({
    ...thread,
    metadata: { shop_reply_needed_since: null },
    messages: [...thread.messages, { body: 'Var', date_created: '2026-11-07T09:00:00Z', from: { type: 'SHOP_USER' } }],
  });
  assert.equal(answered?.status, 'CEVAPLANDI');
  assert.equal(answered?.answerText, 'Var');
  assert.equal(parseMiraklThread({ id: 'T2', messages: [{ body: 'x', from: { type: 'OPERATOR_USER' } }] }), null);
});

test('Pazarama: detaydan soru üretilir, statüler eşlenir, müşteri bilgisi alınmaz', () => {
  const detail = { questionId: 'q1', question: 'Kargo?', questionDate: '2025-08-25T18:45:42.773', questionStatus: 0, barcode: '868', productName: 'Pantolon', maskedUserName: 'GIZLI', userId: 'GIZLI' };
  const question = parsePazaramaQuestion(detail);
  assert.equal(question?.status, 'BEKLIYOR');
  assert.equal(question?.stockCode, '868');
  assert.equal(question?.customerRef, 'GIZLI');
  assert.ok(!JSON.stringify({ ...question, customerRef: undefined }).includes('GIZLI'));
  assert.equal(parsePazaramaQuestion({ ...detail, questionStatus: 1 })?.status, 'CEVAPLANDI');
  assert.equal(parsePazaramaQuestion({ ...detail, questionStatus: 3 })?.status, 'KAPANDI');
});

test('Pazarama: detay durum değişmedikçe yeniden istenmez, listeden çıkan bekleyen soru kapanır', async () => {
  let list: Array<{ questionId: string; questionStatus: number }> = [{ questionId: 'q1', questionStatus: 0 }, { questionId: 'q2', questionStatus: 0 }];
  let detailCalls = 0;
  const http: HttpGet = async (url) => {
    if (url.endsWith('/connect/token')) return { data: { accessToken: 'T' } };
    if (url.includes('getApprovalAnswerById')) {
      detailCalls++;
      const id = new URL(url).searchParams.get('questionId');
      return { data: { questionId: id, question: 'S', questionDate: '2026-11-07T10:00:00', questionStatus: 0 } };
    }
    return { data: { approvalAnswersByMerchant: list, pageResponse: { totalCount: list.length, totalPages: 1 } } };
  };
  const adapter = withStore(createPazaramaAdapter({ clientId: 'i', clientSecret: 's', baseUrl: 'https://pz.test', tokenUrl: 'https://g.test/connect/token' }, http, 0), 'pazarama');
  const db = openDb(':memory:');
  let clock = NOW;
  const syncer = createSyncer(db, [adapter], () => clock);

  await syncer.syncQuestions(adapter);
  await syncer.syncQuestions(adapter);
  assert.equal(detailCalls, 2);
  list = [{ questionId: 'q1', questionStatus: 0 }];
  clock += 60_000;
  await syncer.syncQuestions(adapter);
  const byId = Object.fromEntries(listQuestions(db).map((q) => [q.questionId, q.status]));
  assert.deepEqual(byId, { q1: 'BEKLIYOR', q2: 'KAPANDI' });
});

const n11Item = '<productQuestion><answer></answer><id>114</id><productId>730</productId><productTitle>Fincan &amp; Takım</productTitle><question>Kargo nasıl?</question></productQuestion>';
const n11Detail = '<result><status>success</status></result><productQuestion><questionDate>2026-11-05</questionDate><answeredDate></answeredDate><email>GIZLI</email><fullName>GIZLI</fullName><status>OPEN</status></productQuestion>';

test('n11: XML okunur, tarih gün başı İstanbul saatidir, ad alınmaz, e-posta yalnızca müşteri kodu için', () => {
  const question = parseN11Question(n11Item, n11Detail);
  assert.equal(question?.questionId, '114');
  assert.equal(question?.productName, 'Fincan & Takım');
  assert.equal(question?.status, 'BEKLIYOR');
  assert.equal(question?.askedAt, Date.parse('2026-11-05T00:00:00+03:00'));
  // E-posta yalnızca müşteri koduna çevrilmek için customerRef'te; ad hiç alınmaz.
  assert.ok(!JSON.stringify({ ...question, customerRef: undefined }).includes('GIZLI'));
});

test('n11: liste ve detay SOAP ile okunur, anahtar XML içinde kaçırılır, başarısız yanıt hata olur', async () => {
  const bodies: string[] = [];
  const http: HttpGet = async (_url, _headers, post) => {
    const body = String(post!.body);
    bodies.push(body);
    if (body.includes('GetProductQuestionDetailRequest')) return n11Detail;
    const open = body.includes('<status>OPEN</status>');
    return `<result><status>success</status></result>${open ? n11Item : ''}<pagingData><pageCount>${open ? 1 : 0}</pageCount></pagingData>`;
  };
  const adapter = createN11Adapter({ appKey: 'a&b', appSecret: 's', deadlineShiftMs: 0 }, http, 0, 0);
  const result = await adapter.fetchQuestions!(NOW);
  assert.equal(result.questions.length, 1);
  assert.ok(bodies[0]!.includes('<appKey>a&amp;b</appKey>'));
  assert.ok(bodies[0]!.includes('<startDate>10/10/2026</startDate>'));
  assert.ok(bodies[0]!.includes('<endDate>07/11/2026</endDate>'));

  const failing = createN11Adapter({ appKey: 'a', appSecret: 's', deadlineShiftMs: 0 }, async () => '<result><status>failure</status><errorMessage>Dakikada 1 kez</errorMessage></result>', 0, 0);
  await assert.rejects(failing.fetchQuestions!(NOW), /Dakikada 1 kez/);
});
