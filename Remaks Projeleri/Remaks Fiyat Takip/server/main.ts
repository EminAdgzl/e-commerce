import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { extname, join, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';
import { makeAdapter, makeAdapters } from './adapters/index.ts';
import { backupIfDue, lastBackupAt } from './backup.ts';
import { buildCatalog, buildCompetition, buildDashboard, listingHistory, saveProduct, saveSkuMap, saveSkuMapMany, saveStoreRules, storeRules } from './catalog.ts';
import { loadConfig, type Config } from './config.ts';
import {
  describeCredentials,
  importFromOrderPanel,
  loadCredentials,
  mergeEntry,
  saveCredentials,
  type StoredCredentials,
} from './credentials.ts';
import { openDb } from './db.ts';
import { BUYBOX_MARKETPLACES, HAS_LIST_PRICE, isStore, MARKETPLACE_LABEL, PRICE_WRITE, STOCK_WRITE, STORES, storeLabel, type Adapter, type Store } from './domain.ts';
import { catalogWorkbook, importProducts, productTemplate } from './excel.ts';
import { createHttpGet, PermanentError } from './http-client.ts';
import { log } from './log.ts';
import { parseDraft } from './listing/model.ts';
import { createListingService, type ListingService } from './listing/service.ts';
import { createJob, createJobRunner, jobItems, listJobs, parseRequests, preview } from './pricing.ts';
import { autoStatus, deleteRules, loadRules, runRules, saveRules, setAutoEnabled } from './repricer.ts';
import { securityHeaders, unsafeStaticPath } from './security.ts';
import { createSyncer } from './sync.ts';
import {
  canSee,
  changeOwnPassword,
  createSession,
  createUser,
  deleteSession,
  deleteUser,
  listUsers,
  login,
  pageForApi,
  readCookie,
  sessionUser,
  SESSION_COOKIE,
  SESSION_MS,
  setupFirstAdmin,
  updateUser,
  userCount,
  type PanelUser,
} from './users.ts';

const WEB_ROOT = resolve('dist/web');
const MAX_BODY = 20_000;
const MAX_PRICE_BODY = 2_000_000;
const MAX_FILE_BODY = 12_000_000;
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json; charset=utf-8',
};
const GZIP_CACHE = new Map<string, Buffer>();
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const isLoopback = (host: string) => host === '127.0.0.1' || host === '::1' || host === 'localhost';

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function json(req: IncomingMessage, res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  const headers: Record<string, string> = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (text.length >= 1024 && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
    res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
    res.end(gzipSync(text, { level: 6 }));
    return;
  }
  res.writeHead(status, headers);
  res.end(text);
}

function file(res: ServerResponse, name: string, type: string, data: Buffer): void {
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

/** Yerel çalışırken başka alan adının bu sunucuya yönlendirilmesini (DNS rebinding) engeller. */
function allowedHost(req: IncomingMessage, config: Config): boolean {
  if (!isLoopback(config.host)) return true;
  const raw = req.headers.host ?? '';
  if (config.publicOrigin && raw === new URL(config.publicOrigin).host) return true;
  return isLoopback(raw.replace(/:\d+$/, '').replace(/^\[|\]$/g, ''));
}

/** Başka bir web sitesinin tarayıcı üzerinden bu panele yazmasını engeller. */
function sameOriginJson(req: IncomingMessage, config: Config): boolean {
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  if (config.publicOrigin && origin === config.publicOrigin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

async function readBody(req: IncomingMessage, maxBytes = MAX_BODY): Promise<unknown> {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError(413, 'İstek çok büyük');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new HttpError(413, 'İstek çok büyük');
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'Geçersiz istek');
  }
}

function sessionCookie(token: string | null, secure: boolean): string {
  const value = token ? encodeURIComponent(token) : '';
  const maxAge = token ? Math.floor(SESSION_MS / 1000) : 0;
  return `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

function serveStatic(req: IncomingMessage, res: ServerResponse): void {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://panel').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let path = resolve(join(WEB_ROOT, pathname));
  if ((path !== WEB_ROOT && !path.startsWith(WEB_ROOT + sep)) || unsafeStaticPath(pathname)) {
    res.writeHead(404).end();
    return;
  }
  if (!existsSync(path) || !statSync(path).isFile()) path = join(WEB_ROOT, 'index.html');
  if (!existsSync(path)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Arayüz derlenmemiş. Önce "npm run build" çalıştırın.');
    return;
  }
  const type = MIME[extname(path)] ?? 'application/octet-stream';
  const immutable = pathname.startsWith('/assets/');
  const cache = immutable ? 'public, max-age=31536000, immutable' : 'no-cache';
  const content = readFileSync(path);
  if (/^(text\/|application\/json|image\/svg)/.test(type) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
    const packed = (immutable && GZIP_CACHE.get(path)) || gzipSync(content);
    if (immutable && GZIP_CACHE.size < 200) GZIP_CACHE.set(path, packed);
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
    res.end(packed);
    return;
  }
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache });
  res.end(content);
}

interface App {
  config: Config;
  db: DatabaseSync;
  adapters: Map<Store, Adapter>;
  stored: StoredCredentials;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

function handler(app: App, syncer: ReturnType<typeof createSyncer>, runner: ReturnType<typeof createJobRunner>, listing: ListingService) {
  const { config, db } = app;
  const http = createHttpGet();
  const secure = Boolean(config.publicOrigin || config.tlsCertFile);

  const reloadAdapters = () => {
    app.adapters = makeAdapters(app.stored, http, config.demo);
    syncer.setAdapters(app.adapters);
    runner.setAdapters(app.adapters);
    listing.reload(app.stored);
  };

  const meta = () => ({
    demo: config.demo,
    stores: STORES.map((s) => ({ store: s, label: storeLabel(s), configured: app.adapters.get(s)?.isConfigured() ?? false })),
    marketplaces: Object.fromEntries(
      Object.entries(MARKETPLACE_LABEL).map(([mp, label]) => [
        mp,
        { label, write: PRICE_WRITE[mp as keyof typeof PRICE_WRITE], stock: STOCK_WRITE[mp as keyof typeof STOCK_WRITE], buybox: BUYBOX_MARKETPLACES.includes(mp as never), listPrice: HAS_LIST_PRICE[mp as keyof typeof HAS_LIST_PRICE] },
      ]),
    ),
  });

  async function api(req: IncomingMessage, res: ServerResponse, path: string, user: PanelUser | null, token: string | null): Promise<void> {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://panel');
    const now = Date.now();
    const send = (status: number, body: unknown) => json(req, res, status, body);
    const requireAdmin = () => {
      if (!user?.isAdmin) throw new HttpError(403, 'Bu işlem yalnızca yöneticiye açık');
    };
    const body = async (max = MAX_BODY) => {
      if (method !== 'POST') throw new HttpError(405, 'Yöntem desteklenmiyor');
      if (!sameOriginJson(req, config)) throw new HttpError(403, 'İstek reddedildi');
      return readBody(req, max);
    };

    // ---- Oturum gerektirmeyenler ----
    if (path === '/api/session' && method === 'GET') {
      return send(200, { user, setupNeeded: userCount(db) === 0, ...meta() });
    }
    if (path === '/api/setup') {
      const result = await setupFirstAdmin(db, await body(), now);
      if (typeof result === 'string') return send(400, { error: result });
      res.setHeader('Set-Cookie', sessionCookie(createSession(db, result.id, now), secure));
      return send(200, { user: result });
    }
    if (path === '/api/login') {
      const result = await login(db, await body(), now);
      if ('error' in result) return send(result.status, { error: result.error });
      res.setHeader('Set-Cookie', sessionCookie(createSession(db, result.user.id, now), secure));
      return send(200, { user: result.user });
    }
    if (path === '/api/logout') {
      await body();
      deleteSession(db, token);
      res.setHeader('Set-Cookie', sessionCookie(null, secure));
      return send(200, { ok: true });
    }

    if (!user) return send(401, { error: 'Oturum açın' });
    const page = pageForApi(path);
    if (page && !canSee(user, page)) return send(403, { error: 'Bu sayfaya yetkiniz yok' });

    // ---- Genel ----
    if (path === '/api/status' && method === 'GET') return send(200, { stores: syncer.status(), lastBackupAt: lastBackupAt(config.backupDir) });
    if (path === '/api/refresh') {
      const b = (await body()) as { stores?: unknown; buybox?: unknown };
      const stores = Array.isArray(b.stores) ? b.stores.filter(isStore) : [...STORES];
      void syncer.refresh(stores, { buybox: b.buybox === true });
      return send(202, { ok: true });
    }
    if (path === '/api/me/password') {
      const problem = await changeOwnPassword(db, user, await body(), token);
      return problem ? send(400, { error: problem }) : send(200, { ok: true });
    }

    // ---- Özet, fiyatlar, rekabet ----
    if (path === '/api/dashboard' && method === 'GET') return send(200, { ...buildDashboard(db, buildCatalog(db)), auto: autoStatus(db) });
    if (path === '/api/catalog' && method === 'GET') return send(200, { rows: buildCatalog(db), rules: storeRules(db), auto: autoStatus(db) });
    if (path === '/api/catalog/export.xlsx' && method === 'GET') {
      return file(res, `remaks-fiyatlar-${new Date(now).toISOString().slice(0, 10)}.xlsx`, XLSX, await catalogWorkbook(buildCatalog(db)));
    }
    if (path === '/api/catalog/history' && method === 'GET') {
      const store = url.searchParams.get('store');
      const key = url.searchParams.get('key') ?? '';
      if (!isStore(store) || !key) return send(400, { error: 'Geçersiz ilan' });
      return send(200, listingHistory(db, store, key));
    }
    if (path === '/api/products') {
      const problem = saveProduct(db, await body(), user.displayName, now);
      return problem ? send(400, { error: problem }) : send(200, { ok: true });
    }
    if (path === '/api/products/template.xlsx' && method === 'GET') return file(res, 'maliyet-taban-sablonu.xlsx', XLSX, await productTemplate(buildCatalog(db)));
    if (path === '/api/products/import') {
      const b = (await body(MAX_FILE_BODY)) as { file?: unknown };
      if (typeof b.file !== 'string') return send(400, { error: 'Dosya yok' });
      try {
        const result = await importProducts(db, Buffer.from(b.file, 'base64'), user.displayName, now);
        return send(result.errors.length ? 400 : 200, result);
      } catch {
        return send(400, { updated: 0, errors: ['Dosya Excel (.xlsx) olarak okunamadı'] });
      }
    }
    if (path === '/api/sku-map/toplu') {
      const problem = saveSkuMapMany(db, await body(), now);
      return problem ? send(400, { error: problem }) : send(200, { ok: true });
    }
    if (path === '/api/sku-map') {
      const problem = saveSkuMap(db, await body(), now);
      return problem ? send(400, { error: problem }) : send(200, { ok: true });
    }
    if (path === '/api/competition' && method === 'GET') return send(200, { rows: buildCompetition(buildCatalog(db)), auto: autoStatus(db) });

    // ---- Rekabet kuralları ve otomatik fiyatlandırma ----
    const reprice = (stores: Store[]) => {
      let sent = 0;
      for (const s of stores) sent += runRules(db, s, app.adapters, Date.now()).sent;
      if (sent) void runner.kick();
      return sent;
    };
    const ruleStores = () => [...new Set([...loadRules(db).values()].map((r) => r.store))];
    if (path === '/api/competition/rules') {
      if (!user.canUpdate) return send(403, { error: 'Rekabet kuralı kurma yetkiniz yok' });
      const result = saveRules(db, await body(MAX_PRICE_BODY), user.displayName, now);
      if (typeof result === 'string') return send(400, { error: result });
      log('info', 'competition_rules_saved', { count: result.saved, user: user.username });
      // Kural hemen son buybox bilgisiyle çalışır (otomatik açıksa fiyat gönderilir).
      const sent = reprice(result.stores);
      return send(200, { saved: result.saved, sent, auto: autoStatus(db) });
    }
    if (path === '/api/competition/rules/delete') {
      if (!user.canUpdate) return send(403, { error: 'Rekabet kuralı silme yetkiniz yok' });
      return send(200, { deleted: deleteRules(db, await body(MAX_PRICE_BODY)), auto: autoStatus(db) });
    }
    if (path === '/api/competition/auto') {
      requireAdmin();
      const b = (await body()) as { enabled?: unknown };
      setAutoEnabled(db, b.enabled === true, user.displayName, now);
      log('info', 'auto_pricing_toggled', { enabled: b.enabled === true, user: user.username });
      const sent = b.enabled === true ? reprice(ruleStores()) : 0;
      return send(200, { auto: autoStatus(db), sent });
    }
    if (path === '/api/competition/run') {
      if (!user.canUpdate) return send(403, { error: 'Yetkiniz yok' });
      await body();
      return send(200, { sent: reprice(ruleStores()), auto: autoStatus(db) });
    }

    // ---- Fiyat gönderimi ----
    if (path === '/api/prices/preview') {
      const requests = parseRequests(await body(MAX_PRICE_BODY));
      if (typeof requests === 'string') return send(400, { error: requests });
      return send(200, { rows: preview(db, requests, app.adapters) });
    }
    if (path === '/api/prices/submit') {
      if (!user.canUpdate) return send(403, { error: 'Fiyat gönderme yetkiniz yok' });
      if (!config.demo && config.host !== '127.0.0.1' && !secure) return send(403, { error: 'Fiyat gönderimi yalnızca HTTPS üzerinden yapılır' });
      const b = (await body(MAX_PRICE_BODY)) as { confirmBig?: unknown; note?: unknown };
      const requests = parseRequests(b);
      if (typeof requests === 'string') return send(400, { error: requests });
      const rows = preview(db, requests, app.adapters);
      const result = createJob(db, rows, user.displayName, b.confirmBig === true, typeof b.note === 'string' ? b.note : '', now);
      if ('error' in result) return send(400, { ...result, rows });
      log('info', 'price_job_created', { jobId: result.jobId, items: rows.length, user: user.username });
      void runner.kick();
      return send(200, result);
    }
    if (path === '/api/jobs' && method === 'GET') return send(200, { jobs: listJobs(db) });
    if (path === '/api/jobs/items' && method === 'GET') {
      const id = Number(url.searchParams.get('id'));
      if (!Number.isInteger(id)) return send(400, { error: 'Geçersiz iş' });
      return send(200, { items: jobItems(db, id) });
    }
    if (path === '/api/jobs/check') {
      await body();
      await runner.kick();
      return send(200, { ok: true });
    }

    // ---- Ürün gönderimi (Trendyol ürününü başka pazaryerinde açma) ----
    if (path.startsWith('/api/listing/')) {
      const fail = (error: unknown) => send(400, { error: error instanceof PermanentError ? `${error.message}${error.detail ? ` ${error.detail}` : ''}` : `Pazaryerine ulaşılamadı: ${errorText(error)}` });
      try {
        if (path === '/api/listing/source' && method === 'GET') {
          const store = url.searchParams.get('store');
          const key = url.searchParams.get('key') ?? '';
          if (!isStore(store) || !key) return send(400, { error: 'Geçersiz ilan' });
          return send(200, await listing.source(store, key));
        }
        if (path === '/api/listing/prepare') {
          const b = (await body(MAX_BODY)) as { store?: unknown; key?: unknown; targets?: unknown };
          if (!isStore(b.store) || typeof b.key !== 'string' || !Array.isArray(b.targets)) return send(400, { error: 'Geçersiz istek' });
          const targets = b.targets
            .filter((t): t is { store: Store; categoryId?: unknown } => typeof t === 'object' && t !== null && isStore((t as { store?: unknown }).store))
            .slice(0, 20)
            .map((t) => ({ store: t.store, categoryId: typeof t.categoryId === 'string' ? t.categoryId : undefined }));
          return send(200, { targets: await listing.prepare(b.store, b.key, targets) });
        }
        if (path === '/api/listing/categories' && method === 'GET') {
          const store = url.searchParams.get('store');
          if (!isStore(store)) return send(400, { error: 'Geçersiz mağaza' });
          return send(200, { categories: await listing.categories(store, (url.searchParams.get('q') ?? '').slice(0, 100)) });
        }
        if (path === '/api/listing/validate') {
          const b = (await body(MAX_PRICE_BODY)) as { drafts?: unknown };
          if (!Array.isArray(b.drafts)) return send(400, { error: 'Geçersiz istek' });
          const drafts = [];
          for (const raw of b.drafts.slice(0, 20)) {
            const d = parseDraft(raw, isStore);
            if (typeof d === 'string') return send(400, { error: d });
            drafts.push(d);
          }
          return send(200, { results: await listing.validate(drafts) });
        }
        if (path === '/api/listing/submit') {
          if (!user.canUpdate) return send(403, { error: 'Ürün gönderme yetkiniz yok' });
          if (!config.demo && config.host !== '127.0.0.1' && !secure) return send(403, { error: 'Ürün gönderimi yalnızca HTTPS üzerinden yapılır' });
          const b = (await body(MAX_PRICE_BODY)) as { store?: unknown; key?: unknown; drafts?: unknown; confirm?: unknown };
          if (!isStore(b.store) || typeof b.key !== 'string' || !Array.isArray(b.drafts)) return send(400, { error: 'Geçersiz istek' });
          if (b.confirm !== true) return send(400, { error: 'Gönderim onaylanmadı' });
          const result = await listing.submit(b.store, b.key, b.drafts, user.displayName);
          return 'error' in result ? send(400, result) : send(200, result);
        }
        if (path === '/api/listing/uploads' && method === 'GET') return send(200, { uploads: listing.uploads() });
        if (path === '/api/listing/uploads/check') {
          await body();
          await listing.kick();
          return send(200, { uploads: listing.uploads() });
        }
      } catch (error) {
        if (error instanceof HttpError) throw error;
        return fail(error);
      }
    }

    // ---- Yönetici ----
    if (path === '/api/rules') {
      requireAdmin();
      const problem = saveStoreRules(db, await body(), now);
      return problem ? send(400, { error: problem }) : send(200, { rules: storeRules(db) });
    }
    if (path === '/api/credentials' && method === 'GET') {
      requireAdmin();
      return send(200, { stores: describeCredentials(app.stored), orderPanelPath: config.orderPanelCredentialsPath });
    }
    if (path === '/api/credentials' || path === '/api/credentials/test') {
      requireAdmin();
      const b = (await body()) as { store?: unknown };
      if (!isStore(b.store)) return send(400, { error: 'Geçersiz mağaza' });
      const entry = mergeEntry(b.store, app.stored[b.store], b);
      if (typeof entry === 'string') return send(400, { error: entry });
      if (path === '/api/credentials/test') {
        try {
          await makeAdapter(b.store, { [b.store]: entry }, http, config.demo).testConnection();
          return send(200, { ok: true });
        } catch (error) {
          return send(200, { ok: false, error: error instanceof PermanentError ? error.message : `Bağlantı kurulamadı: ${errorText(error)}` });
        }
      }
      app.stored = { ...app.stored, [b.store]: entry };
      saveCredentials(config.credentialsPath, app.stored);
      reloadAdapters();
      void syncer.refresh([b.store], { buybox: true });
      return send(200, { stores: describeCredentials(app.stored) });
    }
    if (path === '/api/credentials/delete') {
      requireAdmin();
      const b = (await body()) as { store?: unknown };
      if (!isStore(b.store)) return send(400, { error: 'Geçersiz mağaza' });
      const next = { ...app.stored };
      delete next[b.store];
      app.stored = next;
      saveCredentials(config.credentialsPath, next);
      reloadAdapters();
      return send(200, { stores: describeCredentials(app.stored) });
    }
    if (path === '/api/credentials/import') {
      requireAdmin();
      await body();
      if (config.demo) return send(400, { error: 'Demo modunda gerçek API bilgileri alınmaz' });
      const result = importFromOrderPanel(config.orderPanelCredentialsPath, app.stored);
      if (typeof result === 'string') return send(400, { error: result });
      app.stored = result.next;
      saveCredentials(config.credentialsPath, app.stored);
      reloadAdapters();
      if (result.added.length) void syncer.refresh(result.added, { buybox: true });
      return send(200, { added: result.added.map(storeLabel), stores: describeCredentials(app.stored) });
    }
    if (path === '/api/users' && method === 'GET') {
      requireAdmin();
      return send(200, { users: listUsers(db) });
    }
    if (path === '/api/users/create' || path === '/api/users/update') {
      requireAdmin();
      const b = await body();
      const result = path.endsWith('create') ? await createUser(db, b, now) : await updateUser(db, b, user.id);
      return typeof result === 'string' ? send(400, { error: result }) : send(200, { user: result });
    }
    if (path === '/api/users/delete') {
      requireAdmin();
      const problem = deleteUser(db, await body(), user.id);
      return problem ? send(400, { error: problem }) : send(200, { ok: true });
    }
    return send(404, { error: 'Bulunamadı' });
  }

  return async (req: IncomingMessage, res: ServerResponse) => {
    for (const [k, v] of Object.entries(securityHeaders(secure))) res.setHeader(k, v);
    if (!allowedHost(req, config)) {
      res.writeHead(421).end();
      return;
    }
    const path = (req.url ?? '/').split('?')[0]!;
    if (path === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
      return;
    }
    if (!path.startsWith('/api/')) return serveStatic(req, res);
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    const user = sessionUser(db, token, Date.now());
    try {
      await api(req, res, path, user, token);
    } catch (error) {
      if (error instanceof HttpError) return json(req, res, error.status, { error: error.message });
      log('error', 'request_failed', { path, error: errorText(error) });
      if (!res.headersSent) json(req, res, 500, { error: 'Beklenmeyen bir hata oluştu' });
    }
  };
}

function main(): void {
  const config = loadConfig();
  const tls = Boolean(config.tlsCertFile || config.tlsKeyFile);
  if (tls && !(config.tlsCertFile && config.tlsKeyFile)) throw new Error('HTTPS için TLS_CERT ve TLS_KEY birlikte verilmeli.');
  if (!isLoopback(config.host) && !tls && !config.publicOrigin) {
    throw new Error(
      'Panel ağa açılırken bağlantı şifreli (HTTPS) olmalı. Paneli HOST=127.0.0.1 ile çalıştırıp önüne HTTPS ara sunucusu koyun ' +
        've PANEL_ADRESI=https://... yazın, ya da TLS_CERT ve TLS_KEY verin.',
    );
  }
  process.on('unhandledRejection', (reason) => log('error', 'unhandled_rejection', { error: errorText(reason) }));

  const db = openDb(config.dbPath);
  const stored = config.demo ? {} : loadCredentials(config.credentialsPath);
  const http = createHttpGet();
  const app: App = { config, db, adapters: makeAdapters(stored, http, config.demo), stored };
  const syncer = createSyncer(db, app.adapters, {
    syncIntervalMs: config.syncIntervalMs,
    buyboxIntervalMs: config.buyboxIntervalMs,
    // Taze buybox bilgisiyle rekabet kuralları çalışır; gönderilecek fiyat varsa gönderim hemen başlar.
    afterBuybox: (store) => {
      if (runRules(db, store, app.adapters, Date.now()).sent) void runner.kick();
    },
  });
  // Pazaryeri fiyatı kabul edince bir dakika sonra o mağaza yeniden çekilir; fiyat görünürse "doğrulandı" olur.
  const runner = createJobRunner(db, app.adapters, (stores) => setTimeout(() => void syncer.refresh(stores), 60_000).unref(), {
    pollMs: config.demo ? 5_000 : 20_000,
  });

  // Ürün açılınca iki dakika sonra o mağaza çekilir; yeni ilan panelde görünür.
  const listing = createListingService(db, {
    http,
    demo: config.demo,
    stored,
    pollMs: config.demo ? 5_000 : 30_000,
    onCreated: (stores) => setTimeout(() => void syncer.refresh(stores), 120_000).unref(),
  });

  const handle = handler(app, syncer, runner, listing);
  const server = tls ? createHttpsServer({ cert: readFileSync(config.tlsCertFile), key: readFileSync(config.tlsKeyFile) }, handle) : createServer(handle);
  server.headersTimeout = 30_000;
  server.requestTimeout = 120_000;
  server.listen(config.port, config.host, () => {
    log('info', 'started', {
      url: `${tls ? 'https' : 'http'}://${config.host}:${config.port}`,
      publicOrigin: config.publicOrigin || undefined,
      demo: config.demo,
      configured: STORES.filter((s) => app.adapters.get(s)?.isConfigured()),
    });
  });
  syncer.start();
  runner.start();
  listing.start();

  const backup = () => {
    if (!config.backupDir) return;
    try {
      const result = backupIfDue(db, { dir: config.backupDir, keep: config.backupKeep, credentialsPath: config.credentialsPath, nowMs: Date.now() });
      if (result.created) log('info', 'backup_ok', { file: result.dbFile });
    } catch (error) {
      log('error', 'backup_failed', { error: errorText(error) });
    }
  };
  setTimeout(backup, 60_000).unref();
  setInterval(backup, 3_600_000).unref();

  const shutdown = () => {
    server.close();
    syncer.stop();
    runner.stop();
    listing.stop();
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
