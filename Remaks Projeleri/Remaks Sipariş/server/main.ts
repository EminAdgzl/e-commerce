import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { extname, join, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { DatabaseSync } from 'node:sqlite';
import { fileExtension, withStore } from './adapters/common.ts';
import { createDemoAdapter } from './adapters/demo.ts';
import { createHepsiburadaAdapter } from './adapters/hepsiburada.ts';
import { createIdefixAdapter } from './adapters/idefix.ts';
import { createKoctasAdapter } from './adapters/koctas.ts';
import { createN11Adapter } from './adapters/n11.ts';
import { createPazaramaAdapter } from './adapters/pazarama.ts';
import { createPttavmAdapter } from './adapters/pttavm.ts';
import { createTrendyolAdapter } from './adapters/trendyol.ts';
import { buildBoard } from './board.ts';
import {
  CARGO_BATCH_MAX,
  cargoLog,
  cargoPrecheck,
  describeCargoError,
  logCargoChange,
  recentCargoChanges,
  type CargoItemResult,
} from './cargo.ts';
import { checkSplitPlan, describeSplitError, logSplit, recentSplit, splitLog } from './split.ts';
import {
  describeLabelError,
  LABEL_BATCH_MAX,
  LABEL_MAX_BOXES,
  labelPrecheck,
  logLabelFetch,
  recentLabelFetches,
  type LabelItemResult,
} from './labels.ts';
import { claimItems, claimSummary, listClaims, logClaimAction, markClaimDecision, recentClaimAction, type ClaimFile } from './claims.ts';
import { loadConfig, type Config } from './config.ts';
import {
  accountIdentity,
  applyEntry,
  applyStored,
  clearEntry,
  configSection,
  connectionFailureMessage,
  describeCredentials,
  duplicateStoreError,
  loadCredentials,
  mergeEntry,
  saveCredentials,
  type StoredCredentials,
  type StoredEntry,
} from './credentials.ts';
import { openDb } from './db.ts';
import { BASE_LABEL, baseMarketplace, CARGO_CHANGE_MARKETPLACES, CARGO_PROVIDERS, cargoProviderName, MARKETPLACES, type Adapter, type Marketplace } from './domain.ts';
import { createHttpGet, PermanentError, type HttpGet } from './http-client.ts';
import { log } from './log.ts';
import { deleteName, importNames, listNames, missingCodes, saveName } from './names.ts';
import { listQuestions, markAnswered, questionStatus, questionSummary } from './questions.ts';
import { BASIS_DAYS, buildProductionPlan, buildSalesReport, parseReportQuery } from './reports.ts';
import { listSent, parseSentQuery } from './shipped.ts';
import { saveStock, saveStockBulk } from './stock.ts';
import { buildSkuAudit } from './skuAudit.ts';
import { backupIfDue, lastBackupAt } from './backup.ts';
import { createSyncer, reclassifyUnknown, type Syncer } from './sync.ts';
import { describePickingError, logPicking, PICKING_BATCH_MAX, pickingPrecheck, recentPickings, type PickingItemResult } from './picking.ts';
import { createByteBudget, sameSecret, securityHeaders, unsafeStaticPath } from './security.ts';
import { addTemplate, countTemplateUse, deleteTemplate, listTemplates, reorderTemplates } from './templates.ts';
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
  SESSION_COOKIE,
  SESSION_MS,
  sessionUser,
  setupFirstAdmin,
  updateUser,
  userCount,
  type PanelUser,
} from './users.ts';

const WEB_ROOT = resolve('dist/web');
const MAX_BODY_BYTES = 10_000;
const MAX_CODE_LENGTH = 120;
/** 5 dosya × 5 MB, base64 ile büyür; JSON payı dahil. */
const MAX_CLAIM_BODY_BYTES = 36 * 1024 * 1024;
/** Başarılı ya da sonucu belirsiz işlemden sonra aynı talebe bu süre içinde ikinci işlem gönderilmez. */
const REPEAT_GUARD_MS = 30 * 60_000;
/**
 * Aynı anda okunan büyük gövdelerin toplamı (yaklaşık iki dosyalı iade reddi). Aşan istek beklemeden
 * reddedilir; birçok büyük isteğin aynı anda gelmesi paneli bellek yetmezliğinden düşüremez.
 */
const LARGE_BODY_BUDGET = createByteBudget(2 * MAX_CLAIM_BODY_BYTES);

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};
const GZIP_CACHE = new Map<string, Buffer>();

function makeAdapter(marketplace: Marketplace, config: Config, http: HttpGet): Adapter {
  switch (marketplace) {
    case 'trendyol':
    case 'trendyol_modaks':
      return withStore(createTrendyolAdapter(config[marketplace], http), marketplace);
    case 'hepsiburada':
    case 'hepsiburada_modaks':
    case 'hepsiburada_violet':
      return withStore(createHepsiburadaAdapter(config[marketplace], http), marketplace);
    case 'n11':
    case 'n11_modaks':
      return withStore(createN11Adapter(config[marketplace], http), marketplace);
    case 'idefix':
    case 'idefix_modaks':
      return withStore(createIdefixAdapter(config[marketplace], http), marketplace);
    case 'pazarama':
    case 'pazarama_modaks':
      return withStore(createPazaramaAdapter(config[marketplace], http), marketplace);
    case 'koctas':
    case 'koctas_modaks':
      return withStore(createKoctasAdapter(config[marketplace], http), marketplace);
    case 'pttavm':
    case 'pttavm_modaks':
      return withStore(createPttavmAdapter(config[marketplace], http), marketplace);
  }
}

function buildAdapters(config: Config): Adapter[] {
  if (config.demo) {
    const anchor = Date.now();
    return MARKETPLACES.map((m) => createDemoAdapter(m, anchor));
  }
  const http = createHttpGet();
  return MARKETPLACES.map((m) => makeAdapter(m, config, http));
}

const isLoopback = (host: string) => host === '127.0.0.1' || host === '::1' || host === 'localhost';

/**
 * Yerel çalışırken başka bir alan adının bu sunucuya yönlendirilmesini (DNS rebinding) engeller.
 * Önde HTTPS ara sunucusu varsa (PANEL_ADRESI) onun alan adı da kabul edilir.
 */
function allowedHost(req: IncomingMessage, config: Config): boolean {
  if (!isLoopback(config.host)) return true;
  const raw = req.headers.host ?? '';
  if (config.publicOrigin && raw === new URL(config.publicOrigin).host) return true;
  return isLoopback(raw.replace(/:\d+$/, '').replace(/^\[|\]$/g, ''));
}

/** Sipariş listesi 2 MB'ı bulabiliyor; tarayıcı kabul ediyorsa sıkıştırılır (yaklaşık 10 kat küçülür). */
const COMPRESS_MIN_BYTES = 1024;

function json(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  const headers: Record<string, string> = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  const accepts = String(res.req?.headers['accept-encoding'] ?? '');
  if (text.length >= COMPRESS_MIN_BYTES && /\bgzip\b/.test(accepts)) {
    res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
    res.end(gzipSync(text, { level: 6 }));
    return;
  }
  res.writeHead(status, headers);
  res.end(text);
}

function authorized(req: IncomingMessage, password: string): boolean {
  if (!password) return true;
  const header = req.headers.authorization ?? '';
  if (!header.startsWith('Basic ')) return false;
  const supplied = Buffer.from(header.slice(6), 'base64').toString('utf8').split(':').slice(1).join(':');
  return sameSecret(supplied, password);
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

/**
 * JSON gövdeyi okur. Bildirilen boyut sınırı aşıyorsa hiç okumaz; büyük gövdeler (10 KB üstü)
 * ortak bellek payından düşer ve pay doluysa istek "meşgul" ile reddedilir.
 */
async function readBody(req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<unknown> {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error('body_too_large');
  const shared = maxBytes > MAX_BODY_BYTES;
  const chunks: Buffer[] = [];
  let size = 0;
  let taken = 0;
  try {
    for await (const chunk of req) {
      const length = (chunk as Buffer).length;
      size += length;
      if (size > maxBytes) throw new Error('body_too_large');
      if (shared) {
        if (!LARGE_BODY_BUDGET.take(length)) throw new Error('server_busy');
        taken += length;
      }
      chunks.push(chunk as Buffer);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    LARGE_BODY_BUDGET.give(taken);
  }
}

/**
 * Çerez JavaScript'ten okunamaz ve başka sitelerden gelen isteklerle gönderilmez.
 * Panel HTTPS ile açılıyorsa çerez yalnızca şifreli bağlantıda gönderilir (Secure).
 */
function sessionCookie(token: string | null, secure: boolean): string {
  const value = token ? encodeURIComponent(token) : '';
  const maxAge = token ? Math.floor(SESSION_MS / 1000) : 0;
  return `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

function saveSkuMap(db: DatabaseSync, body: unknown, nowMs: number): string | null {
  if (typeof body !== 'object' || body === null) return 'Geçersiz istek';
  const { marketplace, rawStockCode, masterSku } = body as Record<string, unknown>;
  if (!MARKETPLACES.includes(marketplace as Marketplace)) return 'Geçersiz pazaryeri';
  // Boş kod eşlenirse o pazaryerindeki tüm kodsuz ürünler tek ürün gibi toplanırdı.
  if (typeof rawStockCode !== 'string' || !rawStockCode.trim() || rawStockCode.length > MAX_CODE_LENGTH) {
    return 'Geçersiz stok kodu';
  }
  if (typeof masterSku !== 'string') return 'Ana kod zorunlu';
  const master = masterSku.trim();
  if (!master || master.length > MAX_CODE_LENGTH) return 'Ana kod zorunlu';
  db.prepare(`
    INSERT INTO sku_map (marketplace, raw_stock_code, master_sku, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (marketplace, raw_stock_code) DO UPDATE SET
      master_sku = excluded.master_sku, updated_at = excluded.updated_at
  `).run(marketplace as string, rawStockCode, master, nowMs);
  return null;
}

function serveStatic(req: IncomingMessage, res: ServerResponse): void {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://panel').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let file = resolve(join(WEB_ROOT, pathname));
  // Klasör dışına çıkan yol, Windows aygıt adı (CON, NUL...) ya da ":" içeren yol hiç açılmaz.
  if ((file !== WEB_ROOT && !file.startsWith(WEB_ROOT + sep)) || unsafeStaticPath(pathname)) {
    res.writeHead(404).end();
    return;
  }
  // Yalnızca sıradan dosyalar okunur; yoksa (ya da klasörse) arayüzün ana sayfası verilir.
  if (!existsSync(file) || !statSync(file).isFile()) file = join(WEB_ROOT, 'index.html');
  if (!existsSync(file)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Arayüz derlenmemiş. Önce "npm run build" çalıştırın.');
    return;
  }
  const type = MIME[extname(file)] ?? 'application/octet-stream';
  // Derlenen dosyaların adında içerik özeti var; değişince adı da değişir, bu yüzden uzun süre saklanabilir.
  const cache = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  const content = readFileSync(file);
  if (/^(text\/|application\/json|image\/svg|application\/wasm)/.test(type) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
    // Derlenmiş dosyalar değişmez; sıkıştırılmış hali bir kez hazırlanır (etiket çizicisi 7 MB).
    const immutable = pathname.startsWith('/assets/');
    const packed = (immutable && GZIP_CACHE.get(file)) || gzipSync(content);
    if (immutable && GZIP_CACHE.size < 200) GZIP_CACHE.set(file, packed);
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
    res.end(packed);
    return;
  }
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache });
  res.end(content);
}

function handler(config: Config, db: DatabaseSync, adapters: Adapter[], syncer: Syncer, stored: StoredCredentials) {
  /** Bilgiyi kaydeder. Hesap değiştiyse eski hesabın siparişleri silinir; stok kodu eşlemeleri kalır. */
  const updateCredentials = (marketplace: Marketplace, entry: StoredEntry | null) => {
    const before = accountIdentity(config, marketplace);
    const next: StoredCredentials = { ...stored };
    if (entry) next[marketplace] = entry;
    else delete next[marketplace];
    saveCredentials(config.credentialsPath, next);
    if (entry) {
      stored[marketplace] = entry;
      applyEntry(config, marketplace, entry);
    } else {
      delete stored[marketplace];
      clearEntry(config, marketplace);
    }
    log('info', 'credentials_changed', { marketplace, removed: entry === null });

    if (config.demo) return;
    if (accountIdentity(config, marketplace) !== before) {
      db.prepare('DELETE FROM order_lines WHERE marketplace = ?').run(marketplace);
      db.prepare('DELETE FROM questions WHERE marketplace = ?').run(marketplace);
      db.prepare('DELETE FROM claims WHERE marketplace = ?').run(marketplace);
      db.prepare('DELETE FROM history_runs WHERE marketplace = ?').run(marketplace);
    } else {
      // Yanlış anahtar yüzünden yarım kalan geçmiş çekimi yeni bilgilerle hemen yeniden denensin.
      db.prepare(`DELETE FROM history_runs WHERE marketplace = ? AND status = 'error'`).run(marketplace);
    }
    syncer.invalidate(marketplace);
    const adapter = adapters.find((a) => a.marketplace === marketplace);
    if (adapter) void syncer.syncOne(adapter);
  };

  const credentialsRoute = async (path: string, req: IncomingMessage, res: ServerResponse): Promise<void> => {
    let body: Record<string, unknown>;
    try {
      body = (await readBody(req)) as Record<string, unknown>;
    } catch {
      return json(res, 400, { error: 'Geçersiz istek' });
    }
    const marketplace = body?.marketplace as Marketplace;
    if (!MARKETPLACES.includes(marketplace)) return json(res, 400, { error: 'Geçersiz pazaryeri' });

    if (path === '/api/credentials/clear') {
      updateCredentials(marketplace, null);
      return json(res, 200, { credentials: describeCredentials(config, stored) });
    }

    const merged = mergeEntry(marketplace, configSection(config, marketplace), body);
    if (!merged.entry) return json(res, 400, { error: merged.error });
    const duplicate = duplicateStoreError(config, marketplace, merged.entry);
    if (duplicate) return json(res, 400, { error: duplicate });

    if (path === '/api/credentials/test') {
      const probe = structuredClone(config);
      applyEntry(probe, marketplace, merged.entry);
      try {
        await makeAdapter(marketplace, probe, createHttpGet({ retries: 0, timeoutMs: 15_000 })).testConnection(Date.now());
        return json(res, 200, { ok: true, message: 'Bağlantı başarılı. Bilgiler doğru görünüyor.' });
      } catch (error) {
        return json(res, 200, { ok: false, message: connectionFailureMessage(marketplace, (error as Error).message) });
      }
    }

    updateCredentials(marketplace, merged.entry);
    return json(res, 200, { credentials: describeCredentials(config, stored) });
  };

  const claimLocks = new Set<string>();
  const cargoLocks = new Set<string>();
  /** Aynı soruya iki kişi (ya da iki sekme) aynı anda cevap gönderemez. */
  const answerLocks = new Set<string>();
  /** Panel HTTPS ile açılıyor (kendi sertifikası ya da önde HTTPS ara sunucusu). */
  const servedOverHttps = Boolean(config.tlsCertFile) || Boolean(config.publicOrigin);
  const secureCookie = servedOverHttps;
  const responseHeaders = Object.entries(securityHeaders(servedOverHttps));

  /**
   * Seçili paketler için değiştirilebilecek kargo firmaları. Trendyol'da sabit liste; Hepsiburada her paket için
   * ayrı liste verir, panel kaç pakette uygun olduğunu sayar. En fazla 40 paket sorulur.
   */
  const cargoOptionsRoute = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const params = new URL(req.url ?? '/', 'http://panel').searchParams;
    const marketplace = params.get('marketplace') as Marketplace;
    const packageIds = (params.get('packages') ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 40);
    if (!CARGO_CHANGE_MARKETPLACES.includes(marketplace) || packageIds.length === 0) return json(res, 400, { error: 'Geçersiz istek' });
    if (baseMarketplace(marketplace) === 'trendyol') {
      return json(res, 200, { options: CARGO_PROVIDERS.map((p) => ({ code: p.code, name: p.name, count: packageIds.length })), asked: packageIds.length, failed: 0 });
    }
    const adapter = adapters.find((a) => a.marketplace === marketplace);
    if (!adapter?.cargoOptions || !adapter.isConfigured()) return json(res, 400, { error: 'Bu mağazanın API bağlantısı yok.' });
    const counts = new Map<string, { name: string; count: number }>();
    let failed = 0;
    let lastError = '';
    for (let i = 0; i < packageIds.length; i += 4) {
      await Promise.all(
        packageIds.slice(i, i + 4).map(async (id) => {
          try {
            for (const option of await adapter.cargoOptions!(id)) {
              const entry = counts.get(option.code) ?? { name: option.name, count: 0 };
              entry.count++;
              counts.set(option.code, entry);
            }
          } catch (error) {
            failed++;
            lastError = describeCargoError(error, BASE_LABEL[baseMarketplace(marketplace)]).message;
          }
        }),
      );
    }
    if (failed === packageIds.length) return json(res, 502, { error: lastError || 'Kargo firmaları alınamadı.' });
    const options = [...counts].map(([code, v]) => ({ code, name: v.name, count: v.count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'tr'));
    return json(res, 200, { options, asked: packageIds.length, failed });
  };
  const splitLocks = new Set<string>();

  /**
   * Trendyol paket bölme. Geri alınamaz: eski paket kapanır, yeni paket numaraları oluşur. Yalnızca panelde onay
   * verilince, paket başına tek istekle gelir; plan sunucuda paketin kayıtlı kalemlerine göre yeniden denetlenir.
   */
  const splitRoute = async (req: IncomingMessage, res: ServerResponse, user: PanelUser): Promise<void> => {
    let body: Record<string, unknown>;
    try {
      body = (await readBody(req)) as Record<string, unknown>;
    } catch {
      return json(res, 400, { error: 'Geçersiz istek' });
    }
    const marketplace = body?.marketplace as Marketplace;
    const packageId = typeof body?.packageId === 'string' ? body.packageId : '';
    if (!packageId) return json(res, 400, { error: 'Geçersiz paket' });
    if (!MARKETPLACES.includes(marketplace)) return json(res, 400, { error: 'Geçersiz pazaryeri', status: 'atlandi' });
    const market = BASE_LABEL[baseMarketplace(marketplace)];
    const checked = checkSplitPlan(db, marketplace, packageId, body.plan);
    if (typeof checked === 'string') return json(res, 400, { error: checked, status: 'atlandi' });
    const adapter = adapters.find((a) => a.marketplace === marketplace);
    if (!adapter?.splitPackage || !adapter.isConfigured()) return json(res, 400, { error: 'Bu mağazanın API bağlantısı yok.', status: 'atlandi' });
    const recent = recentSplit(db, marketplace, packageId, Date.now());
    if (recent) {
      return json(res, 409, {
        status: 'atlandi',
        error:
          recent.result === 'ok'
            ? 'Bu paket için az önce bölme isteği gönderildi; Trendyol yeni paketleri oluşturuyor. Listeyi birkaç dakika sonra kontrol edin.'
            : 'Önceki bölme isteğinin sonucu belli değil. Tekrar göndermeden önce birkaç dakika sonra listeye bakın.',
      });
    }
    const lockKey = `${marketplace}|${packageId}`;
    if (splitLocks.has(lockKey)) return json(res, 409, { error: 'Bu paket için işlem sürüyor.', status: 'atlandi' });
    splitLocks.add(lockKey);
    const entry = { marketplace, packageId, orderNumber: checked.orderNumber, plan: checked.plan, actor: user.displayName };
    try {
      await adapter.splitPackage(packageId, checked.plan);
    } catch (error) {
      const { result, message } = describeSplitError(error, market);
      logSplit(db, { ...entry, at: Date.now(), result, error: message });
      log('error', 'split_failed', { marketplace, packageId, result, error: (error as Error).message });
      if (result === 'belirsiz') setTimeout(() => void syncer.syncOne(adapter), 30_000);
      return json(res, 502, { error: message, status: result });
    } finally {
      splitLocks.delete(lockKey);
    }
    logSplit(db, { ...entry, at: Date.now(), result: 'ok', error: null });
    log('info', 'split_sent', { marketplace, packageId, packages: checked.plan.length, userId: user.id });
    // Trendyol yeni paketleri asenkron oluşturuyor; liste kısa süre sonra yenilenir.
    setTimeout(() => void syncer.syncOne(adapter), 30_000);
    return json(res, 200, { status: 'ok', packages: checked.plan.length });
  };
  const cargoSyncTimers = new Map<Marketplace, NodeJS.Timeout>();
  const labelLocks = new Set<string>();

  /**
   * Kargo etiketi (Trendyol ve Hepsiburada). Panel seçilen paketleri en fazla 10'luk parçalarla ister; etiketler
   * yanıtta döner, panelde resme çevrilip yazdırılır. Etiket saklanmaz; yalnızca kim ne zaman aldı kaydedilir.
   */
  const labelRoute = async (req: IncomingMessage, res: ServerResponse, user: PanelUser): Promise<void> => {
    let body: Record<string, unknown>;
    try {
      body = (await readBody(req)) as Record<string, unknown>;
    } catch {
      return json(res, 400, { error: 'Geçersiz istek' });
    }
    const packages = body?.packages;
    const validBoxes = (b: unknown) => b === undefined || (Number.isInteger(b) && (b as number) >= 1 && (b as number) <= LABEL_MAX_BOXES);
    if (
      !Array.isArray(packages) ||
      packages.length === 0 ||
      packages.length > LABEL_BATCH_MAX ||
      !packages.every(
        (p) => typeof p?.packageId === 'string' && p.packageId && p.packageId.length <= 120 && MARKETPLACES.includes(p?.marketplace) && validBoxes(p?.boxes),
      )
    ) {
      return json(res, 400, { error: 'Geçersiz paket listesi' });
    }
    const results: LabelItemResult[] = [];
    for (const item of packages as Array<{ marketplace: Marketplace; packageId: string; boxes?: number }>) {
      const { marketplace, packageId } = item;
      const { pkg, skip } = labelPrecheck(db, marketplace, packageId);
      const orderNumber = pkg?.orderNumber ?? '';
      if (skip) {
        results.push({ marketplace, packageId, orderNumber, status: 'atlandi', message: skip, labels: [] });
        continue;
      }
      const adapter = adapters.find((a) => a.marketplace === marketplace);
      if (!adapter?.fetchLabel || !adapter.isConfigured()) {
        results.push({ marketplace, packageId, orderNumber, status: 'atlandi', message: 'Bu mağazanın API bağlantısı yok.', labels: [] });
        continue;
      }
      const lockKey = `${marketplace}|${packageId}`;
      if (labelLocks.has(lockKey)) {
        results.push({ marketplace, packageId, orderNumber, status: 'atlandi', message: 'Bu paketin etiketi şu an isteniyor.', labels: [] });
        continue;
      }
      labelLocks.add(lockKey);
      const entry = { marketplace, packageId, orderNumber, actor: user.displayName };
      try {
        const { files: labels, note } = await adapter.fetchLabel({ packageId, cargoCode: pkg!.cargoCode, boxes: item.boxes ?? 1 });
        // Eksik etiket uyarısı kayda da yazılır; satırda sonradan da görünür.
        logLabelFetch(db, { ...entry, at: Date.now(), result: 'ok', error: note, count: labels.length });
        results.push({ marketplace, packageId, orderNumber, status: 'ok', message: `${labels.length} etiket alındı.`, labels, note });
      } catch (error) {
        const { result, message } = describeLabelError(error, marketplace);
        logLabelFetch(db, { ...entry, at: Date.now(), result, error: message, count: 0 });
        log('error', 'label_fetch_failed', { marketplace, packageId, result, error: (error as Error).message });
        results.push({ marketplace, packageId, orderNumber, status: result, message, labels: [] });
      } finally {
        labelLocks.delete(lockKey);
      }
      // Toplu istekte pazaryerine art arda yüklenmemek için kısa ara.
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    log('info', 'labels_fetched', {
      userId: user.id,
      packages: results.length,
      ok: results.filter((r) => r.status === 'ok').length,
      failed: results.filter((r) => r.status === 'hata' || r.status === 'belirsiz').length,
    });
    return json(res, 200, { results });
  };

  const pickingLocks = new Set<string>();

  /**
   * Trendyol "toplamaya alındı" (Picking) bildirimi; ortak etiketten önce istenir. Statü geri alınamaz: her paket
   * için tek deneme, sonuç kaydedilir; yanıtı gelmeyen paket 30 dakika yeniden gönderilmez.
   */
  const pickingRoute = async (req: IncomingMessage, res: ServerResponse, user: PanelUser): Promise<void> => {
    let body: Record<string, unknown>;
    try {
      body = (await readBody(req)) as Record<string, unknown>;
    } catch {
      return json(res, 400, { error: 'Geçersiz istek' });
    }
    const packages = body?.packages;
    if (
      !Array.isArray(packages) ||
      packages.length === 0 ||
      packages.length > PICKING_BATCH_MAX ||
      !packages.every((p) => typeof p?.packageId === 'string' && p.packageId && p.packageId.length <= 120 && MARKETPLACES.includes(p?.marketplace))
    ) {
      return json(res, 400, { error: 'Geçersiz paket listesi' });
    }
    const results: PickingItemResult[] = [];
    const touched = new Set<Marketplace>();
    for (const item of packages as Array<{ marketplace: Marketplace; packageId: string }>) {
      const { marketplace, packageId } = item;
      const { orderNumber, lines, skip } = pickingPrecheck(db, marketplace, packageId, Date.now());
      if (skip) {
        results.push({ marketplace, packageId, orderNumber, status: 'atlandi', message: skip });
        continue;
      }
      const adapter = adapters.find((a) => a.marketplace === marketplace);
      if (!adapter?.markPicking || !adapter.isConfigured()) {
        results.push({ marketplace, packageId, orderNumber, status: 'atlandi', message: 'Bu mağazanın API bağlantısı yok.' });
        continue;
      }
      const lockKey = `${marketplace}|${packageId}`;
      if (pickingLocks.has(lockKey)) {
        results.push({ marketplace, packageId, orderNumber, status: 'atlandi', message: 'Bu paket için işlem sürüyor.' });
        continue;
      }
      pickingLocks.add(lockKey);
      const entry = { marketplace, packageId, orderNumber, actor: user.displayName };
      try {
        await adapter.markPicking(packageId, lines);
        logPicking(db, { ...entry, at: Date.now(), result: 'ok', error: null });
        results.push({ marketplace, packageId, orderNumber, status: 'ok', message: 'Trendyol kabul etti; paket işleme alındı.' });
        touched.add(marketplace);
      } catch (error) {
        const { result, message } = describePickingError(error, marketplace);
        logPicking(db, { ...entry, at: Date.now(), result, error: message });
        log('error', 'picking_failed', { marketplace, packageId, result, error: (error as Error).message });
        results.push({ marketplace, packageId, orderNumber, status: result, message });
        if (result === 'belirsiz') touched.add(marketplace);
      } finally {
        pickingLocks.delete(lockKey);
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    // Yeni statü sonraki çekimde gelir; liste kısa süre sonra yenilenir.
    for (const marketplace of touched) {
      clearTimeout(cargoSyncTimers.get(marketplace));
      const adapter = adapters.find((a) => a.marketplace === marketplace)!;
      cargoSyncTimers.set(marketplace, setTimeout(() => void syncer.syncOne(adapter), 15_000));
    }
    log('info', 'picking_sent', {
      userId: user.id,
      packages: results.length,
      ok: results.filter((r) => r.status === 'ok').length,
      failed: results.filter((r) => r.status === 'hata' || r.status === 'belirsiz').length,
    });
    return json(res, 200, { results });
  };

  /**
   * Trendyol kargo firması değişikliği. Panel seçilen paketleri en fazla 20'lik parçalarla gönderir; her paket
   * için tek deneme yapılır, sonuç (Trendyol'un ret sebebi dahil) kaydedilir ve ekrana döner.
   */
  const cargoRoute = async (req: IncomingMessage, res: ServerResponse, user: PanelUser): Promise<void> => {
    let body: Record<string, unknown>;
    try {
      body = (await readBody(req)) as Record<string, unknown>;
    } catch {
      return json(res, 400, { error: 'Geçersiz istek' });
    }
    const provider = typeof body?.provider === 'string' ? body.provider.trim() : '';
    const packages = body?.packages;
    if (
      !Array.isArray(packages) ||
      packages.length === 0 ||
      packages.length > CARGO_BATCH_MAX ||
      !packages.every((p) => typeof p?.packageId === 'string' && p.packageId && MARKETPLACES.includes(p?.marketplace))
    ) {
      return json(res, 400, { error: 'Geçersiz paket listesi' });
    }
    // Trendyol ve Hepsiburada firma kodları farklı; bir istekte tek pazaryeri olur.
    const bases = new Set((packages as Array<{ marketplace: Marketplace }>).map((p) => baseMarketplace(p.marketplace)));
    if (bases.size !== 1) return json(res, 400, { error: 'Trendyol ve Hepsiburada paketlerini ayrı ayrı değiştirin.' });
    const base = [...bases][0]!;
    const validProvider =
      base === 'trendyol' ? CARGO_PROVIDERS.some((p) => p.code === provider) : /^[\p{L}\p{N} ._-]{1,40}$/u.test(provider);
    if (!validProvider) return json(res, 400, { error: 'Geçerli bir kargo firması seçin.' });
    const providerName =
      base === 'trendyol'
        ? cargoProviderName(provider)
        : typeof body?.providerName === 'string' && body.providerName.trim()
          ? body.providerName.trim().slice(0, 60)
          : provider;
    const market = BASE_LABEL[base];

    const results: CargoItemResult[] = [];
    const changed = new Set<Marketplace>();
    for (const item of packages as Array<{ marketplace: Marketplace; packageId: string }>) {
      const { marketplace, packageId } = item;
      const nowMs = Date.now();
      const { pkg, skip } = cargoPrecheck(db, marketplace, packageId, provider, nowMs, providerName);
      const orderNumber = pkg?.orderNumber ?? '';
      if (skip) {
        results.push({ marketplace, packageId, orderNumber, status: 'atlandi', message: skip });
        continue;
      }
      const adapter = adapters.find((a) => a.marketplace === marketplace);
      if (!adapter?.changeCargo || !adapter.isConfigured()) {
        results.push({ marketplace, packageId, orderNumber, status: 'atlandi', message: 'Bu mağazanın API bağlantısı yok.' });
        continue;
      }
      const lockKey = `${marketplace}|${packageId}`;
      if (cargoLocks.has(lockKey)) {
        results.push({ marketplace, packageId, orderNumber, status: 'atlandi', message: 'Bu paket için işlem sürüyor.' });
        continue;
      }
      cargoLocks.add(lockKey);
      const entry = { marketplace, packageId, orderNumber, fromCompany: pkg!.cargoCompany, toProvider: provider, toName: providerName, actor: user.displayName };
      try {
        await adapter.changeCargo(packageId, provider);
        logCargoChange(db, { ...entry, at: Date.now(), result: 'ok', error: null });
        results.push({ marketplace, packageId, orderNumber, status: 'ok', message: `${market} kabul etti. Yeni firma birkaç dakika içinde listede görünür.` });
        changed.add(marketplace);
      } catch (error) {
        const { result, message } = describeCargoError(error, market);
        logCargoChange(db, { ...entry, at: Date.now(), result, error: message });
        log('error', 'cargo_change_failed', { marketplace, packageId, provider, result, error: (error as Error).message });
        results.push({ marketplace, packageId, orderNumber, status: result, message });
        if (result === 'belirsiz') changed.add(marketplace);
      } finally {
        cargoLocks.delete(lockKey);
      }
      // Toplu gönderimde Trendyol'a art arda yüklenmemek için kısa ara.
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    // Trendyol değişikliği birkaç saniye geç yansıtabiliyor; listedeki kargo firması kısa süre sonra yenilenir.
    for (const marketplace of changed) {
      clearTimeout(cargoSyncTimers.get(marketplace));
      const adapter = adapters.find((a) => a.marketplace === marketplace)!;
      cargoSyncTimers.set(marketplace, setTimeout(() => void syncer.syncOne(adapter), 20_000));
    }
    log('info', 'cargo_change_sent', {
      userId: user.id,
      provider,
      packages: results.length,
      ok: results.filter((r) => r.status === 'ok').length,
      failed: results.filter((r) => r.status === 'hata' || r.status === 'belirsiz').length,
    });
    return json(res, 200, { results });
  };

  /**
   * İade onayı ve reddi geri alınamaz, para iadesini doğrudan etkiler. Yalnızca panelde onay penceresi
   * kabul edilince gelir; tek deneme yapılır, sonuç ne olursa olsun kaydedilir.
   */
  const claimActionRoute = async (action: 'ONAY' | 'RET', req: IncomingMessage, res: ServerResponse, user: PanelUser): Promise<void> => {
    let body: Record<string, unknown>;
    try {
      // Ret 5 dosyaya kadar (dosya başına 5 MB, base64 ile yaklaşık 6,7 MB) taşıyabilir.
      body = (await readBody(req, action === 'RET' ? MAX_CLAIM_BODY_BYTES : MAX_BODY_BYTES)) as Record<string, unknown>;
    } catch (error) {
      if ((error as Error).message === 'server_busy') {
        return json(res, 503, { error: 'Şu an başka büyük dosyalar yükleniyor. Biraz sonra tekrar gönderin.' });
      }
      return json(res, 400, { error: 'İstek okunamadı ya da dosyalar çok büyük.' });
    }
    const marketplace = body?.marketplace as Marketplace;
    const claimId = body?.claimId;
    const itemIds = body?.itemIds;
    if (
      !MARKETPLACES.includes(marketplace) ||
      typeof claimId !== 'string' ||
      !Array.isArray(itemIds) ||
      itemIds.length === 0 ||
      !itemIds.every((id) => typeof id === 'string') ||
      new Set(itemIds).size !== itemIds.length
    ) {
      return json(res, 400, { error: 'Geçersiz istek' });
    }
    const adapter = adapters.find((a) => a.marketplace === marketplace);
    const rules = adapter?.claimRules;
    if (!adapter?.approveClaim || !adapter.rejectClaim || !rules || !adapter.isConfigured()) {
      return json(res, 400, { error: 'Bu mağazanın iadeleri panelden yanıtlanamıyor.' });
    }
    const items = claimItems(db, marketplace, claimId);
    if (items.length === 0) return json(res, 404, { error: 'İade talebi bulunamadı.' });
    const selected = items.filter((i) => (itemIds as string[]).includes(i.itemId));
    if (selected.length !== itemIds.length) return json(res, 400, { error: 'Seçilen kalemler bu talebe ait değil.' });
    if (selected.some((i) => i.status !== 'BEKLIYOR')) return json(res, 409, { error: 'Bu iade artık onay ya da ret beklemiyor. Liste yenileniyor.' });
    const blocked = selected.map((i) => adapter.claimBlock?.(i) ?? null).find(Boolean);
    if (blocked) return json(res, 409, { error: blocked });
    const last = recentClaimAction(db, marketplace, claimId, itemIds as string[], Date.now() - REPEAT_GUARD_MS);
    if (last) {
      return json(res, 409, {
        error: last === 'ok'
          ? 'Bu talep birkaç dakika önce panelden yanıtlandı; pazaryeri durumu güncelleniyor.'
          : 'Önceki işlemin sonucu belli değil. Tekrar göndermeden önce birkaç dakika sonra listeye bakın.',
      });
    }

    let reasonId: string | null = null;
    let description = '';
    const files: ClaimFile[] = [];
    if (action === 'RET') {
      reasonId = typeof body.reasonId === 'string' ? body.reasonId : '';
      description = typeof body.description === 'string' ? body.description.trim() : '';
      let reasons;
      try {
        reasons = await adapter.claimReasons!();
      } catch {
        return json(res, 502, { error: 'Ret sebepleri pazaryerinden alınamadı. Birazdan tekrar deneyin.' });
      }
      const claimType = selected[0]!.claimType;
      const reason = reasons.find((r) => r.id === reasonId && (!r.claimTypes || r.claimTypes.includes(claimType)));
      if (!reason) return json(res, 400, { error: 'Geçerli bir ret sebebi seçin.' });
      if (description.length < rules.descriptionMin || description.length > rules.descriptionMax) {
        return json(res, 400, {
          error: rules.descriptionMin > 0
            ? `Açıklama ${rules.descriptionMin} ile ${rules.descriptionMax} karakter arasında olmalı.`
            : `Açıklama en fazla ${rules.descriptionMax} karakter olabilir.`,
        });
      }
      const rawFiles = Array.isArray(body.files) ? body.files : [];
      if (rawFiles.length > 0 && !rules.files) return json(res, 400, { error: 'Bu pazaryeri retle dosya kabul etmiyor.' });
      if (rules.files) {
        if (rawFiles.length > rules.files.maxCount) return json(res, 400, { error: `En fazla ${rules.files.maxCount} dosya eklenebilir.` });
        for (const raw of rawFiles) {
          const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 120) : '';
          const data = typeof raw?.data === 'string' ? raw.data : '';
          if (!name || !data) return json(res, 400, { error: 'Dosya okunamadı.' });
          if (!rules.files.extensions.includes(fileExtension(name))) {
            return json(res, 400, { error: `${name}: bu dosya türü kabul edilmiyor (${rules.files.extensions.join(', ')}).` });
          }
          const bytes = Buffer.from(data, 'base64');
          if (bytes.length === 0) return json(res, 400, { error: `${name}: dosya boş.` });
          if (bytes.length > rules.files.maxBytes) {
            return json(res, 400, { error: `${name}: dosya ${Math.round(rules.files.maxBytes / 1024 / 1024)} MB sınırını aşıyor.` });
          }
          files.push({ name, data: bytes });
        }
      }
      if (reason.needsFile && files.length === 0) return json(res, 400, { error: 'Bu ret sebebi için fotoğraf, video ya da belge eklemek zorunlu.' });
    }

    const lockKey = `${marketplace}|${claimId}`;
    if (claimLocks.has(lockKey)) return json(res, 409, { error: 'Bu talep için işlem sürüyor.' });
    // Ret sebepleri beklenirken (ağ isteği) başka biri aynı talebi onaylamış olabilir: kilit alınmadan
    // önce durum ve son işlem bir kez daha kontrol edilir.
    const fresh = claimItems(db, marketplace, claimId).filter((i) => (itemIds as string[]).includes(i.itemId));
    if (fresh.length !== itemIds.length || fresh.some((i) => i.status !== 'BEKLIYOR')) {
      return json(res, 409, { error: 'Bu iade artık onay ya da ret beklemiyor. Liste yenileniyor.' });
    }
    if (recentClaimAction(db, marketplace, claimId, itemIds as string[], Date.now() - REPEAT_GUARD_MS)) {
      return json(res, 409, { error: 'Bu talep birkaç dakika önce panelden yanıtlandı; pazaryeri durumu güncelleniyor.' });
    }
    claimLocks.add(lockKey);
    const entry = {
      marketplace,
      claimId,
      itemIds: itemIds as string[],
      action,
      reasonId,
      description: description || null,
      fileNames: files.map((f) => f.name),
      actor: user.displayName,
    };
    try {
      const input = { claimId, itemIds: itemIds as string[], claimType: selected[0]!.claimType };
      if (action === 'ONAY') await adapter.approveClaim(input);
      else await adapter.rejectClaim({ ...input, reasonId: reasonId!, description, files });
    } catch (error) {
      const permanent = error instanceof PermanentError;
      const message = (error as Error).message;
      logClaimAction(db, { ...entry, at: Date.now(), result: permanent ? 'hata' : 'belirsiz', error: message });
      // Açıklama ve dosya içeriği loga yazılmaz.
      log('error', 'claim_action_failed', { marketplace, claimId, action, error: message });
      void syncer.syncClaims(adapter);
      if (!permanent) {
        return json(res, 502, {
          error: 'Pazaryerinden yanıt alınamadı. İşlem iletilmiş olabilir; tekrar göndermeden önce birkaç dakika sonra listeye bakın.',
        });
      }
      if (message.startsWith('Pazaryeri API')) {
        return json(res, 502, { error: 'Pazaryeri bu işlem için yetki vermedi. API bilgilerinin iade yetkisi olduğunu kontrol edin. İşlem yapılmadı.' });
      }
      const detail = (error as PermanentError).detail;
      return json(res, 502, {
        error: `Pazaryeri işlemi kabul etmedi; işlem yapılmadı.${detail ? ` Pazaryerinin açıklaması: ${detail.replace(/\s+/g, ' ').slice(0, 300)}` : ''}`,
      });
    } finally {
      claimLocks.delete(lockKey);
    }
    logClaimAction(db, { ...entry, at: Date.now(), result: 'ok', error: null });
    markClaimDecision(db, marketplace, itemIds as string[], action === 'ONAY' ? 'KABUL' : 'ITIRAZ');
    log('info', 'claim_action_sent', { marketplace, claimId, action, items: itemIds.length, files: files.length, userId: user.id });
    // Pazaryeri durumu birkaç saniye geç güncelleyebiliyor.
    setTimeout(() => void syncer.syncClaims(adapter), 15_000);
    return json(res, 200, { sent: true });
  };

  /** Cevap yayınlanır ve geri alınamaz; yalnızca panelde gönder onayı verilince gelir. */
  const answerRoute = async (req: IncomingMessage, res: ServerResponse, user: PanelUser): Promise<void> => {
    let body: Record<string, unknown>;
    try {
      body = (await readBody(req)) as Record<string, unknown>;
    } catch {
      return json(res, 400, { error: 'Geçersiz istek' });
    }
    const marketplace = body?.marketplace as Marketplace;
    const questionId = body?.questionId;
    const answer = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!MARKETPLACES.includes(marketplace) || typeof questionId !== 'string') {
      return json(res, 400, { error: 'Geçersiz istek' });
    }
    const adapter = adapters.find((a) => a.marketplace === marketplace);
    if (!adapter?.answerQuestion || !adapter.answerLimits || !adapter.isConfigured()) {
      return json(res, 400, { error: 'Bu mağazadan cevap gönderilemiyor.' });
    }
    const { min, max } = adapter.answerLimits;
    if (answer.length < min || answer.length > max) {
      return json(res, 400, { error: `Cevap ${min} ile ${max} karakter arasında olmalı.` });
    }
    const status = questionStatus(db, marketplace, questionId);
    if (status === null) return json(res, 404, { error: 'Soru bulunamadı.' });
    if (status !== 'BEKLIYOR') return json(res, 409, { error: 'Bu soru artık cevap beklemiyor.' });
    const lockKey = `${marketplace}|${questionId}`;
    if (answerLocks.has(lockKey)) return json(res, 409, { error: 'Bu soruya şu an başka bir cevap gönderiliyor.' });
    answerLocks.add(lockKey);

    try {
      await adapter.answerQuestion(questionId, answer);
    } catch (error) {
      answerLocks.delete(lockKey);
      // Cevap metni loga yazılmaz.
      log('error', 'answer_failed', { marketplace, questionId, userId: user.id, error: (error as Error).message });
      void syncer.syncQuestions(adapter);
      if (!(error instanceof PermanentError)) {
        return json(res, 502, {
          error: 'Pazaryerinden yanıt alınamadı. Cevap iletilmiş olabilir; tekrar göndermeden önce birkaç dakika sonra listeye bakın.',
        });
      }
      if (error.message.startsWith('Pazaryeri API')) {
        return json(res, 502, { error: 'Pazaryeri cevap yetkisini kabul etmedi. API bilgilerinin yazma izni olduğunu kontrol edin. Cevap gönderilmedi.' });
      }
      return json(res, 502, {
        error: 'Pazaryeri cevabı kabul etmedi. Soru daha önce cevaplanmış, süresi dolmuş ya da cevap kurallara uymuyor olabilir.',
      });
    }
    // Kilit, soru "cevaplandı" olarak yazıldıktan sonra bırakılır; arada ikinci istek BEKLIYOR göremez.
    markAnswered(db, marketplace, questionId, answer, Date.now());
    answerLocks.delete(lockKey);
    log('info', 'answer_sent', { marketplace, questionId, userId: user.id, user: user.displayName });
    return json(res, 200, { sent: true });
  };

  /** Giriş, ilk kurulum, çıkış ve kendi şifresini değiştirme. Oturum gerektirmeyen tek API bölümü. */
  const authRoute = async (path: string, req: IncomingMessage, res: ServerResponse, user: PanelUser | null, token: string | null): Promise<void> => {
    if (path === '/api/auth/state' && req.method === 'GET') {
      return json(res, 200, { setupRequired: userCount(db) === 0, user });
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'Yöntem desteklenmiyor' });
    if (!sameOriginJson(req, config)) return json(res, 403, { error: 'İstek reddedildi' });
    let body: unknown;
    try {
      body = await readBody(req);
    } catch {
      return json(res, 400, { error: 'Geçersiz istek' });
    }
    const startSession = (signedIn: PanelUser) => {
      deleteSession(db, token);
      res.setHeader('Set-Cookie', sessionCookie(createSession(db, signedIn.id, Date.now()), secureCookie));
      return json(res, 200, { user: signedIn });
    };
    if (path === '/api/auth/setup') {
      const result = await setupFirstAdmin(db, body, Date.now());
      if (typeof result === 'string') return json(res, 400, { error: result });
      log('info', 'user_setup', { userId: result.id });
      return startSession(result);
    }
    if (path === '/api/auth/login') {
      const result = await login(db, body, Date.now());
      if ('error' in result) {
        log('info', 'login_failed', { status: result.status });
        return json(res, result.status, { error: result.error });
      }
      log('info', 'login', { userId: result.user.id });
      return startSession(result.user);
    }
    if (path === '/api/auth/logout') {
      deleteSession(db, token);
      res.setHeader('Set-Cookie', sessionCookie(null, secureCookie));
      return json(res, 200, { ok: true });
    }
    if (path === '/api/auth/password') {
      if (!user) return json(res, 401, { error: 'Oturum açın.' });
      const problem = await changeOwnPassword(db, user, body, token);
      return problem ? json(res, 400, { error: problem }) : json(res, 200, { ok: true });
    }
    return json(res, 404, { error: 'Bulunamadı' });
  };

  return async (req: IncomingMessage, res: ServerResponse) => {
    const started = Date.now();
    const path = new URL(req.url ?? '/', 'http://panel').pathname;
    for (const [name, value] of responseHeaders) res.setHeader(name, value);
    try {
      if (!allowedHost(req, config)) {
        res.writeHead(403).end();
        return;
      }
      if (path === '/healthz') {
        db.prepare('SELECT 1').get();
        json(res, 200, { ok: true });
        return;
      }
      if (!authorized(req, config.panelPassword)) {
        res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Remaks Panel", charset="UTF-8"' });
        res.end();
        return;
      }

      const token = readCookie(req.headers.cookie, SESSION_COOKIE);
      const user = path.startsWith('/api/') ? sessionUser(db, token, Date.now()) : null;
      if (path.startsWith('/api/auth/')) return await authRoute(path, req, res, user, token);
      if (path.startsWith('/api/') && !user) return json(res, 401, { error: 'Oturum açın.' });
      // API anahtarları ve kullanıcılar yalnızca yöneticiye açık.
      if ((path.startsWith('/api/credentials') || path.startsWith('/api/users')) && !user!.isAdmin) {
        return json(res, 403, { error: 'Bu bölüm yalnızca yöneticiye açık.' });
      }
      if (path === '/api/users' && req.method === 'GET') return json(res, 200, { users: listUsers(db) });
      // Yöneticinin kapattığı sayfanın verisi adres elle yazılsa da verilmez.
      const page = pageForApi(path);
      if (page && !canSee(user!, page)) return json(res, 403, { error: 'Bu sayfa size açık değil. Gerekirse yöneticinizden isteyin.' });

      if (path === '/api/board' && req.method === 'GET') {
        const board = buildBoard(db, {
          nowMs: Date.now(),
          cutoffHour: config.cutoffHour,
          demo: config.demo,
          syncIntervalMs: config.syncIntervalMs,
          configured: Object.fromEntries(adapters.map((a) => [a.marketplace, a.isConfigured()])),
        });
        // Bağlantı durumu herkese görünür; sipariş satırları (müşteri adları) yalnızca Siparişler sayfası açık olana.
        json(res, 200, { ...board, groups: canSee(user!, 'siparisler') ? board.groups : [], syncing: syncer.isRunning() });
        return;
      }
      if (path === '/api/credentials' && req.method === 'GET') {
        json(res, 200, {
          credentials: describeCredentials(config, stored),
          demo: config.demo,
          backup: { dir: config.backupDir, lastAt: lastBackupAt(config.backupDir) },
        });
        return;
      }
      if (path === '/api/questions' && req.method === 'GET') {
        json(res, 200, {
          questions: listQuestions(db),
          sources: syncer.questionSources().map((s) => ({ ...s, testEnvironment: stored[s.marketplace]?.environment === 'test' })),
        });
        return;
      }
      if (path === '/api/reports/sku-audit' && req.method === 'GET') {
        return json(res, 200, buildSkuAudit(db, Date.now()));
      }
      if ((path === '/api/reports/sales' || path === '/api/reports/production') && req.method === 'GET') {
        const nowMs = Date.now();
        const params = new URL(req.url ?? '/', 'http://panel').searchParams;
        const reportOptions = {
          nowMs,
          configured: Object.fromEntries(adapters.map((a) => [a.marketplace, a.isConfigured()])),
          supportsHistory: Object.fromEntries(adapters.map((a) => [a.marketplace, Boolean(a.supportsHistory)])),
        };
        if (path === '/api/reports/sales') {
          const query = parseReportQuery(params, nowMs);
          if (typeof query === 'string') return json(res, 400, { error: query });
          return json(res, 200, buildSalesReport(db, query, reportOptions));
        }
        const basis = Number(params.get('basis') ?? 14);
        if (!(BASIS_DAYS as readonly number[]).includes(basis)) return json(res, 400, { error: 'Geçersiz dayanak dönemi' });
        return json(res, 200, buildProductionPlan(db, basis, reportOptions));
      }
      if (path === '/api/claims' && req.method === 'GET') {
        return json(res, 200, {
          // Onay/ret panelden yapılamıyorsa sebebi satırda gösterilir.
          claims: listClaims(db, Date.now()).map((c) => ({
            ...c,
            block: c.status === 'BEKLIYOR' ? (adapters.find((a) => a.marketplace === c.marketplace)?.claimBlock?.(c) ?? null) : null,
          })),
          sources: syncer.claimSources().map((s) => ({ ...s, testEnvironment: stored[s.marketplace]?.environment === 'test' })),
        });
        return;
      }
      if (path === '/api/claims/summary' && req.method === 'GET') {
        return json(res, 200, claimSummary(db, Date.now()));
      }
      if (path === '/api/claims/reasons' && req.method === 'GET') {
        const marketplace = new URL(req.url ?? '/', 'http://panel').searchParams.get('marketplace') as Marketplace;
        const adapter = adapters.find((a) => a.marketplace === marketplace);
        if (!adapter?.claimReasons) return json(res, 404, { error: 'Bu mağazanın ret sebepleri yok' });
        try {
          return json(res, 200, { reasons: await adapter.claimReasons() });
        } catch (error) {
          log('error', 'claim_reasons_failed', { marketplace, error: (error as Error).message });
          return json(res, 502, { error: 'Ret sebepleri pazaryerinden alınamadı.' });
        }
      }
      if (path === '/api/questions/summary' && req.method === 'GET') {
        json(res, 200, questionSummary(db, Date.now()));
        return;
      }
      if (path === '/api/cargo/options' && req.method === 'GET') {
        return await cargoOptionsRoute(req, res);
      }
      if (path === '/api/split/log' && req.method === 'GET') {
        return json(res, 200, { log: splitLog(db, Date.now()) });
      }
      if (path === '/api/cargo/changes' && req.method === 'GET') {
        const nowMs = Date.now();
        return json(res, 200, { changes: recentCargoChanges(db, nowMs), log: cargoLog(db, nowMs) });
      }
      if (path === '/api/labels/history' && req.method === 'GET') {
        const nowMs = Date.now();
        return json(res, 200, { fetches: recentLabelFetches(db, nowMs), pickings: recentPickings(db, nowMs) });
      }
      if (path === '/api/sent' && req.method === 'GET') {
        return json(res, 200, listSent(db, parseSentQuery(new URL(req.url ?? '/', 'http://panel').searchParams), Date.now()));
      }
      if (path === '/api/names' && req.method === 'GET') {
        return json(res, 200, { names: listNames(db), missing: missingCodes(db, Date.now()) });
      }
      if (path === '/api/templates' && req.method === 'GET') {
        json(res, 200, { templates: listTemplates(db) });
        return;
      }
      if (path.startsWith('/api/')) {
        if (req.method !== 'POST') return json(res, 405, { error: 'Yöntem desteklenmiyor' });
        if (!sameOriginJson(req, config)) return json(res, 403, { error: 'İstek reddedildi' });

        if (path === '/api/credentials' || path === '/api/credentials/test' || path === '/api/credentials/clear') {
          return await credentialsRoute(path, req, res);
        }

        if (path === '/api/questions/answer') return await answerRoute(req, res, user!);
        if (path === '/api/claims/approve') return await claimActionRoute('ONAY', req, res, user!);
        if (path === '/api/claims/reject') return await claimActionRoute('RET', req, res, user!);
        if (path === '/api/cargo/change') return await cargoRoute(req, res, user!);
        if (path === '/api/split/package') return await splitRoute(req, res, user!);
        if (path === '/api/labels/fetch') return await labelRoute(req, res, user!);
        if (path === '/api/labels/picking') return await pickingRoute(req, res, user!);

        if (path === '/api/users' || path === '/api/users/update' || path === '/api/users/delete') {
          let body: unknown;
          try {
            body = await readBody(req);
          } catch {
            return json(res, 400, { error: 'Geçersiz istek' });
          }
          const result =
            path === '/api/users'
              ? await createUser(db, body, Date.now())
              : path === '/api/users/update'
                ? await updateUser(db, body, user!.id)
                : deleteUser(db, body, user!.id);
          if (typeof result === 'string') return json(res, 400, { error: result });
          log('info', 'user_changed', { by: user!.id, action: path.split('/').pop() });
          return json(res, 200, { users: listUsers(db) });
        }

        if (path === '/api/templates' || path === '/api/templates/delete' || path === '/api/templates/order' || path === '/api/templates/use') {
          let body: unknown;
          try {
            body = await readBody(req);
          } catch {
            return json(res, 400, { error: 'Geçersiz istek' });
          }
          const problem =
            path === '/api/templates'
              ? addTemplate(db, body, Date.now())
              : path === '/api/templates/order'
                ? reorderTemplates(db, body)
                : path === '/api/templates/use'
                  ? countTemplateUse(db, body)
                  : deleteTemplate(db, body);
          // Sıralama reddedilirse (liste bu arada değişmiş) ekran güncel listeyi de alır.
          if (problem && path === '/api/templates/order') return json(res, 409, { error: problem, templates: listTemplates(db) });
          return problem ? json(res, 400, { error: problem }) : json(res, 200, { templates: listTemplates(db) });
        }

        if (path === '/api/names' || path === '/api/names/delete' || path === '/api/names/import') {
          let body: unknown;
          try {
            // Şablon 2.500 kadar satır; içe aktarma için daha büyük gövde kabul edilir.
            body = await readBody(req, path === '/api/names/import' ? 3_000_000 : MAX_BODY_BYTES);
          } catch {
            return json(res, 400, { error: 'Dosya çok büyük ya da okunamadı' });
          }
          const nowMs = Date.now();
          const outcome =
            path === '/api/names/import'
              ? importNames(db, body, nowMs, user!.displayName)
              : path === '/api/names'
                ? saveName(db, body, nowMs, user!.displayName)
                : deleteName(db, body);
          if (typeof outcome === 'string') return json(res, 400, { error: outcome });
          log('info', 'names_changed', { by: user!.id, action: path.split('/').pop() });
          return json(res, 200, { names: listNames(db), missing: missingCodes(db, nowMs), ...(outcome ? { result: outcome } : {}) });
        }
        if (path === '/api/sync') {
          void syncer.syncAll({ full: true });
          return json(res, 202, { started: true });
        }
        if (path === '/api/sku-map') {
          let body: unknown;
          try {
            body = await readBody(req);
          } catch {
            return json(res, 400, { error: 'Geçersiz istek' });
          }
          const problem = saveSkuMap(db, body, Date.now());
          return problem ? json(res, 400, { error: problem }) : json(res, 200, { saved: true });
        }
        if (path === '/api/stock/bulk') {
          let body: unknown;
          try {
            // 5000 satırlık stok dosyası için daha büyük gövde kabul edilir.
            body = await readBody(req, 1_000_000);
          } catch {
            return json(res, 400, { error: 'Dosya çok büyük ya da okunamadı' });
          }
          const result = saveStockBulk(db, body, Date.now());
          if (typeof result === 'string') return json(res, 400, { error: result });
          return json(res, result.errors.length ? 400 : 200, result);
        }
        if (path === '/api/stock') {
          let body: unknown;
          try {
            body = await readBody(req);
          } catch {
            return json(res, 400, { error: 'Geçersiz istek' });
          }
          const problem = saveStock(db, body, Date.now());
          return problem ? json(res, 400, { error: problem }) : json(res, 200, { saved: true });
        }
        return json(res, 404, { error: 'Bulunamadı' });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405).end();
        return;
      }
      serveStatic(req, res);
    } catch (error) {
      log('error', 'request_failed', { path, method: req.method, error: (error as Error).message });
      if (!res.headersSent) json(res, 500, { error: 'Sunucu hatası' });
      else res.end();
    } finally {
      if (path.startsWith('/api/')) {
        log('info', 'request', { path, method: req.method, status: res.statusCode, durationMs: Date.now() - started });
      }
    }
  };
}

function main(): void {
  const config = loadConfig();
  const tls = Boolean(config.tlsCertFile || config.tlsKeyFile);
  if (tls && !(config.tlsCertFile && config.tlsKeyFile)) throw new Error('HTTPS için TLS_CERT ve TLS_KEY birlikte verilmeli.');
  const exposed = !isLoopback(config.host) || Boolean(config.publicOrigin);
  if (exposed && !config.panelPassword) {
    throw new Error('Panel ağa ya da internete açıkken PANEL_PASSWORD zorunludur. Parola belirleyin ya da HOST=127.0.0.1 kullanın.');
  }
  // Şifresiz HTTP'de API anahtarları, panel parolası ve oturum çerezi ağdan düz metin geçer.
  if (!isLoopback(config.host) && !tls && !config.publicOrigin) {
    throw new Error(
      'Panel ağa açılırken bağlantı şifreli (HTTPS) olmalı. Ya TLS_CERT ve TLS_KEY ile sertifika verin, ' +
        'ya da paneli HOST=127.0.0.1 ile çalıştırıp önüne HTTPS ara sunucusu (Caddy, nginx, Cloudflare Tunnel) koyun ve PANEL_ADRESI=https://... yazın.',
    );
  }
  // Arka plandaki bir pazaryeri çekiminde yakalanmamış hata paneli kapatmaz; kayda yazılır.
  process.on('unhandledRejection', (reason) => {
    log('error', 'unhandled_rejection', { error: reason instanceof Error ? reason.message : String(reason) });
  });

  const db = openDb(config.dbPath);
  const reclassified = reclassifyUnknown(db);
  if (reclassified > 0) log('info', 'reclassified_unknown', { lines: reclassified });
  const stored = loadCredentials(config.credentialsPath);
  applyStored(config, stored);
  const adapters = buildAdapters(config);
  const syncer = createSyncer(db, adapters);

  const handle = handler(config, db, adapters, syncer, stored);
  const server = tls
    ? createHttpsServer({ cert: readFileSync(config.tlsCertFile), key: readFileSync(config.tlsKeyFile) }, handle)
    : createServer(handle);
  // Yavaş ya da yarıda kalan istekler bağlantıyı uzun süre tutamaz.
  server.headersTimeout = 30_000;
  server.requestTimeout = 120_000;
  server.maxHeadersCount = 100;
  server.listen(config.port, config.host, () => {
    log('info', 'started', {
      url: `${tls ? 'https' : 'http'}://${config.host}:${config.port}`,
      publicOrigin: config.publicOrigin || undefined,
      demo: config.demo,
      configured: adapters.filter((a) => a.isConfigured()).map((a) => a.marketplace),
    });
  });

  // setInterval yerine: önceki çekim bitmeden yenisi başlamaz.
  const loop = async () => {
    await syncer.syncAll();
    // Rapor için eski siparişler arka planda bir kez çekilir; olağan çekimi bekletmez.
    void syncer.syncHistoryPending();
    setTimeout(loop, config.syncIntervalMs);
  };
  void loop();

  // Günlük yedek: açılıştan bir dakika sonra, sonra saatte bir "bugünün yedeği alındı mı" diye bakılır.
  const backup = () => {
    if (!config.backupDir) return;
    try {
      const result = backupIfDue(db, { dir: config.backupDir, keep: config.backupKeep, credentialsPath: config.credentialsPath, nowMs: Date.now() });
      if (result.created) log('info', 'backup_ok', { file: result.dbFile, removed: result.removed.length });
    } catch (error) {
      log('error', 'backup_failed', { error: (error as Error).message });
    }
  };
  setTimeout(backup, 60_000);
  setInterval(backup, 60 * 60_000);

  const shutdown = () => {
    server.close();
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
