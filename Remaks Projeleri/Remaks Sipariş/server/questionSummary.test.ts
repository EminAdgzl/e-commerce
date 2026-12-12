import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from './db.ts';
import { questionSummary, upsertQuestions, type Question } from './questions.ts';

const NOW = Date.parse('2026-11-11T12:00:00+03:00');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const q = (id: string, overrides: Partial<Question>): Question => ({
  marketplace: 'trendyol',
  questionId: id,
  stockCode: 'K',
  productName: 'Ürün',
  productUrl: '',
  text: 'Soru?',
  status: 'BEKLIYOR',
  answerText: null,
  askedAt: NOW - HOUR,
  answerDeadlineAt: null,
  answeredAt: null,
  ...overrides,
});

test('soru özeti: eski bekleyenler sayılmaz, süresi 3 saatten az kalanlar acil sayılır', () => {
  const db = openDb(':memory:');
  upsertQuestions(
    db,
    [
      q('yeni', { askedAt: NOW - HOUR }),
      q('acil', { askedAt: NOW - 10 * HOUR, answerDeadlineAt: NOW + HOUR }),
      q('gecmis', { askedAt: NOW - 20 * HOUR, answerDeadlineAt: NOW - HOUR }),
      q('eski', { marketplace: 'pazarama', askedAt: NOW - 60 * DAY }),
      q('cevapli', { status: 'CEVAPLANDI', askedAt: NOW }),
    ],
    NOW,
  );
  assert.deepEqual(questionSummary(db, NOW), { waiting: 3, urgent: 2, newestAskedAt: NOW - HOUR });
});
