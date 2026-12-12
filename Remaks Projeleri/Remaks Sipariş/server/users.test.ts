import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from './db.ts';
import {
  canSee,
  changeOwnPassword,
  createSession,
  createUser,
  deleteSession,
  deleteUser,
  login,
  pageForApi,
  readCookie,
  resetLoginLocks,
  resetPassword,
  sessionUser,
  setupFirstAdmin,
  updateUser,
  type PanelUser,
} from './users.ts';

const NOW = Date.parse('2026-11-11T09:00:00+03:00');

async function withAdmin() {
  const db = openDb(':memory:');
  const admin = (await setupFirstAdmin(db, { username: 'emin', displayName: 'Emin', password: 'gizli123' }, NOW)) as PanelUser;
  return { db, admin };
}

test('ilk kurulum yalnız bir kez: ilk hesap yönetici olur, ikinci kurulum reddedilir', async () => {
  const { db, admin } = await withAdmin();
  assert.equal(admin.isAdmin, true);
  assert.equal(await setupFirstAdmin(db, { username: 'baska', displayName: 'Başka', password: 'gizli123' }, NOW), 'Kurulum zaten yapılmış. Giriş yapın.');
  const row = db.prepare('SELECT password_hash FROM users').get() as { password_hash: string };
  assert.ok(row.password_hash.startsWith('scrypt$') && !row.password_hash.includes('gizli123'));
});

test('giriş: büyük-küçük harf duyarsız kullanıcı adı, yanlış şifrede genel mesaj, 5 yanlışta kilit', async () => {
  resetLoginLocks();
  const { db } = await withAdmin();
  const ok = await login(db, { username: 'EMIN', password: 'gizli123' }, NOW);
  assert.ok('user' in ok && ok.user.username === 'emin');
  const wrong = await login(db, { username: 'emin', password: 'yanlis' }, NOW);
  assert.deepEqual(wrong, { error: 'Kullanıcı adı ya da şifre yanlış.', status: 401 });
  const missing = await login(db, { username: 'yok', password: 'gizli123' }, NOW);
  assert.deepEqual(missing, { error: 'Kullanıcı adı ya da şifre yanlış.', status: 401 });
  for (let i = 0; i < 4; i++) await login(db, { username: 'emin', password: 'yanlis' }, NOW);
  const locked = await login(db, { username: 'emin', password: 'gizli123' }, NOW);
  assert.ok('error' in locked && locked.status === 429);
  assert.ok('user' in (await login(db, { username: 'emin', password: 'gizli123' }, NOW + 61_000)));
});

test('oturum: belirteç özetle saklanır, süresi dolunca ve kullanıcı kapatılınca geçersiz olur', async () => {
  const { db, admin } = await withAdmin();
  const token = createSession(db, admin.id, NOW);
  assert.equal(sessionUser(db, token, NOW + 1000)?.id, admin.id);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE token_hash = ?').get(token) as { n: number }).n, 0);
  assert.equal(sessionUser(db, token, NOW + 31 * 24 * 3_600_000), null);
  assert.equal(sessionUser(db, 'uydurma', NOW), null);
  deleteSession(db, token);
  assert.equal(sessionUser(db, token, NOW + 1000), null);
  assert.equal(readCookie('a=1; remaks_oturum=abc%3D; b=2', 'remaks_oturum'), 'abc=');
});

test('kullanıcı yönetimi: aynı ad reddedilir, son yönetici korunur, şifre değişince oturumlar kapanır', async () => {
  const { db, admin } = await withAdmin();
  const ayse = (await createUser(db, { username: 'ayse', displayName: 'Ayşe', password: 'ayse123', isBoss: true, birthday: '03-15' }, NOW)) as PanelUser;
  assert.equal(ayse.isBoss, true);
  assert.equal(ayse.isAdmin, false);
  assert.equal(ayse.birthday, '03-15');
  assert.equal(await createUser(db, { username: 'AYSE', displayName: 'Ayşe 2', password: 'ayse123' }, NOW), 'Bu kullanıcı adı kullanılıyor.');
  assert.match(String(await createUser(db, { username: 'x', displayName: 'X', password: 'ayse123' }, NOW)), /Kullanıcı adı/);
  assert.match(String(await createUser(db, { username: 'mehmet', displayName: 'Mehmet', password: '123' }, NOW)), /Şifre/);
  assert.match(String(await createUser(db, { username: 'mehmet', displayName: 'Mehmet', password: '123456', birthday: '13-40' }, NOW)), /Doğum/);

  assert.equal(await updateUser(db, { ...admin, isAdmin: false }, admin.id), 'Kendi yöneticiliğinizi kaldıramaz ya da kendinizi kapatamazsınız.');
  assert.equal(deleteUser(db, { id: admin.id }, admin.id), 'Kendinizi silemezsiniz.');
  assert.equal(deleteUser(db, { id: admin.id }, ayse.id), 'En az bir etkin yönetici kalmalı.');

  const token = createSession(db, ayse.id, NOW);
  const updated = (await updateUser(db, { ...ayse, displayName: 'Ayşe Hanım', password: 'yeni1234' }, admin.id)) as PanelUser;
  assert.equal(updated.displayName, 'Ayşe Hanım');
  assert.equal(sessionUser(db, token, NOW), null);
  assert.ok('user' in (await login(db, { username: 'ayse', password: 'yeni1234' }, NOW)));

  const kept = createSession(db, ayse.id, NOW);
  await updateUser(db, { ...updated, active: false }, admin.id);
  assert.equal(sessionUser(db, kept, NOW), null);
  assert.equal(deleteUser(db, { id: ayse.id }, admin.id), null);
});

test('kendi şifresini değiştirme mevcut şifreyi ister; komut satırı sıfırlaması kullanıcıyı açar', async () => {
  const { db, admin } = await withAdmin();
  const current = createSession(db, admin.id, NOW);
  const other = createSession(db, admin.id, NOW);
  assert.equal(await changeOwnPassword(db, admin, { current: 'yanlis', next: 'yeni1234' }, current), 'Mevcut şifre yanlış.');
  assert.equal(await changeOwnPassword(db, admin, { current: 'gizli123', next: 'yeni1234' }, current), null);
  assert.equal(sessionUser(db, current, NOW)?.id, admin.id);
  assert.equal(sessionUser(db, other, NOW), null);
  assert.equal(await resetPassword(db, 'EMIN', 'kurtar99'), null);
  resetLoginLocks();
  assert.ok('user' in (await login(db, { username: 'emin', password: 'kurtar99' }, NOW)));
});

test('sayfa yetkisi: yönetici her sayfayı görür; kullanıcı yalnız seçilenleri, en az bir sayfa şart', async () => {
  const { db, admin } = await withAdmin();
  assert.deepEqual(admin.pages, ['siparisler', 'iadeler', 'sorular', 'raporlar', 'uretim']);
  const usta = (await createUser(db, { username: 'usta', displayName: 'Usta', password: 'usta123', pages: ['uretim', 'bilinmeyen'] }, NOW)) as PanelUser;
  assert.deepEqual(usta.pages, ['uretim']);
  assert.equal(canSee(usta, 'siparisler'), false);
  assert.equal(canSee(usta, 'uretim'), true);
  assert.equal(await createUser(db, { username: 'bos', displayName: 'Boş', password: 'bos1234', pages: [] }, NOW), 'Kullanıcının görebileceği en az bir sayfa seçin.');
  // Sayfa listesi gönderilmezse hepsi açılır; yönetici yapılınca listeden bağımsız hepsini görür.
  assert.equal(((await createUser(db, { username: 'eski', displayName: 'Eski', password: 'eski123' }, NOW)) as PanelUser).pages.length, 5);
  const promoted = (await updateUser(db, { ...usta, isAdmin: true, pages: [] }, admin.id)) as PanelUser;
  assert.equal(promoted.pages.length, 5);
  // Değişiklik açık oturuma hemen yansır.
  const token = createSession(db, usta.id, NOW);
  await updateUser(db, { ...usta, isAdmin: false, pages: ['sorular', 'siparisler'] }, admin.id);
  assert.deepEqual(sessionUser(db, token, NOW)?.pages, ['siparisler', 'sorular']);
});

test('API yolları sayfalarına eşlenir', () => {
  assert.equal(pageForApi('/api/sku-map'), 'siparisler');
  assert.equal(pageForApi('/api/cargo/change'), 'siparisler');
  assert.equal(pageForApi('/api/sent'), 'siparisler');
  assert.equal(pageForApi('/api/cargo/changes'), 'siparisler');
  assert.equal(pageForApi('/api/labels/fetch'), 'siparisler');
  assert.equal(pageForApi('/api/labels/history'), 'siparisler');
  assert.equal(pageForApi('/api/claims/approve'), 'iadeler');
  assert.equal(pageForApi('/api/claims/summary'), 'iadeler');
  assert.equal(pageForApi('/api/questions/answer'), 'sorular');
  assert.equal(pageForApi('/api/templates/delete'), 'sorular');
  assert.equal(pageForApi('/api/reports/sales'), 'raporlar');
  assert.equal(pageForApi('/api/reports/sku-audit'), 'raporlar');
  assert.equal(pageForApi('/api/reports/production'), 'uretim');
  assert.equal(pageForApi('/api/stock/bulk'), 'uretim');
  assert.equal(pageForApi('/api/board'), null);
  assert.equal(pageForApi('/api/sync'), null);
});
