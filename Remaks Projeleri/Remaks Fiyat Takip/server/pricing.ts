import type { DatabaseSync } from 'node:sqlite';
import { priceBatchOf } from './adapters/index.ts';
import { chunk } from './adapters/common.ts';
import { loadSkuMap, netAfterCommission, resolveSku, stockBlockOf, writeBlockOf } from './catalog.ts';
import { inTransaction } from './db.ts';
import { HAS_LIST_PRICE, isStore, marketplaceOf, maxStockOf, MARKETPLACE_LABEL, type Adapter, type ChangeKind, type Kurus, type PriceChange, type StockChange, type Store } from './domain.ts';
import { PermanentError } from './http-client.ts';
import { log } from './log.ts';

/** Bu orandan büyük değişiklik ayrıca onay ister. */
export const BIG_CHANGE = 0.3;
/** Hepsiburada kategori eşiğine takılma riski için uyarı sınırı. */
export const HB_LOCK_RISK = 0.2;
/** Bir işte en fazla bu kadar kalem. */
export const MAX_JOB_ITEMS = 5000;
/** Sonucu bu süre içinde gelmeyen gönderim "belirsiz" olur. */
export const RESULT_TIMEOUT_MS = 2 * 3_600_000;
const MAX_PRICE: Kurus = 1_000_000_000;
/** Hiçbir pazaryeri bundan büyük stok kabul etmiyor (Trendyol 20.000). */
const MAX_QTY = 20_000;

/** Bir ilan için istenen değişiklik: fiyat, stok ya da ikisi. Değişmeyecek olan null. */
export interface ChangeRequest {
  store: Store;
  key: string;
  newSale: Kurus | null;
  newList: Kurus | null;
  newQty: number | null;
}

export interface PreviewRow extends ChangeRequest {
  sku: string;
  stockCode: string;
  barcode: string;
  title: string;
  oldSale: Kurus | null;
  oldList: Kurus | null;
  oldQty: number | null;
  diff: number | null;
  warnings: string[];
  /** Gönderilmesini engelleyen sebep; varsa satır gönderilmez. */
  block: string | null;
  big: boolean;
  ref: Record<string, string | number | boolean | null>;
}

export function parseRequests(body: unknown): ChangeRequest[] | string {
  const items = (body as { changes?: unknown })?.changes;
  if (!Array.isArray(items) || items.length === 0) return 'Gönderilecek değişiklik yok';
  if (items.length > MAX_JOB_ITEMS) return `Bir seferde en fazla ${MAX_JOB_ITEMS} ilan gönderilebilir`;
  const out: ChangeRequest[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const r = (raw ?? {}) as Record<string, unknown>;
    if (!isStore(r.store) || typeof r.key !== 'string' || !r.key || r.key.length > 200) return 'Geçersiz ilan';
    const absent = (v: unknown) => v === null || v === undefined || v === '';
    const newSale = absent(r.newSale) ? null : Number(r.newSale);
    const newList = absent(r.newList) || newSale === null ? null : Number(r.newList);
    const newQty = absent(r.newQty) ? null : Number(r.newQty);
    if (newSale === null && newQty === null) return 'İlanda değişiklik yok';
    if (newSale !== null && (!Number.isInteger(newSale) || newSale <= 0 || newSale > MAX_PRICE)) return 'Fiyat geçersiz (kuruş, pozitif tam sayı olmalı)';
    if (newList !== null && (!Number.isInteger(newList) || newList <= 0 || newList > MAX_PRICE)) return 'Liste fiyatı geçersiz';
    if (newQty !== null && (!Number.isInteger(newQty) || newQty < 0 || newQty > MAX_QTY)) return `Stok geçersiz (0 ile ${MAX_QTY.toLocaleString('tr-TR')} arası tam sayı olmalı)`;
    const id = `${r.store}\u0000${r.key}`;
    if (seen.has(id)) return 'Aynı ilan listede iki kez var';
    seen.add(id);
    out.push({ store: r.store, key: r.key, newSale, newList, newQty });
  }
  return out;
}

interface Row {
  store: string;
  listing_key: string;
  stock_code: string;
  barcode: string;
  title: string;
  sale_price: number | null;
  list_price: number | null;
  quantity: number | null;
  commission_rate: number | null;
  locked: number;
  lock_reason: string;
  ref: string;
}

/** Gönderimden önce her satırı denetler. Sunucu gönderirken aynı denetimi yeniden yapar. */
export function preview(db: DatabaseSync, requests: ChangeRequest[], adapters: Map<Store, Adapter>): PreviewRow[] {
  const skuMap = loadSkuMap(db);
  const get = db.prepare('SELECT * FROM listings WHERE store = ? AND listing_key = ?');
  const product = db.prepare('SELECT cost, min_price, max_price FROM products WHERE sku = ?');
  const openItem = db.prepare("SELECT 1 FROM price_job_items WHERE store = ? AND listing_key = ? AND kind = ? AND status IN ('gonderilmedi', 'iletildi')");
  // Kabul edilmiş ama çekimde henüz görünmeyen aynı değer yeniden gönderilmez (Trendyol aynı isteği 15 dk reddeder).
  const acceptedSame = db.prepare("SELECT 1 FROM price_job_items WHERE store = ? AND listing_key = ? AND kind = 'fiyat' AND status = 'basarili' AND new_sale = ?");
  const acceptedSameQty = db.prepare("SELECT 1 FROM price_job_items WHERE store = ? AND listing_key = ? AND kind = 'stok' AND status = 'basarili' AND new_qty = ?");
  const ruled = db.prepare('SELECT 1 FROM competition_rules WHERE store = ? AND listing_key = ? AND enabled = 1');
  const autoOn = (db.prepare("SELECT value FROM settings WHERE key = 'otomatik_rekabet'").get() as { value: string } | undefined)?.value === '1';
  const titles = new Map<string, string>();
  for (const r of db.prepare("SELECT stock_code, store, title FROM listings WHERE title != ''").all() as Array<{ stock_code: string; store: string; title: string }>) {
    const sku = resolveSku(skuMap, r.store, r.stock_code);
    if (!titles.has(sku)) titles.set(sku, r.title);
  }
  return requests.map((req): PreviewRow => {
    const row = get.get(req.store, req.key) as unknown as Row | undefined;
    if (!row) {
      return { ...req, sku: '', stockCode: '', barcode: '', title: '', oldSale: null, oldList: null, oldQty: null, diff: null, warnings: [], block: 'İlan bulunamadı (son çekimde yoktu)', big: false, ref: {} };
    }
    const ref = JSON.parse(row.ref) as PreviewRow['ref'];
    const sku = resolveSku(skuMap, req.store, row.stock_code);
    const p = product.get(sku) as { cost: number | null; min_price: number | null; max_price: number | null } | undefined;
    const mp = marketplaceOf(req.store);
    const warnings: string[] = [];
    const adapter = adapters.get(req.store);
    const configured = adapter?.isConfigured() === true;
    const lockInfo = { locked: row.locked === 1, lockReason: row.lock_reason, ref };
    // Liste fiyatı: verilmediyse mevcut liste fiyatı korunur; satış fiyatının altına düşemez.
    let newList: Kurus | null = null;
    if (req.newSale !== null && HAS_LIST_PRICE[mp]) {
      const currentList = typeof ref.listPriceRaw === 'number' ? ref.listPriceRaw : row.list_price;
      newList = req.newList ?? currentList ?? null;
      if (newList !== null && newList < req.newSale) {
        if (req.newList !== null) warnings.push('Liste fiyatı satış fiyatından düşük; satış fiyatına eşitlenecek');
        newList = req.newSale;
      }
    }
    // Fiyat ve stok birlikte istendiyse değişmeyen kısım düşülür; ikisi de aynıysa satır engellenir.
    const priceSame = req.newSale !== null && row.sale_price === req.newSale && (!HAS_LIST_PRICE[mp] || (row.list_price ?? newList) === newList);
    const qtySame = req.newQty !== null && row.quantity === req.newQty;
    let newSale = req.newSale;
    let newQty = req.newQty;
    if (newSale !== null && newQty !== null && priceSame !== qtySame) {
      if (priceSame) newSale = null;
      else newQty = null;
    }
    if (newSale === null) newList = null;
    let block: string | null = null;
    let diff: number | null = null;
    let big = false;

    if (newSale !== null) {
      block = writeBlockOf(req.store, lockInfo);
      if (!block && (!configured || !adapter?.submitPrices)) block = 'Bu mağazanın API bağlantısı yok';
      if (!block && priceSame) block = newQty !== null ? 'Fiyat ve stok zaten bu' : 'Fiyat zaten bu';
      if (!block && openItem.get(req.store, req.key, 'fiyat')) block = 'Bu ilan için önceki fiyat gönderiminin sonucu bekleniyor';
      if (!block && acceptedSame.get(req.store, req.key, newSale)) block = 'Bu fiyat az önce gönderildi ve kabul edildi; pazaryerinde görünmesi bekleniyor';
      if (!block && p?.min_price != null && newSale < p.min_price) block = `Taban fiyatın (${tl(p.min_price)}) altında`;
      if (!block && p?.max_price != null && newSale > p.max_price) block = `Tavan fiyatın (${tl(p.max_price)}) üstünde`;
      if (!block && mp === 'hepsiburada') {
        if (ref.priceIncreaseDisabled === true && row.sale_price !== null && newSale > row.sale_price) block = 'Hepsiburada bu üründe fiyat artışını kapatmış';
        if (ref.priceDecreaseDisabled === true && row.sale_price !== null && newSale < row.sale_price) block = 'Hepsiburada bu üründe fiyat düşüşünü kapatmış';
      }
      diff = row.sale_price ? (newSale - row.sale_price) / row.sale_price : null;
      big = diff !== null && Math.abs(diff) > BIG_CHANGE;
      if (big) warnings.push(`Büyük değişiklik: %${Math.round(diff! * 100)}`);
      if (mp === 'hepsiburada' && diff !== null && Math.abs(diff) > HB_LOCK_RISK) warnings.push('Hepsiburada kategori fiyat aralığı dışına çıkarsa ürünü kilitleyebilir');
      if (p?.cost != null) {
        const net = netAfterCommission(newSale, row.commission_rate);
        if (net < p.cost) warnings.push(`Komisyon sonrası ${tl(net)}, maliyetin (${tl(p.cost)}) altında`);
      }
      if (mp === 'pttavm' && ref.hasVariants === true) warnings.push('Varyantlı ürün: varyant fiyat farkları korunur, ana fiyat değişir');
      if (autoOn && ruled.get(req.store, req.key)) warnings.push('Bu ilanda otomatik rekabet kuralı açık: kural bir sonraki buybox sorgusunda (15 dk içinde) fiyatı yeniden ayarlayabilir. Elle fiyat istiyorsanız önce kuralı kapatın');
    }

    if (newQty !== null && !block) {
      const max = maxStockOf(req.store);
      block = stockBlockOf(req.store, lockInfo);
      if (!block && (!configured || !adapter?.submitStock)) block = 'Bu mağazanın API bağlantısı yok';
      if (!block && qtySame) block = 'Stok zaten bu';
      if (!block && newQty > max) block = `${MARKETPLACE_LABEL[mp]} en fazla ${max.toLocaleString('tr-TR')} adet kabul ediyor`;
      if (!block && openItem.get(req.store, req.key, 'stok')) block = 'Bu ilan için önceki stok gönderiminin sonucu bekleniyor';
      if (!block && acceptedSameQty.get(req.store, req.key, newQty)) block = 'Bu stok az önce gönderildi ve kabul edildi; pazaryerinde görünmesi bekleniyor';
      if (!block && mp === 'hepsiburada' && ref.stockDecreaseDisabled === true && row.quantity !== null && newQty < row.quantity) block = 'Hepsiburada bu üründe stok düşürmeyi kapatmış';
      if (!block && mp === 'idefix' && newSale === null && row.sale_price === null) block = 'İdefix ilanında fiyat yok; stokla birlikte fiyat da girin';
      if (newQty === 0 && (row.quantity ?? 0) > 0) warnings.push('Stok 0: ilan satışa kapanır');
      if (newQty > 0 && (row.quantity ?? 0) === 0) warnings.push('Stok açılıyor: ilan yeniden satışa çıkar');
      if (mp === 'idefix' && newSale === null && row.sale_price !== null) warnings.push(`İdefix stokla birlikte mevcut fiyatı (${tl(row.sale_price)}) da gönderir`);
    }

    return {
      store: req.store,
      key: req.key,
      newSale,
      newList,
      newQty,
      sku,
      stockCode: row.stock_code,
      barcode: row.barcode,
      title: row.title || titles.get(sku) || '',
      oldSale: row.sale_price,
      oldList: row.list_price,
      oldQty: row.quantity,
      diff,
      warnings,
      block,
      big,
      ref,
    };
  });
}

const tl = (k: Kurus) => `${(k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;

/**
 * İş oluşturur. Engelli satır varsa ya da büyük değişiklik onaylanmadıysa hiçbir şey oluşturulmaz.
 * Gönderim arka planda yapılır (runner.kick).
 */
export function createJob(db: DatabaseSync, rows: PreviewRow[], user: string, confirmBig: boolean, note: string, nowMs: number): { jobId: number } | { error: string } {
  const blocked = rows.filter((r) => r.block);
  if (blocked.length) return { error: `${blocked.length} satır gönderilemez durumda; önizlemeyi yenileyin` };
  if (!confirmBig && rows.some((r) => r.big)) return { error: 'Büyük değişiklikler için onay kutusunu işaretleyin' };
  return inTransaction(db, () => {
    const jobId = Number(db.prepare("INSERT INTO price_jobs (created_at, created_by, note, status) VALUES (?, ?, ?, 'gonderiliyor')").run(nowMs, user, note.slice(0, 200)).lastInsertRowid);
    const insert = db.prepare(`
      INSERT INTO price_job_items (job_id, store, listing_key, stock_code, title, old_sale, old_list, new_sale, new_list, status, updated_at, change_ref, kind, old_qty, new_qty)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'gonderilmedi', ?, ?, ?, ?, ?)
    `);
    for (const r of rows) {
      const changeRef = JSON.stringify({ ref: r.ref, barcode: r.barcode });
      if (r.newSale !== null) insert.run(jobId, r.store, r.key, r.stockCode, r.title, r.oldSale, r.oldList, r.newSale, r.newList, nowMs, changeRef, 'fiyat', r.oldQty, null);
      // Stok kaleminde new_sale gönderim anındaki fiyattır (İdefix stokla birlikte fiyat ister); 0 = fiyat yok.
      if (r.newQty !== null) {
        const sale = r.newSale ?? r.oldSale ?? 0;
        const list = r.newSale !== null ? r.newList : typeof r.ref.comparePrice === 'number' ? r.ref.comparePrice : r.oldList;
        insert.run(jobId, r.store, r.key, r.stockCode, r.title, r.oldSale, r.oldList, sale, list, nowMs, changeRef, 'stok', r.oldQty, r.newQty);
      }
    }
    return { jobId };
  });
}

interface ItemRow {
  id: number;
  job_id: number;
  store: string;
  kind: ChangeKind;
  listing_key: string;
  stock_code: string;
  new_sale: number;
  new_list: number | null;
  new_qty: number | null;
  batch_id: string | null;
  sent_at: number | null;
  change_ref: string;
}

const toChange = (i: ItemRow): PriceChange => {
  const extra = JSON.parse(i.change_ref) as { ref: PriceChange['ref']; barcode: string };
  return { key: i.listing_key, ref: extra.ref, stockCode: i.stock_code, barcode: extra.barcode, newSale: i.new_sale, newList: i.new_list };
};

const toStockChange = (i: ItemRow): StockChange => {
  const extra = JSON.parse(i.change_ref) as { ref: StockChange['ref']; barcode: string };
  return {
    key: i.listing_key,
    ref: extra.ref,
    stockCode: i.stock_code,
    barcode: extra.barcode,
    newQty: i.new_qty ?? 0,
    priceHint: i.new_sale > 0 ? { sale: i.new_sale, list: i.new_list } : null,
  };
};

const KIND_WORD: Record<ChangeKind, string> = { fiyat: 'fiyat', stok: 'stok' };

export interface JobRunner {
  /** Bekleyen gönderimleri hemen işler. */
  kick(): Promise<void>;
  start(): void;
  stop(): void;
  setAdapters(adapters: Map<Store, Adapter>): void;
}

export function createJobRunner(
  db: DatabaseSync,
  initial: Map<Store, Adapter>,
  onStoreAccepted: (stores: Store[]) => void,
  options: { pollMs?: number; now?: () => number } = {},
): JobRunner {
  let adapters = initial;
  const now = options.now ?? Date.now;
  let busy: Promise<void> | null = null;
  let timer: NodeJS.Timeout | null = null;

  const setItems = db.prepare('UPDATE price_job_items SET status = ?, message = ?, batch_id = COALESCE(?, batch_id), sent_at = COALESCE(?, sent_at), updated_at = ? WHERE id = ?');

  async function send(): Promise<void> {
    const items = db.prepare("SELECT * FROM price_job_items WHERE status = 'gonderilmedi' ORDER BY id").all() as unknown as ItemRow[];
    // Fiyat ve stok ayrı isteklerle gider; aynı ilanın fiyatı stoğundan önce gönderilir.
    const groups = new Map<string, { store: Store; kind: ChangeKind; items: ItemRow[] }>();
    for (const i of items) {
      if (!isStore(i.store)) continue;
      const id = `${i.store}\u0000${i.kind}`;
      const g = groups.get(id) ?? { store: i.store, kind: i.kind, items: [] };
      g.items.push(i);
      groups.set(id, g);
    }
    const ordered = [...groups.values()].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'fiyat' ? -1 : 1));
    for (const { store, kind, items: list } of ordered) {
      const adapter = adapters.get(store);
      const submit = kind === 'stok' ? adapter?.submitStock?.bind(adapter) : adapter?.submitPrices?.bind(adapter);
      for (const group of chunk(list, priceBatchOf(store))) {
        const t = now();
        if (!submit || !adapter?.isConfigured()) {
          for (const i of group) setItems.run('hata', 'Mağazanın API bağlantısı yok', null, null, t, i.id);
          continue;
        }
        try {
          const { batchId } = kind === 'stok' ? await adapter!.submitStock!(group.map(toStockChange)) : await adapter!.submitPrices!(group.map(toChange));
          for (const i of group) setItems.run('iletildi', '', batchId, t, t, i.id);
          log('info', kind === 'stok' ? 'stock_batch_sent' : 'price_batch_sent', { store, count: group.length, batchId });
        } catch (error) {
          // Pazaryeri açıkça reddettiyse hata; bağlantı koptuysa istek ulaşmış olabilir, tekrar gönderilmez.
          const permanent = error instanceof PermanentError;
          const detail = permanent && error.detail ? ` ${error.detail}` : '';
          const message = `${error instanceof Error ? error.message : String(error)}${detail}`.slice(0, 500);
          for (const i of group) setItems.run(permanent ? 'hata' : 'belirsiz', permanent ? message : `Yanıt alınamadı; ${KIND_WORD[kind]} iletilmiş olabilir. Satıcı panelinden kontrol edin. (${message})`, null, t, t, i.id);
          log('warn', kind === 'stok' ? 'stock_batch_failed' : 'price_batch_failed', { store, count: group.length, message });
        }
      }
    }
  }

  async function poll(): Promise<void> {
    const items = db.prepare("SELECT * FROM price_job_items WHERE status = 'iletildi' ORDER BY id").all() as unknown as ItemRow[];
    const batches = new Map<string, ItemRow[]>();
    for (const i of items) {
      const id = `${i.store}\u0000${i.kind}\u0000${i.batch_id}`;
      batches.set(id, [...(batches.get(id) ?? []), i]);
    }
    const accepted = new Set<Store>();
    for (const [, list] of batches) {
      const first = list[0]!;
      const store = first.store as Store;
      const adapter = adapters.get(store);
      const t = now();
      const stock = first.kind === 'stok';
      if (!adapter || !(stock ? adapter.checkStockBatch : adapter.checkBatch) || !first.batch_id) continue;
      const timeout = adapter.resultTimeoutMs ?? RESULT_TIMEOUT_MS;
      let status;
      try {
        status = stock ? await adapter.checkStockBatch!(first.batch_id, list.map(toStockChange)) : await adapter.checkBatch!(first.batch_id, list.map(toChange));
      } catch (error) {
        log('warn', 'price_batch_check_failed', { store, batchId: first.batch_id, message: error instanceof Error ? error.message : String(error) });
        if ((first.sent_at ?? 0) < t - timeout) {
          for (const i of list) setItems.run('belirsiz', 'Pazaryeri sonucu bildirmedi; satıcı panelinden kontrol edin', null, null, t, i.id);
        }
        continue;
      }
      if (!status.done) {
        if ((first.sent_at ?? 0) < t - timeout) {
          for (const i of list) setItems.run('belirsiz', `Pazaryeri işlemi ${Math.round(timeout / 3_600_000)} saatte bitirmedi`, null, null, t, i.id);
        }
        continue;
      }
      const byKey = new Map(status.results.map((r) => [r.key, r]));
      const history = db.prepare("INSERT INTO price_history (store, listing_key, at, sale_price, list_price, source) VALUES (?, ?, ?, ?, ?, 'panel')");
      for (const i of list) {
        const r = byKey.get(i.listing_key);
        if (!r) setItems.run('belirsiz', 'Pazaryeri sonucunda bu ürün yok', null, null, t, i.id);
        else if (r.ok) {
          setItems.run('basarili', r.message, null, null, t, i.id);
          if (!stock) history.run(store, i.listing_key, t, i.new_sale, i.new_list);
          accepted.add(store);
        } else setItems.run('hata', r.message, null, null, t, i.id);
      }
    }
    closeJobs();
    if (accepted.size) onStoreAccepted([...accepted]);
  }

  function closeJobs(): void {
    const open = db.prepare("SELECT id FROM price_jobs WHERE status IN ('gonderiliyor', 'bekliyor')").all() as Array<{ id: number }>;
    for (const { id } of open) {
      const counts = db.prepare('SELECT status, COUNT(*) AS n FROM price_job_items WHERE job_id = ? GROUP BY status').all(id) as Array<{ status: string; n: number }>;
      const n = (s: string[]) => counts.filter((c) => s.includes(c.status)).reduce((a, c) => a + c.n, 0);
      const pending = n(['gonderilmedi', 'iletildi']);
      if (pending > 0) {
        db.prepare('UPDATE price_jobs SET status = ? WHERE id = ?').run(n(['gonderilmedi']) > 0 ? 'gonderiliyor' : 'bekliyor', id);
        continue;
      }
      const ok = n(['basarili', 'dogrulandi']);
      const total = counts.reduce((a, c) => a + c.n, 0);
      const status = ok === total ? 'tamamlandi' : ok === 0 ? 'basarisiz' : 'kismi';
      db.prepare('UPDATE price_jobs SET status = ?, finished_at = ? WHERE id = ?').run(status, now(), id);
    }
  }

  async function cycle(): Promise<void> {
    if (busy) return busy;
    busy = (async () => {
      try {
        await send();
        closeJobs();
        await poll();
      } catch (error) {
        log('error', 'price_runner_failed', { message: error instanceof Error ? error.message : String(error) });
      }
    })().finally(() => {
      busy = null;
    });
    return busy;
  }

  return {
    kick: cycle,
    start() {
      timer = setInterval(() => void cycle(), options.pollMs ?? 20_000);
      timer.unref();
      void cycle();
    },
    stop() {
      if (timer) clearInterval(timer);
    },
    setAdapters(next) {
      adapters = next;
    },
  };
}

export function listJobs(db: DatabaseSync, limit = 50) {
  return db
    .prepare(`
      SELECT j.*, COUNT(i.id) AS total,
        SUM(i.status IN ('basarili', 'dogrulandi')) AS ok,
        SUM(i.status = 'dogrulandi') AS verified,
        SUM(i.status IN ('hata', 'yansimadi')) AS failed,
        SUM(i.status IN ('gonderilmedi', 'iletildi')) AS pending,
        SUM(i.status = 'belirsiz') AS unknown,
        SUM(i.kind = 'stok') AS stock_items,
        GROUP_CONCAT(DISTINCT i.store) AS stores
      FROM price_jobs j LEFT JOIN price_job_items i ON i.job_id = j.id
      GROUP BY j.id ORDER BY j.id DESC LIMIT ?
    `)
    .all(limit);
}

export function jobItems(db: DatabaseSync, jobId: number) {
  return db
    .prepare('SELECT id, store, kind, listing_key AS key, stock_code AS stockCode, title, old_sale AS oldSale, old_list AS oldList, new_sale AS newSale, new_list AS newList, old_qty AS oldQty, new_qty AS newQty, status, message, batch_id AS batchId, sent_at AS sentAt, updated_at AS updatedAt FROM price_job_items WHERE job_id = ? ORDER BY store, id')
    .all(jobId);
}
