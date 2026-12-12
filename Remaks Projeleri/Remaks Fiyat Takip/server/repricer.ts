/**
 * Rekabet kuralları ve otomatik fiyatlandırma (Prapazar "Rekabet Analizi" mantığı).
 *
 * İlan başına kural: taban (min), tavan (max), fiyat basamağı, hedef (buybox fiyatının altı / eşiti / üstü),
 * buybox fiyatını mı yoksa en ucuz rakibi mi referans alacağı, en düşük rakip mağaza puanı, hariç tutulan mağazalar.
 *
 * Buybox her çekildiğinde kurallı ilanların hedef fiyatı hesaplanır; fark varsa fiyat, panelin olağan gönderim
 * yolundan (önizleme denetimleri, iş kaydı, sonuç takibi, doğrulama) "Otomatik rekabet" adıyla gönderilir.
 * Güvenlik: yönetici genel anahtarı kapatabilir; %50'den büyük değişiklik otomatik gönderilmez.
 */
import type { DatabaseSync } from 'node:sqlite';
import type { BuyboxView } from './catalog.ts';
import { hasBuybox, isStore, type Adapter, type BuyboxCompetitor, type Kurus, type Store } from './domain.ts';
import { log } from './log.ts';
import { createJob, preview, type ChangeRequest } from './pricing.ts';
import { AUTO_MAX_CHANGE, computeTarget, loadRules } from './rule-target.ts';

export * from './rule-target.ts';
export const AUTO_USER = 'Otomatik rekabet';
const tl = (k: number) => `${(k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;

// ---------------- Kayıt ----------------

const MAX_TL = 10_000_000;
function money(value: unknown, label: string, required: boolean): Kurus | null | string {
  if (value === null || value === undefined || value === '') return required ? `${label} zorunlu` : null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > MAX_TL) return `${label} geçersiz`;
  return Math.round(n * 100);
}

/**
 * Bir ya da çok ilana aynı kuralı yazar. Gövde: { items: [{store, key}], minPrice, maxPrice, step (TL), target,
 * useBuybox, minRating, excluded (virgüllü metin), enabled }. Yalnızca buybox bilgisi olan mağazalarda kural kurulur.
 */
export function saveRules(db: DatabaseSync, body: unknown, user: string, nowMs: number): { saved: number; stores: Store[] } | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const items = Array.isArray(b.items) ? b.items : [];
  if (!items.length || items.length > 5000) return 'Kural kurulacak ilan seçin';
  const min = money(b.minPrice, 'Taban fiyat', true);
  const max = money(b.maxPrice, 'Tavan fiyat', false);
  const step = money(b.step, 'Fiyat basamağı', true);
  for (const v of [min, max, step]) if (typeof v === 'string') return v;
  if ((min as number) <= 0) return 'Taban fiyat sıfırdan büyük olmalı';
  if (max !== null && (max as number) < (min as number)) return 'Tavan fiyat taban fiyattan küçük olamaz';
  const target = b.target === 'esit' || b.target === 'ustu' ? b.target : 'alti';
  if (target !== 'esit' && (step as number) <= 0) return 'Fiyat basamağı sıfırdan büyük olmalı (ör. 1,00)';
  const rating = b.minRating === null || b.minRating === undefined || b.minRating === '' ? null : Number(String(b.minRating).replace(',', '.'));
  if (rating !== null && (!Number.isFinite(rating) || rating < 0 || rating > 10)) return 'Mağaza puanı 0 ile 10 arasında olmalı';
  const excluded = typeof b.excluded === 'string' ? b.excluded.split(/[,\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 50) : [];
  const exists = db.prepare('SELECT 1 FROM listings WHERE store = ? AND listing_key = ?');
  const upsert = db.prepare(`
    INSERT INTO competition_rules (store, listing_key, enabled, min_price, max_price, step, target, use_buybox, min_rating, excluded, updated_at, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (store, listing_key) DO UPDATE SET enabled = excluded.enabled, min_price = excluded.min_price, max_price = excluded.max_price,
      step = excluded.step, target = excluded.target, use_buybox = excluded.use_buybox, min_rating = excluded.min_rating,
      excluded = excluded.excluded, updated_at = excluded.updated_at, updated_by = excluded.updated_by, last_result = ''
  `);
  const stores = new Set<Store>();
  let saved = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const raw of items) {
      const it = (raw ?? {}) as Record<string, unknown>;
      if (!isStore(it.store) || typeof it.key !== 'string' || !hasBuybox(it.store) || !exists.get(it.store, it.key)) continue;
      upsert.run(it.store, it.key, b.enabled === false ? 0 : 1, min as number, max as number | null, step as number, target, b.useBuybox === false ? 0 : 1, rating, excluded.join('\n'), nowMs, user);
      stores.add(it.store);
      saved++;
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  if (!saved) return 'Seçilen ilanlarda kural kurulamaz (yalnızca Trendyol ve Hepsiburada buybox bilgisi veriyor)';
  return { saved, stores: [...stores] };
}

export function deleteRules(db: DatabaseSync, body: unknown): number {
  const items = Array.isArray((body as { items?: unknown })?.items) ? ((body as { items: unknown[] }).items) : [];
  const del = db.prepare('DELETE FROM competition_rules WHERE store = ? AND listing_key = ?');
  let n = 0;
  for (const raw of items) {
    const it = (raw ?? {}) as Record<string, unknown>;
    if (isStore(it.store) && typeof it.key === 'string') n += Number(del.run(it.store, it.key).changes);
  }
  return n;
}

// ---------------- Genel anahtar ----------------

export function autoEnabled(db: DatabaseSync): boolean {
  const r = db.prepare("SELECT value FROM settings WHERE key = 'otomatik_rekabet'").get() as { value: string } | undefined;
  return r?.value === '1';
}

export function setAutoEnabled(db: DatabaseSync, on: boolean, user: string, nowMs: number): void {
  db.prepare("INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('otomatik_rekabet', ?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by").run(
    on ? '1' : '0',
    nowMs,
    user,
  );
}

export function autoStatus(db: DatabaseSync) {
  const r = db.prepare("SELECT value, updated_at, updated_by FROM settings WHERE key = 'otomatik_rekabet'").get() as { value: string; updated_at: number; updated_by: string } | undefined;
  const counts = db.prepare('SELECT COUNT(*) AS rules, SUM(enabled) AS active FROM competition_rules').get() as { rules: number; active: number | null };
  return { enabled: r?.value === '1', updatedAt: r?.updated_at ?? null, updatedBy: r?.updated_by ?? null, rules: counts.rules, active: counts.active ?? 0 };
}

// ---------------- Çalıştırma ----------------

interface ListingBuyboxRow {
  listing_key: string;
  sale_price: number | null;
  on_sale: number;
  checked_at: number | null;
  our_rank: number | null;
  buybox_price: number | null;
  seller_count: number | null;
  has_multiple: number | null;
  competitors: string | null;
}

export interface RepriceSummary {
  store: Store;
  checked: number;
  sent: number;
  jobId: number | null;
}

/**
 * Bir mağazanın kurallarını son buybox bilgisiyle çalıştırır. Genel anahtar kapalıysa yalnızca hedefler yazılır,
 * fiyat gönderilmez. Gönderilecek fiyatlar tek bir işte toplanır; iş kaydı Güncellemeler sayfasında görünür.
 */
export function runRules(db: DatabaseSync, store: Store, adapters: Map<Store, Adapter>, nowMs: number): RepriceSummary {
  const rules = [...loadRules(db, store).values()].filter((r) => r.enabled);
  const summary: RepriceSummary = { store, checked: rules.length, sent: 0, jobId: null };
  if (!rules.length) return summary;
  const on = autoEnabled(db);
  const rows = new Map(
    (db
      .prepare(`
        SELECT l.listing_key, l.sale_price, l.on_sale, b.checked_at, b.our_rank, b.buybox_price, b.seller_count, b.has_multiple, b.competitors
        FROM listings l LEFT JOIN buybox b ON b.store = l.store AND b.listing_key = l.listing_key WHERE l.store = ?
      `)
      .all(store) as unknown as ListingBuyboxRow[]).map((r) => [r.listing_key, r]),
  );
  const setResult = db.prepare('UPDATE competition_rules SET last_run_at = ?, last_result = ? WHERE store = ? AND listing_key = ?');
  const requests: ChangeRequest[] = [];
  for (const rule of rules) {
    const row = rows.get(rule.key);
    if (!row) {
      setResult.run(nowMs, 'İlan pazaryerinde bulunamadı', store, rule.key);
      continue;
    }
    const buybox: BuyboxView | null =
      row.checked_at === null
        ? null
        : {
            rank: row.our_rank,
            buyboxPrice: row.buybox_price,
            sellerCount: row.seller_count,
            hasMultiple: row.has_multiple === null ? null : row.has_multiple === 1,
            checkedAt: row.checked_at,
            competitors: JSON.parse(row.competitors ?? '[]') as BuyboxCompetitor[],
          };
    const result = computeTarget(rule, row.on_sale === 1 ? row.sale_price : null, buybox);
    if (result.price === null) {
      setResult.run(nowMs, result.reason, store, rule.key);
      continue;
    }
    const change = row.sale_price ? Math.abs(result.price - row.sale_price) / row.sale_price : 0;
    if (change > AUTO_MAX_CHANGE) {
      setResult.run(nowMs, `${result.reason}. Değişiklik %${Math.round(change * 100)}; otomatik sınır %${AUTO_MAX_CHANGE * 100}, Rekabet sayfasından elle gönderin`, store, rule.key);
      continue;
    }
    if (!on) {
      setResult.run(nowMs, `${result.reason}. Otomatik fiyatlandırma kapalı; hedef ${tl(result.price)}`, store, rule.key);
      continue;
    }
    requests.push({ store, key: rule.key, newSale: result.price, newList: null, newQty: null });
    setResult.run(nowMs, `${result.reason}. ${tl(result.price)} gönderiliyor`, store, rule.key);
  }
  if (!requests.length) return summary;
  const previewRows = preview(db, requests, adapters);
  const sendable = previewRows.filter((r) => !r.block);
  for (const r of previewRows.filter((x) => x.block)) setResult.run(nowMs, `Gönderilmedi: ${r.block}`, store, r.key);
  if (!sendable.length) return summary;
  const job = createJob(db, sendable, AUTO_USER, true, 'Rekabet kuralı', nowMs);
  if ('jobId' in job) {
    summary.sent = sendable.length;
    summary.jobId = job.jobId;
    log('info', 'auto_reprice', { store, sent: sendable.length, jobId: job.jobId });
  }
  return summary;
}
