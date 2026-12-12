import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { inTransaction } from './db.ts';
import { PANEL_PAGES, type PanelPage } from './domain.ts';
import { createGate } from './security.ts';

const scrypt = promisify(scryptCallback) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export const SESSION_COOKIE = 'remaks_oturum';
export const SESSION_MS = 30 * 24 * 3_600_000;
export const PASSWORD_MIN = 6;
const PASSWORD_MAX = 200;
const KEY_LENGTH = 64;
/** Art arda bu kadar yanlış şifreden sonra kullanıcı adı kısa süre kilitlenir. */
const MAX_FAILS = 5;
const LOCK_MS = 60_000;

export interface PanelUser {
  id: number;
  username: string;
  displayName: string;
  isAdmin: boolean;
  isBoss: boolean;
  /** "AA-GG"; doğum günü mesajı için, isteğe bağlı. */
  birthday: string | null;
  active: boolean;
  /** Görebileceği sayfalar, menü sırasıyla. Yöneticide her zaman hepsi. */
  pages: PanelPage[];
  createdAt: number;
  lastLoginAt: number | null;
}

interface UserRow {
  id: number;
  username: string;
  display_name: string;
  password_hash: string;
  is_admin: number;
  is_boss: number;
  birthday: string | null;
  active: number;
  pages: string;
  created_at: number;
  last_login_at: number | null;
}

export const canSee = (user: PanelUser, page: PanelPage) => user.isAdmin || user.pages.includes(page);

/** API yolunun ait olduğu sayfa; o sayfa kapalı kullanıcı isteği yapamaz. Listede olmayan yollar herkese açıktır. */
export function pageForApi(path: string): PanelPage | null {
  if (path === '/api/sku-map' || path.startsWith('/api/names') || path.startsWith('/api/cargo/') || path.startsWith('/api/split/') || path.startsWith('/api/labels/') || path === '/api/sent') {
    return 'siparisler';
  }
  if (path.startsWith('/api/claims')) return 'iadeler';
  if (path.startsWith('/api/questions') || path.startsWith('/api/templates')) return 'sorular';
  if (path === '/api/reports/production' || path.startsWith('/api/stock')) return 'uretim';
  if (path.startsWith('/api/reports/')) return 'raporlar';
  return null;
}

const toUser = (r: UserRow): PanelUser => ({
  id: r.id,
  username: r.username,
  displayName: r.display_name,
  isAdmin: r.is_admin === 1,
  isBoss: r.is_boss === 1,
  birthday: r.birthday,
  active: r.active === 1,
  pages: r.is_admin === 1 ? [...PANEL_PAGES] : PANEL_PAGES.filter((p) => r.pages.split(',').includes(p)),
  createdAt: r.created_at,
  lastLoginAt: r.last_login_at,
});

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, saltText, keyText] = stored.split('$');
  if (kind !== 'scrypt' || !saltText || !keyText) return false;
  const expected = Buffer.from(keyText, 'base64');
  const actual = await scrypt(password, Buffer.from(saltText, 'base64'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Çerezdeki belirteç veritabanında yalnızca özet olarak durur; veritabanı kopyası oturum açtırmaz. */
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export const userCount = (db: DatabaseSync) => (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;

export function listUsers(db: DatabaseSync): PanelUser[] {
  return (db.prepare('SELECT * FROM users ORDER BY active DESC, is_admin DESC, display_name COLLATE NOCASE').all() as unknown as UserRow[]).map(toUser);
}

function userRow(db: DatabaseSync, id: number): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow | undefined;
}

export function sessionUser(db: DatabaseSync, token: string | null, nowMs: number): PanelUser | null {
  if (!token || token.length > 200) return null;
  const row = db
    .prepare(`
      SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1
    `)
    .get(tokenHash(token), nowMs) as unknown as UserRow | undefined;
  return row ? toUser(row) : null;
}

export function createSession(db: DatabaseSync, userId: number, nowMs: number): string {
  const token = randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowMs);
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(tokenHash(token), userId, nowMs, nowMs + SESSION_MS);
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowMs, userId);
  return token;
}

export function deleteSession(db: DatabaseSync, token: string | null): void {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
}

export function readCookie(header: string | undefined, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key !== name) continue;
    // Bozuk "%" içeren bir çerez (başka bir yerel uygulama bırakmış olabilir) paneli kilitlememeli.
    try {
      return decodeURIComponent(rest.join('='));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Yanlış şifre sayacı. Kayıtlı hesapta hesap numarasına, olmayan adda adın kendisine bağlanır;
 * böylece "admin" ile "ADMİN" aynı hesabın kilidini paylaşır. Kayıtlar süresi dolunca silinir,
 * toplam sayı da sınırlıdır: farklı adlarla sürekli deneme belleği doldurmaz.
 */
const fails = new Map<string, { count: number; until: number; at: number }>();
const FAIL_WINDOW_MS = 15 * 60_000;
const MAX_FAIL_KEYS = 2_000;
/** Kayıtlı kullanıcı adları en fazla 32 karakter; daha uzunu hiç işlenmez. */
const USERNAME_MAX = 64;
/** Aynı anda en fazla bu kadar şifre özeti hesaplanır; fazlası "meşgul" yanıtı alır. */
const passwordGate = createGate(8);

function lockedUntil(key: string, nowMs: number): number {
  const state = fails.get(key);
  return state && state.until > nowMs ? state.until : 0;
}

function recordFail(key: string, nowMs: number): void {
  // Kayıtlar son güncellenme sırasıyla durur (güncellenen silinip yeniden eklenir); en eski baştadır.
  for (const [k, s] of fails) {
    if (s.at >= nowMs - FAIL_WINDOW_MS || s.until > nowMs) break;
    fails.delete(k);
  }
  if (fails.size >= MAX_FAIL_KEYS && !fails.has(key)) fails.delete(fails.keys().next().value!);
  const previous = fails.get(key);
  const count = (previous && previous.at >= nowMs - FAIL_WINDOW_MS ? previous.count : 0) + 1;
  fails.delete(key);
  fails.set(key, { count: count >= MAX_FAILS ? 0 : count, until: count >= MAX_FAILS ? nowMs + LOCK_MS : 0, at: nowMs });
}

const TOO_MANY = 'Çok fazla yanlış deneme. Bir dakika sonra tekrar deneyin.';
const BUSY = { error: 'Sunucu şu an çok sayıda giriş denemesi işliyor. Birkaç saniye sonra tekrar deneyin.', status: 429 } as const;

export type LoginResult = { user: PanelUser } | { error: string; status: number };

export async function login(db: DatabaseSync, body: unknown, nowMs: number): Promise<LoginResult> {
  const { username, password } = (body ?? {}) as Record<string, unknown>;
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    return { error: 'Kullanıcı adı ve şifre girin.', status: 400 };
  }
  const name = username.trim();
  if (name.length > USERNAME_MAX) return { error: 'Kullanıcı adı ya da şifre yanlış.', status: 401 };
  const row = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(name) as unknown as UserRow | undefined;
  const key = row ? `id:${row.id}` : `ad:${name.toLowerCase()}`;
  if (lockedUntil(key, nowMs)) return { error: TOO_MANY, status: 429 };
  return passwordGate.run<LoginResult>(async () => {
    // Kullanıcı yoksa da şifre özeti hesaplanır; yanıt süresi kullanıcı adının var olup olmadığını ele vermez.
    const ok = await verifyPassword(password.slice(0, PASSWORD_MAX), row?.password_hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + 'A'.repeat(86) + '==');
    if (!row || !ok || row.active !== 1) {
      recordFail(key, nowMs);
      return { error: row && ok ? 'Bu kullanıcı kapatılmış. Yöneticinize başvurun.' : 'Kullanıcı adı ya da şifre yanlış.', status: 401 };
    }
    fails.delete(key);
    return { user: toUser(row) };
  }, () => BUSY);
}

/** Testlerde kilit durumunu sıfırlar. */
export const resetLoginLocks = () => fails.clear();
/** Testler için: tutulan yanlış deneme kaydı sayısı. */
export const loginFailKeys = () => fails.size;

interface UserInput {
  username: string;
  displayName: string;
  password: string | null;
  isAdmin: boolean;
  isBoss: boolean;
  birthday: string | null;
  active: boolean;
  pages: PanelPage[];
}

function parseUserInput(body: unknown, requirePassword: boolean): UserInput | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const username = typeof b.username === 'string' ? b.username.trim() : '';
  const displayName = typeof b.displayName === 'string' ? b.displayName.trim().replace(/\s+/g, ' ') : '';
  const password = typeof b.password === 'string' && b.password !== '' ? b.password : null;
  const birthday = typeof b.birthday === 'string' && b.birthday.trim() ? b.birthday.trim() : null;
  if (!/^[\p{L}\p{N}._-]{3,32}$/u.test(username)) return 'Kullanıcı adı 3-32 karakter olmalı; harf, rakam, nokta, tire ya da alt çizgi kullanın.';
  if (displayName.length < 2 || displayName.length > 40) return 'Ad 2-40 karakter olmalı.';
  if (requirePassword && !password) return `Şifre en az ${PASSWORD_MIN} karakter olmalı.`;
  if (password !== null && (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX)) return `Şifre en az ${PASSWORD_MIN} karakter olmalı.`;
  if (birthday !== null) {
    const match = /^(\d{2})-(\d{2})$/.exec(birthday);
    const month = Number(match?.[1]);
    const day = Number(match?.[2]);
    if (!match || month < 1 || month > 12 || day < 1 || day > 31) return 'Doğum günü geçersiz.';
  }
  const isAdmin = b.isAdmin === true;
  // Sayfa listesi gönderilmezse (ilk kurulum, eski istemci) bütün sayfalar açılır.
  const pages = Array.isArray(b.pages) ? PANEL_PAGES.filter((p) => (b.pages as unknown[]).includes(p)) : [...PANEL_PAGES];
  if (!isAdmin && pages.length === 0) return 'Kullanıcının görebileceği en az bir sayfa seçin.';
  return {
    username,
    displayName,
    password,
    pages: isAdmin ? [...PANEL_PAGES] : pages,
    isAdmin,
    isBoss: b.isBoss === true,
    birthday,
    active: b.active !== false,
  };
}

const usernameTaken = (db: DatabaseSync, username: string, exceptId: number | null) =>
  db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE AND id IS NOT ?').get(username, exceptId) !== undefined;

const activeAdminCount = (db: DatabaseSync) =>
  (db.prepare('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND active = 1').get() as { n: number }).n;

/** İlk açılış: henüz kullanıcı yoksa ilk hesap yönetici olur. Kullanıcı varsa reddedilir. */
export async function setupFirstAdmin(db: DatabaseSync, body: unknown, nowMs: number): Promise<PanelUser | string> {
  // Kurulum yapıldıysa şifre özeti hesaplamadan hemen reddedilir.
  if (userCount(db) > 0) return 'Kurulum zaten yapılmış. Giriş yapın.';
  const input = parseUserInput({ ...(body as object), isAdmin: true, active: true }, true);
  if (typeof input === 'string') return input;
  const hash = await hashPassword(input.password!);
  return inTransaction(db, () => {
    if (userCount(db) > 0) return 'Kurulum zaten yapılmış. Giriş yapın.';
    const id = insertUser(db, input, hash, nowMs);
    return toUser(userRow(db, id)!);
  });
}

function insertUser(db: DatabaseSync, input: UserInput, hash: string, nowMs: number): number {
  const result = db
    .prepare(`
      INSERT INTO users (username, display_name, password_hash, is_admin, is_boss, birthday, active, pages, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(input.username, input.displayName, hash, input.isAdmin ? 1 : 0, input.isBoss ? 1 : 0, input.birthday, input.active ? 1 : 0, input.pages.join(','), nowMs);
  return Number(result.lastInsertRowid);
}

export async function createUser(db: DatabaseSync, body: unknown, nowMs: number): Promise<PanelUser | string> {
  const input = parseUserInput(body, true);
  if (typeof input === 'string') return input;
  const hash = await hashPassword(input.password!);
  return inTransaction(db, () => {
    if (usernameTaken(db, input.username, null)) return 'Bu kullanıcı adı kullanılıyor.';
    return toUser(userRow(db, insertUser(db, input, hash, nowMs))!);
  });
}

/** Şifre boş bırakılırsa değişmez. Son etkin yönetici yöneticilikten çıkarılamaz ya da kapatılamaz. */
export async function updateUser(db: DatabaseSync, body: unknown, actorId: number): Promise<PanelUser | string> {
  const id = Number((body as Record<string, unknown>)?.id);
  if (!Number.isInteger(id)) return 'Geçersiz kullanıcı';
  const input = parseUserInput(body, false);
  if (typeof input === 'string') return input;
  const hash = input.password ? await hashPassword(input.password) : null;
  return inTransaction(db, () => {
    const current = userRow(db, id);
    if (!current) return 'Kullanıcı bulunamadı.';
    if (usernameTaken(db, input.username, id)) return 'Bu kullanıcı adı kullanılıyor.';
    if (id === actorId && (!input.isAdmin || !input.active)) return 'Kendi yöneticiliğinizi kaldıramaz ya da kendinizi kapatamazsınız.';
    if (current.is_admin === 1 && current.active === 1 && (!input.isAdmin || !input.active) && activeAdminCount(db) <= 1) {
      return 'En az bir etkin yönetici kalmalı.';
    }
    db.prepare(`
      UPDATE users SET username = ?, display_name = ?, is_admin = ?, is_boss = ?, birthday = ?, active = ?, pages = ?,
        password_hash = COALESCE(?, password_hash)
      WHERE id = ?
    `).run(input.username, input.displayName, input.isAdmin ? 1 : 0, input.isBoss ? 1 : 0, input.birthday, input.active ? 1 : 0, input.pages.join(','), hash, id);
    // Şifresi değişen ya da kapatılan kullanıcının açık oturumları kapanır.
    if (hash || !input.active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    return toUser(userRow(db, id)!);
  });
}

export function deleteUser(db: DatabaseSync, body: unknown, actorId: number): string | null {
  const id = Number((body as Record<string, unknown>)?.id);
  if (!Number.isInteger(id)) return 'Geçersiz kullanıcı';
  if (id === actorId) return 'Kendinizi silemezsiniz.';
  return inTransaction(db, () => {
    const current = userRow(db, id);
    if (!current) return 'Kullanıcı bulunamadı.';
    if (current.is_admin === 1 && current.active === 1 && activeAdminCount(db) <= 1) return 'En az bir etkin yönetici kalmalı.';
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return null;
  });
}

/** Kullanıcının kendi şifresini değiştirmesi; mevcut şifre doğrulanır, diğer oturumları kapanır. */
export async function changeOwnPassword(db: DatabaseSync, user: PanelUser, body: unknown, keepToken: string | null): Promise<string | null> {
  const { current, next } = (body ?? {}) as Record<string, unknown>;
  if (typeof current !== 'string' || typeof next !== 'string') return 'Geçersiz istek';
  if (next.length < PASSWORD_MIN || next.length > PASSWORD_MAX) return `Yeni şifre en az ${PASSWORD_MIN} karakter olmalı.`;
  // Açık kalmış bir oturumdan şifre tahmini girişteki kilide takılır (aynı sayaç).
  const key = `id:${user.id}`;
  const nowMs = Date.now();
  if (lockedUntil(key, nowMs)) return TOO_MANY;
  const row = userRow(db, user.id);
  if (!row || !(await verifyPassword(current.slice(0, PASSWORD_MAX), row.password_hash))) {
    recordFail(key, nowMs);
    return 'Mevcut şifre yanlış.';
  }
  fails.delete(key);
  const hash = await hashPassword(next);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash IS NOT ?').run(user.id, keepToken ? tokenHash(keepToken) : null);
  return null;
}

/** Komut satırından şifre sıfırlama (yönetici şifresi unutulursa); kullanıcıyı etkinleştirir, oturumlarını kapatır. */
export async function resetPassword(db: DatabaseSync, username: string, password: string): Promise<string | null> {
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) return `Şifre ${PASSWORD_MIN}-${PASSWORD_MAX} karakter olmalı.`;
  const row = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username) as { id: number } | undefined;
  if (!row) return 'Kullanıcı bulunamadı.';
  const hash = await hashPassword(password);
  db.prepare('UPDATE users SET password_hash = ?, active = 1 WHERE id = ?').run(hash, row.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id);
  return null;
}
