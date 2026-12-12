import { createHmac } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './db.ts';
import { baseMarketplace, type Marketplace } from './domain.ts';

export type QuestionStatus = 'BEKLIYOR' | 'CEVAPLANDI' | 'KAPANDI';

export interface Question {
  marketplace: Marketplace;
  questionId: string;
  stockCode: string;
  productName: string;
  /** Pazaryerindeki ürün sayfası (https); bilinmiyorsa boş, ekran ürün adıyla arama açar. */
  productUrl: string;
  text: string;
  status: QuestionStatus;
  answerText: string | null;
  askedAt: number;
  answerDeadlineAt: number | null;
  answeredAt: number | null;
  /**
   * Yalnızca pazaryerinden gelirken: soruyu soranın pazaryeri numarası (n11'de e-posta). Hiçbir yere yazılmaz;
   * kaydederken customerKey'e çevrilir ve atılır.
   */
  customerRef?: string;
  /** Aynı müşterinin sorularını eşlemek için geri çevrilemeyen kod; müşteri bilinmiyorsa boş. */
  customerKey?: string;
}

const LIST_LIMIT = 5000;

/** Pazaryerinin gizlediği ya da boş verdiği numara eşleme için kullanılmaz (hepsi aynı müşteri sanılırdı). */
const unusableRef = (ref: string) => !ref || ref === '0' || /\*|gizli/i.test(ref);

/**
 * Müşteri kodu: bu bilgisayara özgü gizli anahtarla HMAC-SHA256 (pazaryeri + numara), ilk 16 onaltılık hane.
 * Gizli anahtar olmadan koddan numaraya dönülemez. Remaks ve Modaks aynı pazaryerinde aynı müşteriyi eşler.
 */
export function customerKeyOf(secret: Uint8Array, marketplace: Marketplace, ref: string | undefined): string {
  // Süzgeç küçük harfe çevirmeden önce: Türkçe küçültme "GIZLI"yı "gızlı" yapar.
  const raw = (ref ?? '').trim();
  if (unusableRef(raw)) return '';
  const clean = raw.toLocaleLowerCase('tr');
  return createHmac('sha256', secret).update(`${baseMarketplace(marketplace)}:${clean}`).digest('hex').slice(0, 16);
}

function customerSecret(db: DatabaseSync): Uint8Array {
  const row = db.prepare("SELECT value FROM local_secrets WHERE name = 'customer_key'").get() as { value: Uint8Array } | undefined;
  if (row) return row.value;
  db.prepare("INSERT INTO local_secrets (name, value) VALUES ('customer_key', randomblob(32))").run();
  return customerSecret(db);
}

/** Yalnızca beklenen pazaryeri alan adındaki https adresi kabul edilir; servisten gelen başka adres panelde link olmaz. */
function httpsOn(url: string, host: RegExp): string {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && host.test(parsed.hostname) ? parsed.href : '';
  } catch {
    return '';
  }
}

/**
 * Soru servislerinden ürün sayfası adresi (canlıda denendi, 2026-11-19): Trendyol adresi kendisi veriyor
 * (webUrl); Hepsiburada ürün kodu (HBCV…) "-p-KOD", n11 ürün numarası "-P123", Pazarama barkod "-p-BARKOD"
 * ile doğru ürüne yönleniyor. İdefix ve Koçtaş ürün numarası vermiyor; ekran ürün adıyla arama açar.
 */
export const productUrlOf = {
  trendyol: (webUrl: string) => httpsOn(webUrl, /^(www\.)?trendyol\.com$/),
  hepsiburada: (sku: string) => (/^[A-Z0-9]{6,30}$/i.test(sku) ? `https://www.hepsiburada.com/-p-${sku}` : ''),
  n11: (productId: string) => (/^\d{1,15}$/.test(productId) ? `https://urun.n11.com/urun/urun-P${productId}` : ''),
  pazarama: (barcode: string) => (/^[^\s/?#]{1,80}$/.test(barcode) ? `https://www.pazarama.com/urun-p-${encodeURIComponent(barcode)}` : ''),
};

/**
 * Aynı soru yeniden çekilirse kopya oluşmaz, en son gelen hali kalır.
 * İstisna: çekim başladıktan sonra panelden cevaplanan soru, o çekimin eski "bekliyor" bilgisiyle
 * geri açılmaz (yoksa aynı soruya ikinci cevap gönderilebilirdi). nowMs çekimin başladığı andır.
 */
export function upsertQuestions(db: DatabaseSync, questions: Question[], nowMs: number): void {
  const keepLocal = `(questions.status = 'CEVAPLANDI' AND questions.answered_at > excluded.last_seen_at AND excluded.status = 'BEKLIYOR')`;
  const statement = db.prepare(`
    INSERT INTO questions (
      marketplace, question_id, stock_code, product_name, product_url, question_text, status, answer_text,
      asked_at, answer_deadline_at, answered_at, first_seen_at, last_seen_at, customer_key
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (marketplace, question_id) DO UPDATE SET
      stock_code = excluded.stock_code,
      product_name = excluded.product_name,
      product_url = CASE WHEN excluded.product_url <> '' THEN excluded.product_url ELSE questions.product_url END,
      question_text = excluded.question_text,
      status = CASE WHEN ${keepLocal} THEN questions.status ELSE excluded.status END,
      answer_text = CASE WHEN ${keepLocal} THEN questions.answer_text ELSE excluded.answer_text END,
      asked_at = excluded.asked_at,
      answer_deadline_at = CASE WHEN ${keepLocal} THEN questions.answer_deadline_at ELSE excluded.answer_deadline_at END,
      answered_at = CASE WHEN ${keepLocal} THEN questions.answered_at ELSE excluded.answered_at END,
      last_seen_at = excluded.last_seen_at,
      customer_key = CASE WHEN excluded.customer_key <> '' THEN excluded.customer_key ELSE questions.customer_key END
  `);
  const secret = customerSecret(db);
  inTransaction(db, () => {
    for (const q of questions) {
      statement.run(
        q.marketplace,
        q.questionId,
        q.stockCode,
        q.productName,
        q.productUrl,
        q.text,
        q.status,
        q.answerText,
        q.askedAt,
        q.answerDeadlineAt,
        q.answeredAt,
        nowMs,
        nowMs,
        customerKeyOf(secret, q.marketplace, q.customerRef),
      );
    }
  });
}

export function questionStatus(db: DatabaseSync, marketplace: Marketplace, questionId: string): QuestionStatus | null {
  const row = db
    .prepare('SELECT status FROM questions WHERE marketplace = ? AND question_id = ?')
    .get(marketplace, questionId) as { status: QuestionStatus } | undefined;
  return row?.status ?? null;
}

/** Pazaryeri cevabı kabul etti. Sonraki çekim gerçek durumu yazar; cevap reddedildiyse soru yeniden bekleyene döner. */
export function markAnswered(db: DatabaseSync, marketplace: Marketplace, questionId: string, answer: string, nowMs: number): void {
  db.prepare(`
    UPDATE questions SET status = 'CEVAPLANDI', answer_text = ?, answered_at = ?, answer_deadline_at = NULL
    WHERE marketplace = ? AND question_id = ?
  `).run(answer, nowMs, marketplace, questionId);
}

/** Önce cevap bekleyenler, süresi en yakın olan en üstte. */
export function listQuestions(db: DatabaseSync): Question[] {
  return db
    .prepare(`
      SELECT
        marketplace,
        question_id AS questionId,
        stock_code AS stockCode,
        product_name AS productName,
        product_url AS productUrl,
        question_text AS text,
        status,
        answer_text AS answerText,
        asked_at AS askedAt,
        answer_deadline_at AS answerDeadlineAt,
        answered_at AS answeredAt,
        customer_key AS customerKey
      FROM questions
      ORDER BY status = 'BEKLIYOR' DESC, answer_deadline_at IS NULL, answer_deadline_at, asked_at DESC
      LIMIT ${LIST_LIMIT}
    `)
    .all() as unknown as Question[];
}

export interface QuestionSummary {
  /** Cevap bekleyen; 30 günden eski ve süresi olmayan sorular sayılmaz (Soru-Cevap ekranındaki ayrımla aynı). */
  waiting: number;
  /** Son cevap zamanına 3 saatten az kalan ya da geçmiş, ama 30 günden eski olmayan sorular. */
  urgent: number;
  /** En yeni bekleyen sorunun zamanı; yeni soru bildirimi için. */
  newestAskedAt: number | null;
}

const STALE_MS = 30 * 86_400_000;
const URGENT_MS = 3 * 3_600_000;

/** Üst menüdeki sayı ve bildirim için hafif özet; tüm soru listesini göndermez. */
export function questionSummary(db: DatabaseSync, nowMs: number): QuestionSummary {
  const row = db
    .prepare(`
      SELECT COUNT(*) AS waiting,
             COALESCE(SUM(answer_deadline_at IS NOT NULL AND answer_deadline_at < ?), 0) AS urgent,
             MAX(asked_at) AS newest
      FROM questions
      WHERE status = 'BEKLIYOR'
        AND NOT (asked_at < ? AND (answer_deadline_at IS NULL OR answer_deadline_at < ?))
    `)
    .get(nowMs + URGENT_MS, nowMs - STALE_MS, nowMs) as { waiting: number; urgent: number; newest: number | null };
  return { waiting: Number(row.waiting), urgent: Number(row.urgent), newestAskedAt: row.newest };
}
