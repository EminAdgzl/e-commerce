/**
 * Ürün gönderimi akışı: kaynak ürünü oku → her hedef için taslak hazırla → kullanıcı düzeltir → denetle → gönder →
 * sonucu takip et. Canlıya yazma yalnızca submit ile olur; submit kullanıcı onayından sonra çağrılır.
 */
import type { DatabaseSync } from 'node:sqlite';
import { storeRules } from '../catalog.ts';
import type { StoredCredentials } from '../credentials.ts';
import { inTransaction } from '../db.ts';
import { isStore, marketplaceOf, skuKey, STORES, storeLabel, type Marketplace, type Store } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { log } from '../log.ts';
import {
  adjustPrice,
  autofillAttributes,
  initialDraft,
  LISTING_RULES,
  norm,
  parseDraft,
  rulesOf,
  searchCategories,
  suggestCategories,
  validateDraft,
  type CategorySuggestion,
  type Draft,
  type Issue,
  type Remembered,
  type SourceProduct,
  type TargetAttribute,
  type TargetCategory,
} from './model.ts';
import { DEMO_SOURCE, fetchTrendyolSource, makeListingTarget, trendyolCreds, type ListingTarget } from './targets.ts';

const DAY = 24 * 3_600_000;
/** Pazaryeri sonucu bu kadar sürede gelmezse "belirsiz" olur (Pazarama 4 saate kadar sürebiliyor). */
const RESULT_TIMEOUT_MS = 6 * 3_600_000;
/** Otomatik seçilen kategori önerisinin en düşük puanı (yaprak adında en az bir ortak kelime). */
const AUTO_CATEGORY_SCORE = 4;

export const SOURCE_MARKETPLACES: readonly Marketplace[] = ['trendyol'];

export interface PrepareTarget {
  store: Store;
  label: string;
  error?: string;
  draft?: Draft;
  attributes?: TargetAttribute[];
  suggestions?: CategorySuggestion[];
  categoryFrom?: 'ayni' | 'hatirlandi' | 'oneri' | 'elle' | 'yok';
  brandFound?: boolean | null;
  issues?: Issue[];
  exists?: { barcode: boolean; stockCode: boolean; sent: boolean };
  rules?: unknown;
}

export interface UploadRow {
  id: number;
  createdAt: number;
  createdBy: string;
  sourceStore: string;
  sourceKey: string;
  store: string;
  stockCode: string;
  barcode: string;
  title: string;
  status: string;
  message: string;
  sentAt: number | null;
  updatedAt: number;
}

interface DbUpload {
  id: number;
  created_at: number;
  created_by: string;
  source_store: string;
  source_key: string;
  store: string;
  stock_code: string;
  barcode: string;
  title: string;
  payload: string;
  batch_id: string | null;
  status: string;
  message: string;
  sent_at: number | null;
  updated_at: number;
}

export function createListingService(
  db: DatabaseSync,
  options: { http: HttpGet; demo: boolean; stored: StoredCredentials; pollMs?: number; onCreated?: (stores: Store[]) => void; now?: () => number },
) {
  const now = options.now ?? Date.now;
  let stored = options.stored;
  let targets = new Map<Store, ListingTarget | null>();
  const memo = new Map<string, { at: number; value: unknown }>();
  const sources = new Map<string, { at: number; value: SourceProduct }>();

  const reload = (next: StoredCredentials) => {
    stored = next;
    targets = new Map(STORES.map((s) => [s, makeListingTarget(s, stored, options.http, options.demo)]));
    memo.clear();
  };
  reload(stored);

  /** Kategori ağacı ve özellikler bellekte ve veritabanında bir gün tutulur; pazaryerine her seferinde gidilmez. */
  async function cached<T>(key: string, ttl: number, load: () => Promise<T>, persist = true): Promise<T> {
    const t = now();
    const m = memo.get(key);
    if (m && t - m.at < ttl) return m.value as T;
    if (persist) {
      const row = db.prepare('SELECT json, fetched_at FROM catalog_cache WHERE key = ?').get(key) as { json: string; fetched_at: number } | undefined;
      if (row && t - row.fetched_at < ttl) {
        const value = JSON.parse(row.json) as T;
        memo.set(key, { at: row.fetched_at, value });
        return value;
      }
    }
    const value = await load();
    memo.set(key, { at: t, value });
    if (persist) {
      db.prepare('INSERT INTO catalog_cache (key, json, fetched_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at').run(
        key,
        JSON.stringify(value),
        t,
      );
    }
    return value;
  }

  const target = (store: Store): ListingTarget => {
    const rules = LISTING_RULES[marketplaceOf(store)];
    if ('disabled' in rules) throw new PermanentError(rules.disabled);
    const t = targets.get(store);
    if (!t || !t.configured()) throw new PermanentError(`${storeLabel(store)} için API bilgisi girilmemiş`);
    return t;
  };
  const categoriesOf = (store: Store) => cached<TargetCategory[]>(`${marketplaceOf(store)}:kategoriler`, DAY, () => target(store).categories());
  const attributesOf = (store: Store, categoryId: string) =>
    rulesOf(store)?.hasAttributes === false ? Promise.resolve([]) : cached<TargetAttribute[]>(`${marketplaceOf(store)}:ozellik:${categoryId}`, DAY, () => target(store).attributes(categoryId));
  async function brandOf(store: Store, name: string): Promise<{ id: string; name: string } | null> {
    const t = target(store);
    if (!rulesOf(store)?.brandLookup || !t.findBrand || !name.trim()) return null;
    return cached(`${store}:marka:${norm(name)}`, 3_600_000, () => t.findBrand!(name.trim()), false);
  }

  const listing = (store: string, key: string) =>
    db.prepare('SELECT stock_code, title, sale_price, list_price, quantity FROM listings WHERE store = ? AND listing_key = ?').get(store, key) as
      | { stock_code: string; title: string; sale_price: number | null; list_price: number | null; quantity: number | null }
      | undefined;

  async function loadSource(store: Store, key: string): Promise<SourceProduct> {
    if (!SOURCE_MARKETPLACES.includes(marketplaceOf(store))) throw new PermanentError('Ürün şimdilik yalnız Trendyol ilanından gönderilebilir');
    const id = `${store}\u0000${key}`;
    const hit = sources.get(id);
    if (hit && now() - hit.at < 10 * 60_000) return hit.value;
    const row = listing(store, key);
    if (!row) throw new PermanentError('İlan bulunamadı');
    let source: SourceProduct | null;
    if (options.demo) source = DEMO_SOURCE(store, key, row.stock_code, row.title, row.sale_price, row.quantity);
    else {
      const creds = trendyolCreds(stored, store);
      if (!creds.apiKey) throw new PermanentError(`${storeLabel(store)} için API bilgisi girilmemiş`);
      source = await fetchTrendyolSource(creds, options.http, store, key);
      if (!source) throw new PermanentError("Ürün Trendyol'un onaylı ürünlerinde bulunamadı");
      // Kategori yolu öneriyi güçlendirir; ağaç alınamazsa yalnız kategori adıyla devam edilir.
      try {
        const path = (await categoriesOf(store)).find((c) => c.id === source!.categoryId)?.path;
        if (path) source.categoryPath = path;
      } catch {
        /* yol yalnızca öneri içindir */
      }
    }
    // Panelde görünen son fiyat ve adet, ürün servisindekinden daha güncel olabilir (stok-fiyat servisi ayrı).
    if (row.sale_price) source.salePrice = row.sale_price;
    if (row.list_price) source.listPrice = row.list_price;
    if (row.quantity !== null) source.quantity = row.quantity;
    sources.set(id, { at: now(), value: source });
    return source;
  }

  function existing(store: Store, d: { barcode: string; stockCode: string }) {
    const rows = db.prepare('SELECT barcode, stock_code FROM listings WHERE store = ?').all(store) as Array<{ barcode: string; stock_code: string }>;
    const code = skuKey(d.stockCode);
    // Panelden gönderilip sırada, işlenmekte ya da kabul edilmiş ürün (reddedilen yeniden gönderilebilir).
    const sent = Boolean(db.prepare("SELECT 1 FROM product_uploads WHERE store = ? AND barcode = ? AND status IN ('gonderilmedi', 'iletildi', 'basarili')").get(store, d.barcode));
    return { barcode: rows.some((r) => r.barcode && r.barcode === d.barcode), stockCode: rows.some((r) => skuKey(r.stock_code) === code), sent };
  }

  const rememberedAttributes = (mp: Marketplace, category: string): Map<string, Remembered> =>
    new Map(
      (db.prepare('SELECT attribute, value_id, value_text FROM attribute_defaults WHERE marketplace = ? AND category = ?').all(mp, category) as Array<{
        attribute: string;
        value_id: string;
        value_text: string;
      }>).map((r) => [r.attribute, { valueId: r.value_id, text: r.value_text }]),
    );
  const rememberedExtras = (store: Store): Record<string, string> => {
    const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(`urun_gonderimi.ek.${store}`) as { value: string } | undefined;
    try {
      return r ? (JSON.parse(r.value) as Record<string, string>) : {};
    } catch {
      return {};
    }
  };

  /** Bir hedef mağaza için taslak. `categoryId` verilirse o kategoriyle (kullanıcı değiştirdi) hazırlanır. */
  async function prepareOne(source: SourceProduct, store: Store, categoryId?: string): Promise<PrepareTarget> {
    const label = storeLabel(store);
    try {
      const rules = rulesOf(store);
      target(store);
      const mp = marketplaceOf(store);
      const categories = await categoriesOf(store);
      const suggestions = suggestCategories(source, categories);
      const mapped = db
        .prepare('SELECT target_category FROM category_map WHERE source_marketplace = ? AND source_category = ? AND target_marketplace = ?')
        .get(marketplaceOf(source.store), source.categoryId, mp) as { target_category: string } | undefined;
      let category: TargetCategory | undefined;
      let categoryFrom: PrepareTarget['categoryFrom'] = 'yok';
      const byId = (id: string | undefined) => (id ? categories.find((c) => c.id === id) : undefined);
      if (categoryId !== undefined) {
        category = byId(categoryId);
        categoryFrom = category ? 'elle' : 'yok';
      } else if ((category = mp === marketplaceOf(source.store) ? byId(source.categoryId) : undefined)) categoryFrom = 'ayni';
      else if ((category = byId(mapped?.target_category))) categoryFrom = 'hatirlandi';
      else if (suggestions[0] && suggestions[0].score >= AUTO_CATEGORY_SCORE) {
        category = suggestions[0];
        categoryFrom = 'oneri';
      }
      if (category && !suggestions.some((s) => s.id === category!.id)) suggestions.unshift({ ...category, score: 99 });
      const attributes = category ? await attributesOf(store, category.id) : [];
      const brand = source.brand;
      const values = autofillAttributes(source, mp, attributes, category ? rememberedAttributes(mp, category.id) : new Map(), brand);
      const pct = storeRules(db);
      const sale = adjustPrice(source.salePrice ?? 0, pct[source.store] ?? 0, pct[store] ?? 0);
      const list = adjustPrice(source.listPrice ?? source.salePrice ?? 0, pct[source.store] ?? 0, pct[store] ?? 0);
      const draft = initialDraft(source, store, category ? { id: category.id, name: category.name, path: category.path } : null, values, { sale, list }, rememberedExtras(store));
      const found = rules?.brandLookup ? Boolean(await brandOf(store, brand)) : null;
      return {
        store,
        label,
        draft,
        attributes,
        suggestions: suggestions.slice(0, 8),
        categoryFrom,
        brandFound: found,
        issues: validateDraft(draft, attributes, found),
        exists: existing(store, draft),
        rules,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log('warn', 'listing_prepare_failed', { store, message });
      return { store, label, error: message };
    }
  }

  async function check(draft: Draft): Promise<{ issues: Issue[]; brandId: string; attributes: TargetAttribute[] }> {
    const rules = rulesOf(draft.store);
    if (!rules) return { issues: [{ field: 'store', message: 'Bu pazaryerine ürün gönderimi yok' }], brandId: '', attributes: [] };
    const attributes = draft.categoryId ? await attributesOf(draft.store, draft.categoryId) : [];
    const brand = rules.brandLookup ? await brandOf(draft.store, draft.brand) : null;
    const issues = validateDraft(draft, draft.categoryId ? attributes : null, rules.brandLookup ? Boolean(brand) : null);
    if (draft.categoryId && !(await categoriesOf(draft.store)).some((c) => c.id === draft.categoryId)) issues.push({ field: 'categoryId', message: 'Kategori bu pazaryerinde yok' });
    return { issues, brandId: brand?.id ?? '', attributes };
  }

  // ---------------- Gönderim ve sonuç takibi ----------------

  const setRow = db.prepare('UPDATE product_uploads SET status = ?, message = ?, batch_id = COALESCE(?, batch_id), sent_at = COALESCE(?, sent_at), updated_at = ? WHERE id = ?');
  const payloadOf = (r: DbUpload) => JSON.parse(r.payload) as { draft: Draft; brandId: string };
  let busy: Promise<void> | null = null;
  let timer: NodeJS.Timeout | null = null;

  async function send(): Promise<void> {
    const rows = db.prepare("SELECT * FROM product_uploads WHERE status = 'gonderilmedi' ORDER BY id").all() as unknown as DbUpload[];
    const byStore = new Map<Store, DbUpload[]>();
    for (const r of rows) if (isStore(r.store)) byStore.set(r.store, [...(byStore.get(r.store) ?? []), r]);
    for (const [store, list] of byStore) {
      const t = now();
      try {
        const items = [];
        for (const r of list) {
          const p = payloadOf(r);
          items.push({ draft: p.draft, brandId: p.brandId, attributes: p.draft.categoryId ? await attributesOf(store, p.draft.categoryId) : [] });
        }
        const { batchId } = await target(store).submit(items);
        for (const r of list) setRow.run('iletildi', '', batchId, t, t, r.id);
        log('info', 'product_upload_sent', { store, count: list.length, batchId });
      } catch (error) {
        const permanent = error instanceof PermanentError;
        const detail = permanent && error.detail ? ` ${error.detail}` : '';
        const message = `${error instanceof Error ? error.message : String(error)}${detail}`.slice(0, 800);
        for (const r of list) {
          setRow.run(permanent ? 'hata' : 'belirsiz', permanent ? message : `Yanıt alınamadı; ürün iletilmiş olabilir. Satıcı panelinden kontrol edin. (${message})`, null, t, t, r.id);
        }
        log('warn', 'product_upload_failed', { store, count: list.length, message: error instanceof Error ? error.message : String(error) });
      }
    }
  }

  async function poll(): Promise<void> {
    const rows = db.prepare("SELECT * FROM product_uploads WHERE status = 'iletildi' ORDER BY id").all() as unknown as DbUpload[];
    const batches = new Map<string, DbUpload[]>();
    for (const r of rows) {
      const id = `${r.store}\u0000${r.batch_id}`;
      batches.set(id, [...(batches.get(id) ?? []), r]);
    }
    const created = new Set<Store>();
    for (const [, list] of batches) {
      const first = list[0]!;
      if (!isStore(first.store) || !first.batch_id) continue;
      const t = now();
      try {
        const status = await target(first.store).check(first.batch_id, list.map((r) => payloadOf(r).draft));
        if (!status.done) {
          if (t - (first.sent_at ?? t) > RESULT_TIMEOUT_MS) {
            for (const r of list) setRow.run('belirsiz', 'Pazaryeri sonucu süresinde bildirmedi; satıcı panelinden kontrol edin.', null, null, t, r.id);
          }
          continue;
        }
        for (const r of list) {
          const res = status.results.find((x) => x.barcode === r.barcode);
          if (!res) continue;
          setRow.run(res.ok ? 'basarili' : 'hata', res.message, null, null, t, r.id);
          if (res.ok) created.add(first.store);
        }
      } catch (error) {
        log('warn', 'product_upload_check_failed', { store: first.store, batchId: first.batch_id, message: error instanceof Error ? error.message : String(error) });
      }
    }
    if (created.size) options.onCreated?.([...created]);
  }

  function kick(): Promise<void> {
    if (!busy) {
      busy = (async () => {
        try {
          await send();
          await poll();
        } finally {
          busy = null;
        }
      })();
    }
    return busy;
  }

  const openCount = () => (db.prepare("SELECT count(*) AS n FROM product_uploads WHERE status IN ('gonderilmedi', 'iletildi')").get() as { n: number }).n;

  return {
    reload,
    kick,
    start() {
      timer = setInterval(() => {
        if (openCount()) void kick();
      }, options.pollMs ?? 20_000);
      timer.unref();
    },
    stop() {
      if (timer) clearInterval(timer);
    },

    /** Kaynak ürün ve gönderilebilecek mağazalar. */
    async source(store: Store, key: string) {
      const source = await loadSource(store, key);
      const stores = STORES.filter((s) => s !== store).flatMap((s) => {
        const rules = LISTING_RULES[marketplaceOf(s)];
        const t = targets.get(s);
        if ('disabled' in rules) return [{ store: s, label: storeLabel(s), enabled: false, reason: rules.disabled, exists: existing(s, source) }];
        if (!t?.configured()) return [];
        return [{ store: s, label: storeLabel(s), enabled: true, reason: '', exists: existing(s, source) }];
      });
      return { source, stores };
    },

    async prepare(store: Store, key: string, list: Array<{ store: Store; categoryId?: string }>): Promise<PrepareTarget[]> {
      const source = await loadSource(store, key);
      return Promise.all(list.map((t) => prepareOne(source, t.store, t.categoryId)));
    },

    async categories(store: Store, q: string): Promise<TargetCategory[]> {
      return searchCategories(q, await categoriesOf(store));
    },

    async validate(drafts: Draft[]) {
      return Promise.all(
        drafts.map(async (d) => {
          try {
            const r = await check(d);
            return { store: d.store, issues: r.issues, brandFound: rulesOf(d.store)?.brandLookup ? Boolean(r.brandId) : null };
          } catch (error) {
            return { store: d.store, issues: [{ field: 'store', message: error instanceof Error ? error.message : String(error) }], brandFound: null };
          }
        }),
      );
    },

    /** Denetimden geçen taslakları kaydeder ve gönderimi başlatır. Bir tanesinde sorun varsa hiçbiri gönderilmez. */
    async submit(sourceStore: Store, sourceKey: string, rawDrafts: unknown[], user: string): Promise<{ error: string; problems?: Array<{ store: Store; issues: Issue[] }> } | { ids: number[] }> {
      if (!rawDrafts.length) return { error: 'Gönderilecek mağaza seçilmedi' };
      if (rawDrafts.length > 20) return { error: 'Tek seferde en fazla 20 mağazaya gönderilir' };
      const drafts: Draft[] = [];
      for (const raw of rawDrafts) {
        const d = parseDraft(raw, isStore);
        if (typeof d === 'string') return { error: d };
        if (d.store === sourceStore) return { error: 'Ürün kendi mağazasına gönderilemez' };
        if (drafts.some((x) => x.store === d.store)) return { error: `${storeLabel(d.store)} iki kez seçilmiş` };
        drafts.push(d);
      }
      await loadSource(sourceStore, sourceKey);
      const checked: Array<{ draft: Draft; brandId: string }> = [];
      const problems: Array<{ store: Store; issues: Issue[] }> = [];
      for (const d of drafts) {
        let r: Awaited<ReturnType<typeof check>>;
        try {
          r = await check(d);
        } catch (error) {
          problems.push({ store: d.store, issues: [{ field: 'store', message: error instanceof Error ? error.message : String(error) }] });
          continue;
        }
        const ex = existing(d.store, d);
        if (ex.barcode) r.issues.push({ field: 'barcode', message: 'Bu barkod bu mağazada zaten var' });
        if (ex.sent) r.issues.push({ field: 'barcode', message: 'Bu ürün bu mağazaya daha önce gönderildi' });
        if (r.issues.length) problems.push({ store: d.store, issues: r.issues });
        checked.push({ draft: d, brandId: r.brandId });
      }
      if (problems.length) return { error: 'Düzeltilmesi gereken alanlar var', problems };
      const t = now();
      const sourceMp = marketplaceOf(sourceStore);
      const source = await loadSource(sourceStore, sourceKey);
      const ids = inTransaction(db, () => {
        const insert = db.prepare(
          `INSERT INTO product_uploads (created_at, created_by, source_store, source_key, store, stock_code, barcode, title, payload, status, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'gonderilmedi', ?)`,
        );
        const mapCategory = db.prepare(
          `INSERT INTO category_map (source_marketplace, source_category, target_marketplace, target_category, target_path, updated_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (source_marketplace, source_category, target_marketplace) DO UPDATE SET target_category = excluded.target_category, target_path = excluded.target_path, updated_at = excluded.updated_at`,
        );
        const remember = db.prepare(
          `INSERT INTO attribute_defaults (marketplace, category, attribute, value_id, value_text, updated_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (marketplace, category, attribute) DO UPDATE SET value_id = excluded.value_id, value_text = excluded.value_text, updated_at = excluded.updated_at`,
        );
        const extras = db.prepare(
          'INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by',
        );
        const out: number[] = [];
        for (const { draft: d, brandId } of checked) {
          const mp = marketplaceOf(d.store);
          const r = insert.run(t, user, sourceStore, sourceKey, d.store, d.stockCode, d.barcode, d.title.slice(0, 300), JSON.stringify({ draft: d, brandId }), t);
          out.push(Number(r.lastInsertRowid));
          if (mp !== sourceMp && source.categoryId) mapCategory.run(sourceMp, source.categoryId, mp, d.categoryId, d.categoryPath, t);
          // Üründen gelen değerler (renk, ölçü) ürüne özeldir; yalnız elle seçilen ya da hatırlanan değerler saklanır.
          for (const [attr, v] of Object.entries(d.attributes)) {
            if ((v.from === 'elle' || v.from === 'hatirlandi') && (v.valueId || v.text.trim())) remember.run(mp, d.categoryId, attr, v.valueId, v.text.trim(), t);
          }
          if (Object.keys(d.extras).length) extras.run(`urun_gonderimi.ek.${d.store}`, JSON.stringify(d.extras), t, user);
        }
        return out;
      });
      log('info', 'product_upload_created', { ids, stores: drafts.map((d) => d.store), user });
      void kick();
      return { ids };
    },

    uploads(limit = 200): UploadRow[] {
      return (db.prepare('SELECT * FROM product_uploads ORDER BY id DESC LIMIT ?').all(limit) as unknown as DbUpload[]).map((r) => ({
        id: r.id,
        createdAt: r.created_at,
        createdBy: r.created_by,
        sourceStore: r.source_store,
        sourceKey: r.source_key,
        store: r.store,
        stockCode: r.stock_code,
        barcode: r.barcode,
        title: r.title,
        status: r.status,
        message: r.message,
        sentAt: r.sent_at,
        updatedAt: r.updated_at,
      }));
    },
  };
}

export type ListingService = ReturnType<typeof createListingService>;
