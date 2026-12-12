import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './db.ts';
import { hasBuybox, STORES, type Adapter, type BuyboxInfo, type Listing, type Store } from './domain.ts';
import { PermanentError } from './http-client.ts';
import { log } from './log.ts';

/** Panelden gönderilen fiyat bu süre içinde çekimde görünmezse "yansımadı" sayılır. */
export const REFLECT_WINDOW_MS = 3 * 3_600_000;

interface ListingRow {
  listing_key: string;
  sale_price: number | null;
  list_price: number | null;
}

/**
 * Bir mağazanın çekilen ilanlarını yazar. Fiyatı değişen ilan için geçmişe satır ekler.
 * Pazaryerinin listesinde artık olmayan ilanlar silinir (geçmişleri kalır).
 */
export function saveListings(db: DatabaseSync, store: Store, listings: Listing[], nowMs: number): { count: number; priceChanges: number } {
  return inTransaction(db, () => {
    const before = new Map(
      (db.prepare('SELECT listing_key, sale_price, list_price FROM listings WHERE store = ?').all(store) as unknown as ListingRow[]).map((r) => [r.listing_key, r]),
    );
    const upsert = db.prepare(`
      INSERT INTO listings (store, listing_key, stock_code, barcode, title, image_url, product_url, sale_price, list_price, quantity, on_sale,
        status, vat_rate, commission_rate, locked, lock_reason, ref, first_seen_at, last_seen_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (store, listing_key) DO UPDATE SET
        stock_code = excluded.stock_code, barcode = excluded.barcode, title = excluded.title, image_url = excluded.image_url,
        product_url = excluded.product_url, sale_price = excluded.sale_price, list_price = excluded.list_price, quantity = excluded.quantity,
        on_sale = excluded.on_sale, status = excluded.status, vat_rate = excluded.vat_rate,
        commission_rate = COALESCE(excluded.commission_rate, listings.commission_rate),
        locked = excluded.locked, lock_reason = excluded.lock_reason, ref = excluded.ref, last_seen_at = excluded.last_seen_at
    `);
    const history = db.prepare('INSERT INTO price_history (store, listing_key, at, sale_price, list_price, source) VALUES (?, ?, ?, ?, ?, ?)');
    let priceChanges = 0;
    const seen = new Set<string>();
    for (const l of listings) {
      if (seen.has(l.key)) continue;
      seen.add(l.key);
      upsert.run(
        store, l.key, l.stockCode, l.barcode, l.title, l.imageUrl, l.productUrl, l.salePrice, l.listPrice, l.quantity, l.onSale ? 1 : 0,
        l.status, l.vatRate, l.commissionRate, l.locked ? 1 : 0, l.lockReason, JSON.stringify(l.ref), nowMs, nowMs,
      );
      const old = before.get(l.key);
      if (!old || old.sale_price !== l.salePrice || old.list_price !== l.listPrice) {
        history.run(store, l.key, nowMs, l.salePrice, l.listPrice, 'cekim');
        if (old) priceChanges++;
      }
    }
    db.prepare('DELETE FROM listings WHERE store = ? AND last_seen_at < ?').run(store, nowMs);
    db.prepare('DELETE FROM buybox WHERE store = ? AND listing_key NOT IN (SELECT listing_key FROM listings WHERE store = ?)').run(store, store);
    verifyJobItems(db, store, nowMs);
    return { count: seen.size, priceChanges };
  });
}

/**
 * Panelden gönderilen fiyatın pazaryerinde görünüp görünmediğini denetler:
 * kabul edilen kalemin fiyatı çekimde aynıysa "doğrulandı", süre geçtiyse "yansımadı".
 */
export function verifyJobItems(db: DatabaseSync, store: Store, nowMs: number): void {
  const items = db
    .prepare(`
      SELECT i.id, i.job_id, i.kind, i.status, i.new_sale, i.new_qty, i.sent_at, l.sale_price, l.quantity FROM price_job_items i
      LEFT JOIN listings l ON l.store = i.store AND l.listing_key = i.listing_key
      WHERE i.store = ? AND i.status IN ('basarili', 'belirsiz')
    `)
    .all(store) as Array<{ id: number; job_id: number; kind: string; status: string; new_sale: number; new_qty: number | null; sent_at: number | null; sale_price: number | null; quantity: number | null }>;
  const set = db.prepare('UPDATE price_job_items SET status = ?, message = ?, updated_at = ? WHERE id = ?');
  const touched = new Set<number>();
  for (const item of items) {
    if (item.kind === 'stok') {
      // Stok gönderimden sonra satışla azalabilir; yalnızca birebir görülünce doğrulanır, "yansımadı" denmez.
      if (item.quantity !== null && item.quantity === item.new_qty) {
        if (item.status === 'belirsiz' && (item.sent_at ?? 0) <= nowMs - 2 * 86_400_000) continue;
        set.run('dogrulandi', item.status === 'belirsiz' ? 'Pazaryeri sonucu bildirmedi ama yeni stok pazaryerinde görüldü' : '', nowMs, item.id);
        if (item.status === 'belirsiz') touched.add(item.job_id);
      }
      continue;
    }
    if (item.status === 'belirsiz') {
      // Sonucu alınamayan gönderim: fiyat çekimde görünürse gerçekleşmiş demektir.
      if (item.sale_price === item.new_sale && (item.sent_at ?? 0) > nowMs - 2 * 86_400_000) {
        set.run('dogrulandi', 'Pazaryeri sonucu bildirmedi ama yeni fiyat pazaryerinde görüldü', nowMs, item.id);
        touched.add(item.job_id);
      }
      continue;
    }
    if (item.sale_price === item.new_sale) set.run('dogrulandi', '', nowMs, item.id);
    else if ((item.sent_at ?? 0) < nowMs - REFLECT_WINDOW_MS) {
      set.run('yansimadi', 'Pazaryeri kabul etti ama fiyat çekimde hâlâ farklı görünüyor. Kampanya ya da pazaryeri kuralı fiyatı değiştirmiş olabilir.', nowMs, item.id);
    }
  }
  // Kapanmış işin durumu, belirsiz kalemi doğrulanınca yeniden hesaplanır.
  for (const jobId of touched) {
    const c = db.prepare("SELECT COUNT(*) AS total, SUM(status IN ('basarili', 'dogrulandi')) AS ok, SUM(status IN ('gonderilmedi', 'iletildi')) AS open FROM price_job_items WHERE job_id = ?").get(jobId) as {
      total: number;
      ok: number;
      open: number;
    };
    if (c.open) continue;
    db.prepare('UPDATE price_jobs SET status = ? WHERE id = ?').run(c.ok === c.total ? 'tamamlandi' : c.ok === 0 ? 'basarisiz' : 'kismi', jobId);
  }
}

export function saveBuybox(db: DatabaseSync, store: Store, infos: BuyboxInfo[], nowMs: number): number {
  return inTransaction(db, () => {
    const ourPrice = new Map(
      (db.prepare('SELECT listing_key, sale_price FROM listings WHERE store = ?').all(store) as Array<{ listing_key: string; sale_price: number | null }>).map((r) => [r.listing_key, r.sale_price]),
    );
    const upsert = db.prepare(`
      INSERT INTO buybox (store, listing_key, checked_at, our_rank, buybox_price, our_price, seller_count, has_multiple, competitors)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (store, listing_key) DO UPDATE SET checked_at = excluded.checked_at, our_rank = excluded.our_rank,
        buybox_price = excluded.buybox_price, our_price = excluded.our_price, seller_count = excluded.seller_count,
        has_multiple = excluded.has_multiple, competitors = excluded.competitors
    `);
    const history = db.prepare('INSERT INTO buybox_history (store, listing_key, at, our_rank, buybox_price, our_price) VALUES (?, ?, ?, ?, ?, ?)');
    let n = 0;
    for (const info of infos) {
      if (!ourPrice.has(info.key)) continue;
      const price = ourPrice.get(info.key) ?? null;
      upsert.run(
        store, info.key, nowMs, info.rank, info.buyboxPrice, price, info.sellerCount,
        info.hasMultipleSellers === null ? null : info.hasMultipleSellers ? 1 : 0, JSON.stringify(info.competitors),
      );
      history.run(store, info.key, nowMs, info.rank, info.buyboxPrice, price);
      n++;
    }
    return n;
  });
}

export type SyncKind = 'ilan' | 'buybox';

export interface StoreStatus {
  store: Store;
  configured: boolean;
  running: boolean;
  lastListing: RunInfo | null;
  lastBuybox: RunInfo | null;
}
interface RunInfo {
  at: number;
  finishedAt: number | null;
  status: 'running' | 'ok' | 'error';
  count: number | null;
  error: string | null;
}

export interface Syncer {
  start(): void;
  stop(): void;
  /** Mağazaları hemen çeker; zaten çekiliyorsa bekler. Buybox da süresi geldiyse sorulur. */
  refresh(stores?: Store[], options?: { buybox?: boolean }): Promise<void>;
  status(): StoreStatus[];
  setAdapters(adapters: Map<Store, Adapter>): void;
}

export function createSyncer(
  db: DatabaseSync,
  initial: Map<Store, Adapter>,
  options: { syncIntervalMs: number; buyboxIntervalMs: number; now?: () => number; afterBuybox?: (store: Store) => void },
): Syncer {
  let adapters = initial;
  const now = options.now ?? Date.now;
  const running = new Map<Store, Promise<void>>();
  let timer: NodeJS.Timeout | null = null;

  const lastRun = (store: Store, kind: SyncKind): RunInfo | null => {
    const r = db
      .prepare('SELECT started_at, finished_at, status, item_count, error FROM sync_runs WHERE store = ? AND kind = ? ORDER BY id DESC LIMIT 1')
      .get(store, kind) as { started_at: number; finished_at: number | null; status: RunInfo['status']; item_count: number | null; error: string | null } | undefined;
    return r ? { at: r.started_at, finishedAt: r.finished_at, status: r.status, count: r.item_count, error: r.error } : null;
  };

  async function record<T>(store: Store, kind: SyncKind, work: () => Promise<number>): Promise<void> {
    const id = Number(db.prepare("INSERT INTO sync_runs (store, kind, started_at, status) VALUES (?, ?, ?, 'running')").run(store, kind, now()).lastInsertRowid);
    try {
      const count = await work();
      db.prepare("UPDATE sync_runs SET finished_at = ?, status = 'ok', item_count = ? WHERE id = ?").run(now(), count, id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      db.prepare("UPDATE sync_runs SET finished_at = ?, status = 'error', error = ? WHERE id = ?").run(now(), message.slice(0, 500), id);
      log(error instanceof PermanentError ? 'warn' : 'error', 'sync_failed', { store, kind, message });
    }
    // Eski kayıtlar birikmesin.
    db.prepare('DELETE FROM sync_runs WHERE store = ? AND kind = ? AND id < ? - 200').run(store, kind, id);
  }

  async function runStore(store: Store, forceBuybox: boolean): Promise<void> {
    const adapter = adapters.get(store);
    if (!adapter || !adapter.isConfigured()) return;
    let listings: Listing[] | null = null;
    await record(store, 'ilan', async () => {
      listings = await adapter.fetchListings();
      const saved = saveListings(db, store, listings, now());
      log('info', 'sync_listings', { store, count: saved.count, priceChanges: saved.priceChanges });
      return saved.count;
    });
    if (!listings || !adapter.fetchBuybox || !hasBuybox(store)) return;
    const last = lastRun(store, 'buybox');
    // Bir dakikalık pay: çekim ile buybox aralığı aynıysa her çekimden sonra buybox da sorulur.
    const due = forceBuybox || !last || last.status === 'error' || now() - last.at >= options.buyboxIntervalMs - 60_000;
    if (!due) return;
    const fresh: Listing[] = listings;
    let ok = false;
    await record(store, 'buybox', async () => {
      const n = saveBuybox(db, store, await adapter.fetchBuybox!(fresh), now());
      ok = true;
      return n;
    });
    // Rekabet kuralları yalnızca taze buybox bilgisiyle çalışır.
    if (ok && options.afterBuybox) {
      try {
        options.afterBuybox(store);
      } catch (error) {
        log('error', 'reprice_failed', { store, message: error instanceof Error ? error.message : String(error) });
      }
    }
  }

  function runOnce(store: Store, forceBuybox: boolean): Promise<void> {
    const existing = running.get(store);
    if (existing) return existing;
    const p = runStore(store, forceBuybox).finally(() => running.delete(store));
    running.set(store, p);
    return p;
  }

  async function refresh(stores: Store[] = [...STORES], opts: { buybox?: boolean } = {}): Promise<void> {
    // Aynı pazaryerinin mağazaları sırayla, farklı pazaryerleri aynı anda çekilir (istek sınırlarına takılmamak için).
    const byMarketplace = new Map<string, Store[]>();
    for (const s of stores) {
      const mp = s.replace(/_(modaks|violet)$/, '');
      byMarketplace.set(mp, [...(byMarketplace.get(mp) ?? []), s]);
    }
    await Promise.all([...byMarketplace.values()].map(async (group) => {
      for (const s of group) await runOnce(s, opts.buybox === true);
    }));
  }

  return {
    start() {
      // Açılıştan 5 saniye sonra ilk çekim, sonra düzenli aralıkla.
      setTimeout(() => void refresh(), 5_000).unref();
      timer = setInterval(() => void refresh(), options.syncIntervalMs);
      timer.unref();
    },
    stop() {
      if (timer) clearInterval(timer);
    },
    refresh,
    status: () =>
      STORES.map((store) => ({
        store,
        configured: adapters.get(store)?.isConfigured() ?? false,
        running: running.has(store),
        lastListing: lastRun(store, 'ilan'),
        lastBuybox: hasBuybox(store) ? lastRun(store, 'buybox') : null,
      })),
    setAdapters(next) {
      adapters = next;
    },
  };
}
