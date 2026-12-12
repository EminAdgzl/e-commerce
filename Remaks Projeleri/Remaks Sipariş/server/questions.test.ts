import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from './db.ts';
import { customerKeyOf, listQuestions, productUrlOf, upsertQuestions, type Question } from './questions.ts';
import { otherQuestionsOf, questionsByCustomer } from '../web/src/view.ts';

const HOUR = 3_600_000;

function question(overrides: Partial<Question> = {}): Question {
  return {
    marketplace: 'trendyol',
    questionId: 'S1',
    stockCode: 'KOD-1',
    productName: 'Ürün',
    productUrl: '',
    text: 'Montaj dahil mi?',
    status: 'BEKLIYOR',
    answerText: null,
    askedAt: 1_000,
    answerDeadlineAt: 10 * HOUR,
    answeredAt: null,
    ...overrides,
  };
}

test('aynı soru yeniden çekilirse kopya oluşmaz, son hali kalır', () => {
  const db = openDb(':memory:');
  upsertQuestions(db, [question()], 1_000);
  upsertQuestions(db, [question({ status: 'CEVAPLANDI', answerText: 'Evet', answeredAt: 2_000 })], 2_000);

  const rows = listQuestions(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.status, 'CEVAPLANDI');
  assert.equal(rows[0]!.answerText, 'Evet');
  const seen = db.prepare('SELECT first_seen_at AS first, last_seen_at AS last FROM questions').get() as { first: number; last: number };
  assert.deepEqual({ ...seen }, { first: 1_000, last: 2_000 });
});

test('aynı soru numarası iki mağazada ayrı kayıt olur', () => {
  const db = openDb(':memory:');
  upsertQuestions(db, [question(), question({ marketplace: 'trendyol_modaks' })], 1_000);
  assert.equal(listQuestions(db).length, 2);
});

test('liste önce bekleyenleri, süresi en yakını en üstte gösterir', () => {
  const db = openDb(':memory:');
  upsertQuestions(
    db,
    [
      question({ questionId: 'cevapli', status: 'CEVAPLANDI', answerDeadlineAt: HOUR }),
      question({ questionId: 'suresiz', answerDeadlineAt: null }),
      question({ questionId: 'gec', answerDeadlineAt: 20 * HOUR }),
      question({ questionId: 'yakin', answerDeadlineAt: 2 * HOUR }),
    ],
    1_000,
  );
  assert.deepEqual(listQuestions(db).map((q) => q.questionId), ['yakin', 'gec', 'suresiz', 'cevapli']);
});

test('tanınmayan statü veritabanına yazılamaz', () => {
  const db = openDb(':memory:');
  assert.throws(() => upsertQuestions(db, [question({ status: 'YOK' as Question['status'] })], 1_000));
  assert.equal(listQuestions(db).length, 0);
});

test('ürün sayfası adresi: yalnızca pazaryerinin kendi alan adı, ürün kodundan kurulan adresler', () => {
  assert.equal(productUrlOf.trendyol('https://www.trendyol.com/ty/ty-p-4692542?merchantId=107554'), 'https://www.trendyol.com/ty/ty-p-4692542?merchantId=107554');
  assert.equal(productUrlOf.trendyol('https://kotu.example.com/ty-p-1'), '');
  assert.equal(productUrlOf.trendyol('javascript:alert(1)'), '');
  assert.equal(productUrlOf.trendyol('http://www.trendyol.com/ty-p-1'), '');
  assert.equal(productUrlOf.hepsiburada('HBCV00007DASR3'), 'https://www.hepsiburada.com/-p-HBCV00007DASR3');
  assert.equal(productUrlOf.hepsiburada('a/b'), '');
  assert.equal(productUrlOf.n11('641732746'), 'https://urun.n11.com/urun/urun-P641732746');
  assert.equal(productUrlOf.n11('abc'), '');
  assert.equal(productUrlOf.pazarama('RMTY0000780'), 'https://www.pazarama.com/urun-p-RMTY0000780');
  assert.equal(productUrlOf.pazarama(''), '');
});

test('ürün adresi saklanır; sonraki çekim adres vermezse eskisi kalır', () => {
  const db = openDb(':memory:');
  upsertQuestions(db, [question({ productUrl: 'https://www.hepsiburada.com/-p-HBCV1' })], 2_000);
  upsertQuestions(db, [question({ productUrl: '' })], 3_000);
  assert.equal(listQuestions(db)[0]?.productUrl, 'https://www.hepsiburada.com/-p-HBCV1');
});
test('müşteri kodu: numara saklanmaz, aynı pazaryerinde mağazalar arası eşlenir, gizli numara eşlenmez', () => {
  const secret = new Uint8Array(32).fill(7);
  const a = customerKeyOf(secret, 'trendyol', '123456');
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.equal(customerKeyOf(secret, 'trendyol_modaks', '123456'), a);
  assert.notEqual(customerKeyOf(secret, 'hepsiburada', '123456'), a);
  assert.notEqual(customerKeyOf(new Uint8Array(32).fill(8), 'trendyol', '123456'), a);
  assert.equal(customerKeyOf(secret, 'n11', 'Ali@Ornek.com'), customerKeyOf(secret, 'n11', 'ali@ornek.com'));
  for (const masked of ['', '0', 'GIZLI', 'a***@x.com', undefined]) assert.equal(customerKeyOf(secret, 'pazarama', masked), '');

  const db = openDb(':memory:');
  upsertQuestions(db, [question({ questionId: 'S1', customerRef: '9876543' }), question({ questionId: 'S2', marketplace: 'trendyol_modaks', customerRef: '9876543' }), question({ questionId: 'S3', customerRef: '111' })], 2_000);
  const rows = listQuestions(db);
  const key = rows.find((q) => q.questionId === 'S1')!.customerKey!;
  assert.match(key, /^[0-9a-f]{16}$/);
  assert.equal(rows.find((q) => q.questionId === 'S2')!.customerKey, key);
  assert.notEqual(rows.find((q) => q.questionId === 'S3')!.customerKey, key);
  // Numara veritabanının hiçbir yerinde yok.
  const dump = JSON.stringify(db.prepare('SELECT * FROM questions').all());
  assert.ok(!dump.includes('9876543'));
  // Sonraki çekim numara vermezse kod korunur.
  upsertQuestions(db, [question({ questionId: 'S1' })], 3_000);
  assert.equal(listQuestions(db).find((q) => q.questionId === 'S1')!.customerKey, key);

  const byCustomer = questionsByCustomer(listQuestions(db));
  const s1 = listQuestions(db).find((q) => q.questionId === 'S1')!;
  assert.deepEqual(otherQuestionsOf(byCustomer, s1).map((q) => q.questionId), ['S2']);
  assert.deepEqual(otherQuestionsOf(byCustomer, { ...s1, customerKey: '' }), []);
});