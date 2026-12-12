import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './db.ts';
import { toPanelStatus, type Adapter, type AnswerLimits, type LineCancellation, type Marketplace, type NormalizedLine } from './domain.ts';
import { log } from './log.ts';
import { closeMissingOpen, upsertClaims, type ClaimRules } from './claims.ts';
import { upsertQuestions } from './questions.ts';

const RUN_RETENTION_MS = 7 * 86_400_000;
/** Açık statü çekiminin baktığı pencere; daha eski siparişler bu çekimde görünmez. */
const OPEN_WINDOW_MS = 27 * 86_400_000;
/** Açık statüleri hızlı çekebilen pazaryerlerinde tüm statüler bu aralıkla çekilir. */
export const FULL_SYNC_MS = 60 * 60_000;

/** Aynı kalem bir çekimde iki statüde görünebilir; en güncel kaydı tutar. */
function newestByKey(lines: NormalizedLine[]): NormalizedLine[] {
  const byKey = new Map<string, NormalizedLine>();
  for (const line of lines) {
    const key = `${line.packageId}\u0000${line.lineId}`;
    const current = byKey.get(key);
    if (!current || (line.sourceModifiedAt ?? 0) >= (current.sourceModifiedAt ?? 0)) byKey.set(key, line);
  }
  return [...byKey.values()];
}

export function saveFetch(
  db: DatabaseSync,
  adapter: Pick<Adapter, 'marketplace'>,
  lines: NormalizedLine[],
  isSnapshot: boolean,
  nowMs: number,
  /**
   * Yalnızca açık statüler çekildiyse: listede olmayan açık kalem kapanmış demektir, gerçek statüsünü
   * saatlik tam çekim yazar. Tanınmayan statüler ve sorgu penceresinden eski siparişler bu çekime hiç
   * girmediği için dokunulmaz.
   */
  openOnly = false,
): void {
  const upsert = db.prepare(`
    INSERT INTO order_lines (
      marketplace, package_id, line_id, order_number, raw_stock_code, product_name, customer_name, cargo_company,
      cargo_code, quantity, raw_status, panel_status, deadline_at, extension_deadline_at, order_date,
      source_modified_at, first_seen_at, last_seen_at, amount_kurus, shipped_at, delivered_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (marketplace, package_id, line_id) DO UPDATE SET
      order_number = excluded.order_number,
      raw_stock_code = excluded.raw_stock_code,
      product_name = excluded.product_name,
      -- Bir liste bu alanları vermiyorsa önceki değer silinmez.
      customer_name = COALESCE(NULLIF(excluded.customer_name, ''), customer_name),
      cargo_company = COALESCE(NULLIF(excluded.cargo_company, ''), cargo_company),
      cargo_code = COALESCE(NULLIF(excluded.cargo_code, ''), cargo_code),
      amount_kurus = COALESCE(excluded.amount_kurus, amount_kurus),
      shipped_at = COALESCE(excluded.shipped_at, shipped_at),
      delivered_at = COALESCE(excluded.delivered_at, delivered_at),
      -- Açık kalem kapanınca panelin bunu gördüğü an; kargolama saatini vermeyen pazaryerinde yaklaşık kargolama anıdır.
      closed_seen_at = CASE
        WHEN closed_seen_at IS NULL
          AND order_lines.panel_status IN ('ONAY_BEKLIYOR', 'ISLEMDE', 'ODEME_BEKLIYOR', 'BILINMIYOR')
          AND excluded.panel_status NOT IN ('ONAY_BEKLIYOR', 'ISLEMDE', 'ODEME_BEKLIYOR', 'BILINMIYOR')
        THEN excluded.last_seen_at ELSE closed_seen_at END,
      quantity = excluded.quantity,
      raw_status = excluded.raw_status,
      panel_status = excluded.panel_status,
      deadline_at = excluded.deadline_at,
      extension_deadline_at = excluded.extension_deadline_at,
      order_date = excluded.order_date,
      source_modified_at = excluded.source_modified_at,
      last_seen_at = excluded.last_seen_at
  `);

  inTransaction(db, () => {
    for (const line of newestByKey(lines)) {
      upsert.run(
        adapter.marketplace,
        line.packageId,
        line.lineId,
        line.orderNumber,
        line.rawStockCode,
        line.productName,
        line.customerName,
        line.cargoCompany,
        line.cargoCode,
        line.quantity,
        line.rawStatus,
        toPanelStatus(adapter.marketplace, line.rawStatus),
        line.deadlineAt,
        line.extensionDeadlineAt,
        line.orderDate,
        line.sourceModifiedAt,
        nowMs,
        nowMs,
        line.amountKurus ?? null,
        line.shippedAt ?? null,
        line.deliveredAt ?? null,
      );
    }
    if (isSnapshot && openOnly) {
      db.prepare(`
        UPDATE order_lines SET panel_status = 'LISTE_DISI', closed_seen_at = COALESCE(closed_seen_at, ?)
        WHERE marketplace = ? AND last_seen_at < ?
          AND panel_status IN ('ONAY_BEKLIYOR', 'ISLEMDE', 'ODEME_BEKLIYOR')
          AND order_date >= ?
      `).run(nowMs, adapter.marketplace, nowMs, nowMs - OPEN_WINDOW_MS);
    } else if (isSnapshot) {
      db.prepare(`
        UPDATE order_lines SET panel_status = 'LISTE_DISI', closed_seen_at = COALESCE(closed_seen_at, ?)
        WHERE marketplace = ? AND last_seen_at < ?
          AND panel_status IN ('ONAY_BEKLIYOR', 'ISLEMDE', 'ODEME_BEKLIYOR', 'BILINMIYOR')
      `).run(nowMs, adapter.marketplace, nowMs);
    }
  });
}

/**
 * Yeni bir statü tanımlanınca, artık pazaryeri yanıtında gelmeyen eski kayıtlar da
 * "Tanınmayan" olarak takılı kalmasın. Yalnızca tanınmayan kayıtlara dokunur.
 */
export function reclassifyUnknown(db: DatabaseSync): number {
  const rows = db
    .prepare(`SELECT DISTINCT marketplace, raw_status FROM order_lines WHERE panel_status = 'BILINMIYOR'`)
    .all() as unknown as Array<{ marketplace: Marketplace; raw_status: string }>;
  const update = db.prepare(
    `UPDATE order_lines SET panel_status = ? WHERE panel_status = 'BILINMIYOR' AND marketplace = ? AND raw_status = ?`,
  );
  let changed = 0;
  inTransaction(db, () => {
    for (const row of rows) {
      const status = toPanelStatus(row.marketplace, row.raw_status);
      if (status !== 'BILINMIYOR') changed += Number(update.run(status, row.marketplace, row.raw_status).changes);
    }
  });
  return changed;
}

export interface QuestionSource {
  marketplace: Marketplace;
  /** null ise cevap panelden gönderilemez, pazaryerinin kendi panelinden yazılır. */
  answerLimits: AnswerLimits | null;
  lastSuccessAt: number | null;
  error: string | null;
}

export interface ClaimSource {
  marketplace: Marketplace;
  /** null ise iade panelden yanıtlanamaz, yalnızca izlenir. */
  rules: ClaimRules | null;
  lastSuccessAt: number | null;
  error: string | null;
}

/** Geçmiş siparişler 28 günlük parçalar hâlinde geriye doğru çekilir: canlı çekimle birlikte yaklaşık 7 ay. */
export const HISTORY_CHUNKS = 6;
const CHUNK_MS = 28 * 86_400_000;
/** İlk parçada hata alan geçmiş çekimi (ör. bağlantı sorunu) bu süre sonra yeniden denenir. */
const HISTORY_RETRY_MS = 6 * 3_600_000;

export interface Syncer {
  /** full: "Şimdi yenile" düğmesi; kapanmış siparişler de beklenmeden çekilir. */
  syncAll(options?: { full?: boolean }): Promise<void>;
  syncOne(adapter: Adapter, forceFull?: boolean): Promise<void>;
  /**
   * Rapor için eski siparişleri bir kez çeker. Mağaza başına sırayla çalışır; bir mağazanın geçmişi
   * çekilirken o mağazanın olağan çekimi bekler, böylece pazaryerinin istek sınırı aşılmaz.
   */
  syncHistoryPending(): Promise<void>;
  syncQuestions(adapter: Adapter): Promise<void>;
  /** Sorusu çekilen mağazalar ve son çekimlerinin sonucu. */
  questionSources(): QuestionSource[];
  /** full: kapanmış talepler de beklenmeden çekilir. */
  syncClaims(adapter: Adapter, full?: boolean): Promise<void>;
  claimSources(): ClaimSource[];
  isRunning(): boolean;
  /** API bilgileri değişti: süren çekimin sonucu yazılmaz, yeni bilgilerle baştan çekilir. */
  invalidate(marketplace: string): void;
}

/** Kalemleri gelmeyen paketlerin (İdefix bölünen gönderi) kayıtlı kalemleri verilen statüye çekilir. */
export function closePackages(db: DatabaseSync, marketplace: Marketplace, list: Array<{ packageId: string; rawStatus: string }>, nowMs: number): void {
  const update = db.prepare(`
    UPDATE order_lines SET raw_status = ?, panel_status = ?, last_seen_at = ?,
      closed_seen_at = CASE WHEN closed_seen_at IS NULL AND panel_status IN ('ONAY_BEKLIYOR', 'ISLEMDE', 'ODEME_BEKLIYOR', 'BILINMIYOR')
        THEN ? ELSE closed_seen_at END
    WHERE marketplace = ? AND package_id = ? AND raw_status != ?
  `);
  inTransaction(db, () => {
    for (const p of list) update.run(p.rawStatus, toPanelStatus(marketplace, p.rawStatus), nowMs, nowMs, marketplace, p.packageId, p.rawStatus);
  });
}

/** İptal kayıtları: aynı kalemin aynı zamanlı iptali bir kez tutulur. */
export function saveCancellations(db: DatabaseSync, marketplace: Marketplace, list: LineCancellation[], nowMs: number): void {
  const upsert = db.prepare(`
    INSERT INTO line_cancellations (marketplace, line_id, cancel_key, order_number, quantity, cancelled_at, reason, first_seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (marketplace, line_id, cancel_key) DO UPDATE SET quantity = excluded.quantity, reason = excluded.reason
  `);
  inTransaction(db, () => {
    for (const c of list) {
      upsert.run(marketplace, c.lineId, String(c.cancelledAt ?? ''), c.orderNumber, c.quantity, c.cancelledAt, c.reason || null, nowMs);
    }
  });
}

export function createSyncer(db: DatabaseSync, adapters: Adapter[], now: () => number = Date.now): Syncer {
  const running = new Set<string>();
  const generations = new Map<string, number>();
  const runningQuestions = new Set<string>();
  const questionState = new Map<Marketplace, { lastSuccessAt: number | null; error: string | null }>();

  /** Soru çekimi siparişten ayrıdır: biri hata verse de diğeri çalışır. */
  async function syncQuestions(adapter: Adapter): Promise<void> {
    const marketplace = adapter.marketplace;
    if (!adapter.fetchQuestions || !adapter.isConfigured() || runningQuestions.has(marketplace)) return;
    runningQuestions.add(marketplace);
    const generation = generations.get(marketplace) ?? 0;
    const startedAt = now();
    try {
      // Cevaplanmış sorular değişmez; arada yalnızca bekleyenler, saatte bir hepsi çekilir.
      const lastFull = lastFullQuestionsAt.get(marketplace);
      const openOnly = Boolean(adapter.supportsOpenOnly) && lastFull !== undefined && startedAt - lastFull < FULL_SYNC_MS;
      const result = await adapter.fetchQuestions(startedAt, openOnly ? { openOnly: true } : undefined);
      if ((generations.get(marketplace) ?? 0) !== generation) return;
      if (!openOnly) lastFullQuestionsAt.set(marketplace, startedAt);
      upsertQuestions(db, result.questions, startedAt);
      if (result.waitingIsComplete) {
        db.prepare(`UPDATE questions SET status = 'KAPANDI', answer_deadline_at = NULL
                    WHERE marketplace = ? AND status = 'BEKLIYOR' AND last_seen_at < ?`).run(marketplace, startedAt);
      }
      questionState.set(marketplace, { lastSuccessAt: now(), error: null });
      log('info', 'questions_ok', {
        marketplace,
        questions: result.questions.length,
        skipped: result.skipped,
        durationMs: now() - startedAt,
      });
    } catch (error) {
      const message = (error as Error).message;
      questionState.set(marketplace, { lastSuccessAt: questionState.get(marketplace)?.lastSuccessAt ?? null, error: message });
      log('error', 'questions_failed', { marketplace, error: message, durationMs: now() - startedAt });
    } finally {
      runningQuestions.delete(marketplace);
    }
  }

  const runningClaims = new Set<string>();
  const claimState = new Map<Marketplace, { lastSuccessAt: number | null; error: string | null }>();
  const lastFullClaimsAt = new Map<string, number>();

  /** İadeler sipariş ve sorudan ayrı çekilir: biri hata verse de diğerleri çalışır. */
  async function syncClaims(adapter: Adapter, full = false): Promise<void> {
    const marketplace = adapter.marketplace;
    if (!adapter.fetchClaims || !adapter.isConfigured() || runningClaims.has(marketplace)) return;
    runningClaims.add(marketplace);
    const generation = generations.get(marketplace) ?? 0;
    const startedAt = now();
    try {
      const lastFull = lastFullClaimsAt.get(marketplace);
      const openOnly = !full && lastFull !== undefined && startedAt - lastFull < FULL_SYNC_MS;
      const result = await adapter.fetchClaims(startedAt, openOnly ? { openOnly: true } : undefined);
      if ((generations.get(marketplace) ?? 0) !== generation) return;
      if (!openOnly) lastFullClaimsAt.set(marketplace, startedAt);
      upsertClaims(db, result.claims, startedAt);
      const closed = result.openSnapshot ? closeMissingOpen(db, marketplace, startedAt) : 0;
      claimState.set(marketplace, { lastSuccessAt: now(), error: null });
      log('info', 'claims_ok', {
        marketplace,
        mode: openOnly ? 'open' : 'full',
        claims: result.claims.length,
        closed,
        skipped: result.skipped,
        durationMs: now() - startedAt,
      });
    } catch (error) {
      const message = (error as Error).message;
      claimState.set(marketplace, { lastSuccessAt: claimState.get(marketplace)?.lastSuccessAt ?? null, error: message });
      log('error', 'claims_failed', { marketplace, error: message, durationMs: now() - startedAt });
    } finally {
      runningClaims.delete(marketplace);
    }
  }

  const historyRunning = new Set<string>();
  /** Son tam çekim; süreç yeniden başlayınca ilk çekim her zaman tamdır. */
  const lastFullAt = new Map<string, number>();
  const lastCancelAt = new Map<string, number>();
  const lastFullQuestionsAt = new Map<string, number>();
  let historyLoop = false;

  async function syncHistory(adapter: Adapter): Promise<void> {
    const marketplace = adapter.marketplace;
    if (!adapter.supportsHistory || !adapter.isConfigured() || running.has(marketplace) || historyRunning.has(marketplace)) return;
    const previous = db.prepare('SELECT status, finished_at FROM history_runs WHERE marketplace = ?').get(marketplace) as
      | { status: string; finished_at: number | null }
      | undefined;
    if (previous?.status === 'ok') return;
    if (previous?.status === 'error' && now() - (previous.finished_at ?? 0) < HISTORY_RETRY_MS) return;

    historyRunning.add(marketplace);
    const generation = generations.get(marketplace) ?? 0;
    const startedAt = now();
    db.prepare(`
      INSERT INTO history_runs (marketplace, status) VALUES (?, 'running')
      ON CONFLICT (marketplace) DO UPDATE SET status = 'running', covered_from = NULL, finished_at = NULL, error = NULL
    `).run(marketplace);

    let coveredFrom: number | null = null;
    let error: string | null = null;
    let lineCount = 0;
    let outdated = false;
    try {
      for (let chunk = 1; chunk <= HISTORY_CHUNKS; chunk++) {
        const end = startedAt - chunk * CHUNK_MS;
        let result: Awaited<ReturnType<Adapter['fetchLines']>>;
        try {
          result = await adapter.fetchLines(end);
        } catch (e) {
          // Pazaryeri daha eski tarihi vermiyorsa o ana kadar çekilenler kalır.
          error = (e as Error).message;
          break;
        }
        if ((generations.get(marketplace) ?? 0) !== generation) {
          outdated = true;
          break;
        }
        saveFetch(db, adapter, result.lines, false, now());
        lineCount += result.lines.length;
        coveredFrom = end - CHUNK_MS;
      }
    } finally {
      historyRunning.delete(marketplace);
    }

    if (outdated) {
      db.prepare('DELETE FROM history_runs WHERE marketplace = ?').run(marketplace);
      return;
    }
    db.prepare(`UPDATE history_runs SET status = ?, covered_from = ?, finished_at = ?, error = ? WHERE marketplace = ?`).run(
      coveredFrom === null ? 'error' : 'ok',
      coveredFrom,
      now(),
      error,
      marketplace,
    );
    log(coveredFrom === null ? 'error' : 'info', 'history_done', {
      marketplace,
      lines: lineCount,
      coveredFrom,
      error,
      durationMs: now() - startedAt,
    });
  }

  async function syncOne(adapter: Adapter, forceFull = false): Promise<void> {
    const marketplace = adapter.marketplace;
    if (!adapter.isConfigured() || running.has(marketplace) || historyRunning.has(marketplace)) return;
    running.add(marketplace);
    const generation = generations.get(marketplace) ?? 0;
    let outdated = false;

    const startedAt = now();
    // Kapanmış siparişler saatte bir yeterli; arada yalnızca açık statüler çekilir.
    const lastFull = lastFullAt.get(marketplace);
    const openOnly = Boolean(adapter.supportsOpenOnly) && !forceFull && lastFull !== undefined && startedAt - lastFull < FULL_SYNC_MS;
    const runId = db
      .prepare(`INSERT INTO sync_runs (marketplace, started_at, status) VALUES (?, ?, 'running')`)
      .run(marketplace, startedAt).lastInsertRowid;

    try {
      // Kayıt ancak tüm sayfalar okunduktan sonra yapılır; yarım çekim veritabanına girmez.
      const result = await adapter.fetchLines(startedAt, openOnly ? { openOnly: true } : undefined);
      if ((generations.get(marketplace) ?? 0) !== generation) {
        outdated = true;
        throw new Error('API bilgileri çekim sırasında değişti, yeniden çekiliyor');
      }
      saveFetch(db, adapter, result.lines, result.isSnapshot, startedAt, openOnly);
      if (result.closedPackages?.length) closePackages(db, adapter.marketplace, result.closedPackages, startedAt);
      if (!openOnly) lastFullAt.set(marketplace, startedAt);
      db.prepare(
        `UPDATE sync_runs SET status = 'ok', finished_at = ?, line_count = ?, skipped_count = ? WHERE id = ?`,
      ).run(now(), result.lines.length, result.skipped, runId);
      log('info', 'sync_ok', {
        marketplace,
        mode: openOnly ? 'open' : 'full',
        lines: result.lines.length,
        skipped: result.skipped,
        durationMs: now() - startedAt,
      });
    } catch (error) {
      const message = (error as Error).message;
      db.prepare(`UPDATE sync_runs SET status = 'error', finished_at = ?, error = ? WHERE id = ?`).run(
        now(),
        message,
        runId,
      );
      log('error', 'sync_failed', { marketplace, error: message, durationMs: now() - startedAt });
    } finally {
      running.delete(marketplace);
      db.prepare(`DELETE FROM sync_runs WHERE marketplace = ? AND started_at < ?`).run(
        marketplace,
        now() - RUN_RETENTION_MS,
      );
    }
    if (outdated || (generations.get(marketplace) ?? 0) !== generation) {
      await syncOne(adapter);
      return;
    }
    await syncQuestions(adapter);
    await syncClaims(adapter, forceFull);
    await syncCancellations(adapter, forceFull);
  }

  /** Hepsiburada iptal listesi saatte bir çekilir; hata siparişleri etkilemez, logda kalır. */
  async function syncCancellations(adapter: Adapter, force = false): Promise<void> {
    if (!adapter.fetchCancellations || !adapter.isConfigured()) return;
    const startedAt = now();
    const last = lastCancelAt.get(adapter.marketplace);
    if (!force && last !== undefined && startedAt - last < FULL_SYNC_MS) return;
    try {
      const list = await adapter.fetchCancellations(startedAt);
      saveCancellations(db, adapter.marketplace, list, startedAt);
      lastCancelAt.set(adapter.marketplace, startedAt);
      log('info', 'cancellations_ok', { marketplace: adapter.marketplace, count: list.length });
    } catch (error) {
      log('error', 'cancellations_failed', { marketplace: adapter.marketplace, error: (error as Error).message });
    }
  }

  return {
    syncOne,
    syncQuestions,
    syncHistoryPending: async () => {
      if (historyLoop) return;
      historyLoop = true;
      try {
        for (const adapter of adapters) await syncHistory(adapter);
      } finally {
        historyLoop = false;
      }
    },
    questionSources: () =>
      adapters
        .filter((a) => a.fetchQuestions && a.isConfigured())
        .map((a) => ({
          marketplace: a.marketplace,
          answerLimits: a.answerQuestion ? (a.answerLimits ?? null) : null,
          lastSuccessAt: questionState.get(a.marketplace)?.lastSuccessAt ?? null,
          error: questionState.get(a.marketplace)?.error ?? null,
        })),
    syncClaims,
    claimSources: () =>
      adapters
        .filter((a) => a.fetchClaims && a.isConfigured())
        .map((a) => ({
          marketplace: a.marketplace,
          rules: a.approveClaim && a.rejectClaim ? (a.claimRules ?? null) : null,
          lastSuccessAt: claimState.get(a.marketplace)?.lastSuccessAt ?? null,
          error: claimState.get(a.marketplace)?.error ?? null,
        })),
    isRunning: () => running.size > 0,
    invalidate: (marketplace) => {
      generations.set(marketplace, (generations.get(marketplace) ?? 0) + 1);
      questionState.delete(marketplace as Marketplace);
      lastFullAt.delete(marketplace);
      lastFullQuestionsAt.delete(marketplace);
      claimState.delete(marketplace as Marketplace);
      lastFullClaimsAt.delete(marketplace);
    },
    // Pazaryerleri birbirini beklemez; biri hata verse de diğerleri çalışır.
    syncAll: async (options) => {
      await Promise.all(adapters.map((a) => syncOne(a, options?.full === true)));
    },
  };
}
