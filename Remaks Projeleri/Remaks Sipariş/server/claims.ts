import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './db.ts';
import type { Marketplace } from './domain.ts';

/**
 * Panelin iade durumları:
 * BEKLIYOR: ürün size ulaştı, onay ya da ret bekleniyor (süre doluyor).
 * YOLDA: talep açıldı, ürün henüz size ulaşmadı.
 * ITIRAZ: reddettiniz ya da pazaryeri inceliyor.
 * KAPANDI: açık listeden düştü, kesin sonucu saatlik çekimde yazılır.
 */
export const CLAIM_STATUSES = ['BEKLIYOR', 'YOLDA', 'ITIRAZ', 'KABUL', 'RED', 'IPTAL', 'KAPANDI', 'DIGER'] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];
export const OPEN_CLAIM_STATUSES: readonly ClaimStatus[] = ['BEKLIYOR', 'YOLDA', 'ITIRAZ'];

/** İade talebinin bir kalemi. Trendyol'da her adet ayrı kalemdir; Hepsiburada'da talep tek kalemdir. */
export interface Claim {
  marketplace: Marketplace;
  claimId: string;
  itemId: string;
  orderNumber: string;
  stockCode: string;
  productName: string;
  customerName: string;
  quantity: number;
  /** Pazaryerinin talep tipi (Hepsiburada: Return, MissingItem...). Trendyol'da boş. */
  claimType: string;
  reason: string;
  customerNote: string;
  status: ClaimStatus;
  rawStatus: string;
  claimDate: number | null;
  /** Bu tarihe kadar işlem yapılmazsa pazaryeri talebi kendisi sonuçlandırır. */
  deadlineAt: number | null;
  /** Müşterinin yüklediği fotoğrafların adresleri. */
  images: string[];
  cargoCompany: string;
  cargoCode: string;
  cargoTrackingUrl: string;
  amountKurus: number | null;
  lastModifiedAt: number | null;
}

export interface ClaimRow extends Claim {
  /** Panelden yapılan son işlem; pazaryeri durumu güncellenene kadar gösterilir. */
  lastAction: { action: 'ONAY' | 'RET'; at: number; result: ClaimActionResult; actor: string | null } | null;
}

export interface ClaimFetchResult {
  claims: Claim[];
  skipped: number;
  /** true ise liste tüm açık talepleri kapsar; listede olmayan açık talep sonuçlanmış demektir. */
  openSnapshot: boolean;
}

export interface ClaimReason {
  id: string;
  label: string;
  /** Pazaryeri bu sebeple retle birlikte belge (fotoğraf, video) istiyor. */
  needsFile: boolean;
  /** Yalnızca bu talep tiplerinde geçerli; boşsa hepsinde. */
  claimTypes?: string[];
}

export interface ClaimFileRules {
  maxCount: number;
  maxBytes: number;
  /** Küçük harf, noktasız. */
  extensions: string[];
}

export interface ClaimRules {
  descriptionMin: number;
  descriptionMax: number;
  /** null: pazaryeri retle dosya kabul etmiyor. */
  files: ClaimFileRules | null;
  /** Kullanıcıya gösterilen pazaryeri kuralları. */
  notes: string[];
}

export interface ClaimFile {
  name: string;
  data: Uint8Array;
}

export interface ClaimActionInput {
  claimId: string;
  itemIds: string[];
  claimType: string;
}

export interface ClaimRejectInput extends ClaimActionInput {
  reasonId: string;
  description: string;
  files: ClaimFile[];
}

export type ClaimActionResult = 'ok' | 'hata' | 'belirsiz';

const CLOSED_LIST_MS = 60 * 86_400_000;
const LIST_LIMIT = 3000;

/** Aynı kalem yeniden çekilirse kopya oluşmaz; son gelen hali kalır. */
export function upsertClaims(db: DatabaseSync, claims: Claim[], nowMs: number): void {
  const statement = db.prepare(`
    INSERT INTO claims (
      marketplace, item_id, claim_id, order_number, stock_code, product_name, customer_name, quantity, claim_type,
      reason, customer_note, status, raw_status, claim_date, deadline_at, images, cargo_company, cargo_code,
      cargo_tracking_url, amount_kurus, last_modified_at, first_seen_at, last_seen_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (marketplace, item_id) DO UPDATE SET
      claim_id = excluded.claim_id,
      order_number = excluded.order_number,
      stock_code = excluded.stock_code,
      product_name = COALESCE(NULLIF(excluded.product_name, ''), product_name),
      customer_name = COALESCE(NULLIF(excluded.customer_name, ''), customer_name),
      quantity = excluded.quantity,
      claim_type = excluded.claim_type,
      reason = excluded.reason,
      customer_note = excluded.customer_note,
      status = excluded.status,
      raw_status = excluded.raw_status,
      claim_date = excluded.claim_date,
      deadline_at = excluded.deadline_at,
      images = excluded.images,
      cargo_company = COALESCE(NULLIF(excluded.cargo_company, ''), cargo_company),
      cargo_code = COALESCE(NULLIF(excluded.cargo_code, ''), cargo_code),
      cargo_tracking_url = COALESCE(NULLIF(excluded.cargo_tracking_url, ''), cargo_tracking_url),
      amount_kurus = COALESCE(excluded.amount_kurus, amount_kurus),
      last_modified_at = excluded.last_modified_at,
      last_seen_at = excluded.last_seen_at
  `);
  inTransaction(db, () => {
    for (const c of claims) {
      statement.run(
        c.marketplace,
        c.itemId,
        c.claimId,
        c.orderNumber,
        c.stockCode,
        c.productName,
        c.customerName,
        c.quantity,
        c.claimType,
        c.reason,
        c.customerNote,
        c.status,
        c.rawStatus,
        c.claimDate,
        c.deadlineAt,
        JSON.stringify(c.images),
        c.cargoCompany,
        c.cargoCode,
        c.cargoTrackingUrl,
        c.amountKurus,
        c.lastModifiedAt,
        nowMs,
        nowMs,
      );
    }
  });
}

/** Tam açık listede görünmeyen açık talep sonuçlanmıştır; kesin sonucu sonraki tam çekim yazar. */
export function closeMissingOpen(db: DatabaseSync, marketplace: Marketplace, nowMs: number): number {
  return Number(
    db
      .prepare(`
        UPDATE claims SET status = 'KAPANDI', deadline_at = NULL
        WHERE marketplace = ? AND last_seen_at < ? AND status IN ('BEKLIYOR', 'YOLDA', 'ITIRAZ')
      `)
      .run(marketplace, nowMs).changes,
  );
}

const SELECT_COLUMNS = `
  c.marketplace,
  c.claim_id AS claimId,
  c.item_id AS itemId,
  c.order_number AS orderNumber,
  -- n11 iadede stok kodu vermiyor; aynı siparişin kaleminden bulunur (adı aynı olan önce).
  COALESCE(NULLIF(c.stock_code, ''), (
    SELECT o.raw_stock_code FROM order_lines o
    WHERE o.marketplace = c.marketplace AND o.order_number = c.order_number AND o.raw_stock_code <> ''
    ORDER BY instr(c.product_name, o.product_name) > 0 DESC
    LIMIT 1
  ), '') AS stockCode,
  -- Hepsiburada talepte ürün adı vermiyor; önce aynı mağazanın, yoksa herhangi bir mağazanın aynı stok kodlu siparişinden.
  COALESCE(NULLIF(c.product_name, ''), (
    SELECT o.product_name FROM order_lines o
    WHERE o.marketplace = c.marketplace AND o.raw_stock_code = c.stock_code AND o.product_name <> ''
    LIMIT 1
  ), (
    SELECT o.product_name FROM order_lines o
    WHERE o.raw_stock_code = c.stock_code AND c.stock_code <> '' AND o.product_name <> ''
    LIMIT 1
  ), '') AS productName,
  c.customer_name AS customerName,
  c.quantity,
  c.claim_type AS claimType,
  c.reason,
  c.customer_note AS customerNote,
  c.status,
  c.raw_status AS rawStatus,
  c.claim_date AS claimDate,
  c.deadline_at AS deadlineAt,
  c.images,
  c.cargo_company AS cargoCompany,
  c.cargo_code AS cargoCode,
  c.cargo_tracking_url AS cargoTrackingUrl,
  c.amount_kurus AS amountKurus,
  c.last_modified_at AS lastModifiedAt,
  (SELECT a.action || '|' || a.at || '|' || a.result || '|' || COALESCE(a.actor, '') FROM claim_actions a
   WHERE a.marketplace = c.marketplace AND a.claim_id = c.claim_id
   ORDER BY a.at DESC LIMIT 1) AS lastAction
`;

type RawRow = Omit<ClaimRow, 'images' | 'lastAction'> & { images: string; lastAction: string | null };

function toRow(raw: RawRow): ClaimRow {
  let images: string[] = [];
  try {
    const parsed = JSON.parse(raw.images) as unknown;
    if (Array.isArray(parsed)) images = parsed.filter((x): x is string => typeof x === 'string');
  } catch {
    images = [];
  }
  let lastAction: ClaimRow['lastAction'] = null;
  if (raw.lastAction) {
    const [action, at, result, ...actor] = raw.lastAction.split('|');
    lastAction = { action: action as 'ONAY' | 'RET', at: Number(at), result: result as ClaimActionResult, actor: actor.join('|') || null };
  }
  return { ...raw, images, lastAction };
}

/** Açık talepler süresi en yakın olan önce; sonuçlanmışlar son 60 günden, yeniden eskiye. */
export function listClaims(db: DatabaseSync, nowMs: number): ClaimRow[] {
  const rows = db
    .prepare(`
      SELECT ${SELECT_COLUMNS}
      FROM claims c
      WHERE c.status IN ('BEKLIYOR', 'YOLDA', 'ITIRAZ')
         OR COALESCE(c.last_modified_at, c.claim_date, c.last_seen_at) >= ?
      ORDER BY c.status = 'BEKLIYOR' DESC, c.status IN ('YOLDA', 'ITIRAZ') DESC,
               c.deadline_at IS NULL, c.deadline_at, COALESCE(c.last_modified_at, c.claim_date) DESC
      LIMIT ${LIST_LIMIT}
    `)
    .all(nowMs - CLOSED_LIST_MS) as unknown as RawRow[];
  return rows.map(toRow);
}

/** İşlem öncesi doğrulama için talebin kalemleri. */
export function claimItems(db: DatabaseSync, marketplace: Marketplace, claimId: string): ClaimRow[] {
  const rows = db
    .prepare(`SELECT ${SELECT_COLUMNS} FROM claims c WHERE c.marketplace = ? AND c.claim_id = ?`)
    .all(marketplace, claimId) as unknown as RawRow[];
  return rows.map(toRow);
}

/** Pazaryeri işlemi kabul etti; sonraki çekim gerçek durumu yazar. */
export function markClaimDecision(db: DatabaseSync, marketplace: Marketplace, itemIds: string[], status: ClaimStatus): void {
  const statement = db.prepare(`UPDATE claims SET status = ?, deadline_at = NULL WHERE marketplace = ? AND item_id = ?`);
  inTransaction(db, () => {
    for (const id of itemIds) statement.run(status, marketplace, id);
  });
}

export interface ClaimActionLog {
  marketplace: Marketplace;
  claimId: string;
  itemIds: string[];
  action: 'ONAY' | 'RET';
  reasonId: string | null;
  description: string | null;
  fileNames: string[];
  at: number;
  result: ClaimActionResult;
  error: string | null;
  /** İşlemi yapan kullanıcının adı. */
  actor?: string | null;
}

/** Geri alınamayan her işlem kaydedilir: kim, ne, ne zaman, sonucu. */
export function logClaimAction(db: DatabaseSync, entry: ClaimActionLog): void {
  db.prepare(`
    INSERT INTO claim_actions (marketplace, claim_id, item_ids, action, reason_id, description, file_names, at, result, error, actor)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    entry.marketplace,
    entry.claimId,
    JSON.stringify(entry.itemIds),
    entry.action,
    entry.reasonId,
    entry.description,
    JSON.stringify(entry.fileNames),
    entry.at,
    entry.result,
    entry.error,
    entry.actor ?? null,
  );
}

/** Seçilen kalemlerden birine `since` sonrasında başarılı ya da sonucu belirsiz işlem yapıldıysa sonucu. */
export function recentClaimAction(
  db: DatabaseSync,
  marketplace: Marketplace,
  claimId: string,
  itemIds: string[],
  since: number,
): ClaimActionResult | null {
  const rows = db
    .prepare(`
      SELECT item_ids AS itemIds, result FROM claim_actions
      WHERE marketplace = ? AND claim_id = ? AND at >= ? AND result <> 'hata'
      ORDER BY at DESC
    `)
    .all(marketplace, claimId, since) as Array<{ itemIds: string; result: ClaimActionResult }>;
  for (const row of rows) {
    let ids: unknown = [];
    try {
      ids = JSON.parse(row.itemIds);
    } catch {
      ids = [];
    }
    if (Array.isArray(ids) && ids.some((id) => itemIds.includes(id as string))) return row.result;
  }
  return null;
}

export interface ClaimSummary {
  /** Onay ya da ret bekleyen talep sayısı (kalem değil). */
  waiting: number;
  /** Otomatik sonuçlanmaya 12 saatten az kalan talepler. */
  urgent: number;
  newestAt: number | null;
}

export const CLAIM_URGENT_MS = 12 * 3_600_000;

export function claimSummary(db: DatabaseSync, nowMs: number): ClaimSummary {
  const row = db
    .prepare(`
      SELECT COUNT(DISTINCT marketplace || '|' || claim_id) AS waiting,
             COUNT(DISTINCT CASE WHEN deadline_at IS NOT NULL AND deadline_at < ? THEN marketplace || '|' || claim_id END) AS urgent,
             MAX(COALESCE(last_modified_at, claim_date)) AS newest
      FROM claims WHERE status = 'BEKLIYOR'
    `)
    .get(nowMs + CLAIM_URGENT_MS) as { waiting: number; urgent: number; newest: number | null };
  return { waiting: Number(row.waiting), urgent: Number(row.urgent), newestAt: row.newest };
}
