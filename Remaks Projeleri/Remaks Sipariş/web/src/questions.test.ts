import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Question } from '../../server/questions.ts';
import { groupQuestions, isStaleWaiting, productLink, questionMarketCounts, searchQuestions } from './view.ts';

function question(overrides: Partial<Question>): Question {
  return {
    marketplace: 'trendyol',
    questionId: 'S',
    stockCode: 'KOD-1',
    productName: 'Koltuk',
    productUrl: '',
    text: 'Montaj dahil mi?',
    status: 'BEKLIYOR',
    answerText: null,
    askedAt: 0,
    answerDeadlineAt: null,
    answeredAt: null,
    ...overrides,
  };
}

test('sorular süresine göre günlere ayrılır, sıra bozulmaz, cevaplananlar sorulduğu güne gider', () => {
  const now = Date.parse('2026-11-07T12:00:00+03:00');
  const at = (text: string) => Date.parse(`${text}+03:00`);
  const groups = groupQuestions(
    [
      question({ questionId: 'gec', answerDeadlineAt: at('2026-11-07T09:00:00') }),
      question({ questionId: 'bugun', answerDeadlineAt: at('2026-11-07T20:00:00') }),
      question({ questionId: 'yarin', answerDeadlineAt: at('2026-11-08T09:00:00') }),
      question({ questionId: 'sonra', answerDeadlineAt: at('2026-11-11T09:00:00') }),
      question({ questionId: 'sonra2', answerDeadlineAt: at('2026-11-11T22:00:00') }),
      question({ questionId: 'tarihsiz', answerDeadlineAt: null }),
      question({ questionId: 'cevapli', status: 'CEVAPLANDI', askedAt: at('2026-11-06T10:00:00'), answerDeadlineAt: null }),
    ],
    now,
  );
  assert.deepEqual(
    groups.map((g) => [g.label, g.tone, g.questions.map((q) => q.questionId)]),
    [
      ['Süresi geçen', 'late', ['gec']],
      ['Bugün', 'today', ['bugun']],
      ['Yarın', 'plain', ['yarin']],
      ['11 Kasım Çarşamba', 'plain', ['sonra', 'sonra2']],
      ['Son tarih yok', 'plain', ['tarihsiz']],
      ['Dün', 'plain', ['cevapli']],
    ],
  );
});

test('arama stok kodu, ürün, soru ve cevapta Türkçe harf duyarlı çalışır', () => {
  const list = [
    question({ questionId: '1', productName: 'İNCE Masa' }),
    question({ questionId: '2', stockCode: 'RMK-77' }),
    question({ questionId: '3', answerText: 'Kargo ücretsizdir' }),
  ];
  assert.deepEqual(searchQuestions(list, 'ince').map((q) => q.questionId), ['1']);
  assert.deepEqual(searchQuestions(list, ' rmk-77 ').map((q) => q.questionId), ['2']);
  assert.deepEqual(searchQuestions(list, 'ücretsiz').map((q) => q.questionId), ['3']);
  assert.equal(searchQuestions(list, '').length, 3);
});

test('pazaryeri filtresi iki mağazayı birlikte sayar, sorusu olmayan 0 ile görünür, en çok sorusu olan önce gelir', () => {
  const list = [
    question({ marketplace: 'n11', questionId: '1' }),
    question({ marketplace: 'hepsiburada', questionId: '2' }),
    question({ marketplace: 'hepsiburada_modaks', questionId: '3' }),
  ];
  const counts = questionMarketCounts(list);
  assert.deepEqual(counts.slice(0, 3), [
    { base: 'hepsiburada', count: 2 },
    { base: 'n11', count: 1 },
    { base: 'trendyol', count: 0 },
  ]);
  assert.equal(counts.length, 7);
});

test('30 günden eski bekleyen soru ayrılır; son cevap tarihi henüz geçmediyse ayrılmaz', () => {
  const now = Date.parse('2026-11-11T12:00:00+03:00');
  const day = 86_400_000;
  assert.equal(isStaleWaiting(question({ status: 'BEKLIYOR', askedAt: now - 31 * day }), now), true);
  assert.equal(isStaleWaiting(question({ status: 'BEKLIYOR', askedAt: now - 5 * day }), now), false);
  assert.equal(isStaleWaiting(question({ status: 'BEKLIYOR', askedAt: now - 31 * day, answerDeadlineAt: now + day }), now), false);
  assert.equal(isStaleWaiting(question({ status: 'CEVAPLANDI', askedAt: now - 90 * day }), now), false);
});

test('Ürüne git: adres varsa ürün sayfası, yoksa o pazaryerinde ürün adıyla arama', () => {
  assert.deepEqual(productLink(question({ productUrl: 'https://www.hepsiburada.com/-p-HBCV1' })), { url: 'https://www.hepsiburada.com/-p-HBCV1', exact: true });
  assert.deepEqual(productLink(question({ marketplace: 'idefix_modaks', productName: 'Vira Kitaplık' })), {
    url: 'https://www.idefix.com/arama?q=Vira%20Kitapl%C4%B1k',
    exact: false,
  });
  assert.equal(productLink(question({ productName: '  ' })), null);
});