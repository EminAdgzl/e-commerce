import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from './db.ts';
import { listQuestions, markAnswered, upsertQuestions, type Question } from './questions.ts';
import { createByteBudget, createGate, sameSecret, securityHeaders, unsafeStaticPath } from './security.ts';
import { changeOwnPassword, login, loginFailKeys, readCookie, resetLoginLocks, setupFirstAdmin, type PanelUser } from './users.ts';

const NOW = Date.parse('2026-11-17T09:00:00+03:00');

test('güvenlik başlıkları: çerçeveye gömülme kapalı; HSTS yalnızca HTTPS ile', () => {
  const http = securityHeaders(false);
  assert.equal(http['X-Frame-Options'], 'DENY');
  assert.match(http['Content-Security-Policy']!, /frame-ancestors 'none'/);
  assert.equal(http['X-Content-Type-Options'], 'nosniff');
  assert.equal(http['Strict-Transport-Security'], undefined);
  assert.match(securityHeaders(true)['Strict-Transport-Security']!, /max-age=/);
});

test('statik dosya: Windows aygıt adları, NUL ve ":" içeren yollar açılmaz', () => {
  for (const bad of ['/CON', '/con.js', '/assets/NUL', '/aux.txt', '/COM1', '/lpt9.png', '/CON.', '/conin$', '/a\0b', '/index.html::$DATA']) {
    assert.equal(unsafeStaticPath(bad), true, bad);
  }
  for (const ok of ['/', '/index.html', '/assets/index-2s7L6_3q.js', '/cargo/ARASMP.svg', '/console.png', '/icons/com.png']) {
    assert.equal(unsafeStaticPath(ok), false, ok);
  }
});

test('panel parolası karşılaştırması uzunluktan bağımsız doğru sonuç verir', () => {
  assert.equal(sameSecret('gizli-parola', 'gizli-parola'), true);
  assert.equal(sameSecret('gizli', 'gizli-parola'), false);
  assert.equal(sameSecret('', 'x'), false);
});

test('büyük gövde payı: toplam sınır aşılınca reddeder, geri verilince yer açılır', () => {
  const budget = createByteBudget(100);
  assert.equal(budget.take(60), true);
  assert.equal(budget.take(50), false);
  budget.give(60);
  assert.equal(budget.take(100), true);
  assert.equal(budget.inUse(), 100);
});

test('eşzamanlı iş kapısı: sınır doluysa beklemeden "meşgul" döner', async () => {
  const gate = createGate(1);
  let release!: () => void;
  const first = gate.run(() => new Promise<string>((r) => (release = () => r('bitti'))), () => 'meşgul');
  assert.equal(await gate.run(async () => 'ikinci', () => 'meşgul'), 'meşgul');
  release();
  assert.equal(await first, 'bitti');
  assert.equal(await gate.run(async () => 'üçüncü', () => 'meşgul'), 'üçüncü');
});

async function withAdmin() {
  const db = openDb(':memory:');
  const admin = (await setupFirstAdmin(db, { username: 'emin', displayName: 'Emin', password: 'gizli123' }, NOW)) as PanelUser;
  return { db, admin };
}

test('giriş kilidi hesaba bağlı: büyük-küçük harf değiştirerek kilit aşılamaz', async () => {
  resetLoginLocks();
  const { db } = await withAdmin();
  for (const name of ['emin', 'EMIN', 'Emin', 'eMin', 'emIn']) await login(db, { username: name, password: 'yanlis' }, NOW);
  const locked = await login(db, { username: 'EmIN', password: 'gizli123' }, NOW);
  assert.ok('error' in locked && locked.status === 429);
});

test('giriş: çok uzun kullanıcı adı işlenmez; farklı adlarla deneme kaydı sınırsız büyümez', async () => {
  resetLoginLocks();
  const { db } = await withAdmin();
  const long = await login(db, { username: 'x'.repeat(9000), password: 'yanlis' }, NOW);
  assert.deepEqual(long, { error: 'Kullanıcı adı ya da şifre yanlış.', status: 401 });
  assert.equal(loginFailKeys(), 0);
  for (let i = 0; i < 30; i++) await login(db, { username: `yok${i}`, password: 'yanlis' }, NOW);
  assert.equal(loginFailKeys(), 30);
  // Süresi dolan kayıtlar yeni denemede temizlenir.
  await login(db, { username: 'yeni', password: 'yanlis' }, NOW + 16 * 60_000);
  assert.equal(loginFailKeys(), 1);
});

test('kendi şifresini değiştirmede de yanlış deneme kilidi var', async () => {
  resetLoginLocks();
  const { db, admin } = await withAdmin();
  for (let i = 0; i < 5; i++) assert.equal(await changeOwnPassword(db, admin, { current: 'yanlis', next: 'yeni12345' }, null), 'Mevcut şifre yanlış.');
  assert.match(String(await changeOwnPassword(db, admin, { current: 'gizli123', next: 'yeni12345' }, null)), /Çok fazla/);
});

test('kurulum yapıldıktan sonra kurulum isteği şifre özeti hesaplamadan reddedilir', async () => {
  const { db } = await withAdmin();
  const started = performance.now();
  assert.equal(await setupFirstAdmin(db, { username: 'baska', displayName: 'Başka', password: 'gizli123' }, NOW), 'Kurulum zaten yapılmış. Giriş yapın.');
  assert.ok(performance.now() - started < 20);
});

test('bozuk oturum çerezi hataya yol açmaz', () => {
  assert.equal(readCookie('remaks_oturum=%E0%A4%A', 'remaks_oturum'), null);
  assert.equal(readCookie('a=1; remaks_oturum=abc', 'remaks_oturum'), 'abc');
});

const question = (o: Partial<Question> = {}): Question => ({
  marketplace: 'trendyol',
  questionId: 'S1',
  stockCode: 'K',
  productName: 'Ürün',
  productUrl: '',
  text: 'Soru',
  status: 'BEKLIYOR',
  answerText: null,
  askedAt: 1_000,
  answerDeadlineAt: 50_000,
  answeredAt: null,
  ...o,
});

test('çekim başladıktan sonra cevaplanan soru, o çekimin eski "bekliyor" bilgisiyle geri açılmaz', () => {
  const db = openDb(':memory:');
  upsertQuestions(db, [question()], 1_000);
  // Çekim 5_000'de başladı, panel 6_000'de cevap verdi, çekim sonucu (soru hâlâ bekliyor) 7_000'de yazılıyor.
  markAnswered(db, 'trendyol', 'S1', 'Evet', 6_000);
  upsertQuestions(db, [question()], 5_000);
  assert.equal(listQuestions(db)[0]!.status, 'CEVAPLANDI');
  // Cevaptan sonra başlayan çekim gerçek durumu yazar (pazaryeri cevabı reddettiyse soru yeniden bekler).
  upsertQuestions(db, [question()], 8_000);
  assert.equal(listQuestions(db)[0]!.status, 'BEKLIYOR');
});
