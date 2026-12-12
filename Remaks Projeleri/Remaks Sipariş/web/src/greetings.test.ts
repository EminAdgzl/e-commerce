import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHAT_ROTATE_MS, chatLine, greetingFor, initials, shortHello, type GreetingContext } from './greetings.ts';

/** İstanbul saatiyle verilen an. 2026-11-11 Çarşamba. */
const at = (iso: string) => Date.parse(`${iso}+03:00`);

const base: GreetingContext = {
  name: 'Ayşe Yılmaz',
  isBoss: false,
  birthday: null,
  now: at('2026-11-11T09:00:00'),
  openOrders: 12,
  lateOrders: 0,
  waitingClaims: 3,
  waitingQuestions: 2,
};

test('sabah selamı ilk adla; iş hatırlatması sayıyla', () => {
  const g = greetingFor(base);
  assert.match(g.title, /Ayşe/);
  assert.match(g.title, /Günaydın|sabah|Güne merhaba/i);
  assert.match(g.text, /12 sipariş toplanmayı bekliyor\.$/);
  assert.equal(g.key, '2026-11-11:sabah');
  assert.match(greetingFor({ ...base, lateOrders: 4 }).text, /4 gecikmiş sipariş var/);
  assert.equal(greetingFor({ ...base, openOrders: null }).text.includes('sipariş toplanmayı'), false);
});

test('12 ile 13 arası öğle dilimi; 13 olunca öğleden sonra', () => {
  assert.equal(greetingFor({ ...base, now: at('2026-11-11T12:00:00') }).key, '2026-11-11:ogle');
  assert.equal(greetingFor({ ...base, now: at('2026-11-11T12:00:00') }).emoji, '🍽️');
  assert.equal(greetingFor({ ...base, now: at('2026-11-11T12:59:00') }).key, '2026-11-11:ogle');
  assert.equal(greetingFor({ ...base, now: at('2026-11-11T13:00:00') }).key, '2026-11-11:ogleden-sonra');
});

test('saat dilimi bilgisayardan bağımsız İstanbul saatidir', () => {
  // UTC 09:30 = İstanbul 12:30
  assert.equal(greetingFor({ ...base, now: Date.parse('2026-11-11T09:30:00Z') }).key, '2026-11-11:ogle');
});

test('selam kişiye ve güne göre değişir, aynı gün aynı kişide sabit kalır', () => {
  const titles = new Set<string>();
  for (let d = 2; d <= 30; d++) titles.add(greetingFor({ ...base, now: at(`2026-12-${String(d).padStart(2, '0')}T09:30:00`) }).text.split('.')[0]!);
  assert.ok(titles.size >= 4, `yalnızca ${titles.size} farklı açılış`);
  assert.deepEqual(greetingFor(base), greetingFor({ ...base, now: at('2026-11-11T10:45:00') }));
});

test('sohbet satırı kendi kendine ilerler ve listeyi dolaşır; birkaç saniyede bir değişir', () => {
  const g = greetingFor(base);
  assert.ok(g.chat.length >= 25);
  assert.equal(new Set(g.chat).size, g.chat.length);
  const first = chatLine(g, base.now);
  assert.notEqual(chatLine(g, base.now, 1), first);
  assert.equal(chatLine(g, base.now, g.chat.length), first);
  assert.ok(CHAT_ROTATE_MS >= 8_000 && CHAT_ROTATE_MS <= 20_000);
});

test('duruma göre söz: yoğun gün, gecikme ve bekleyen soru sohbetin başında', () => {
  const g = greetingFor({ ...base, openOrders: 45, lateOrders: 3 });
  const head = g.chat.slice(0, 4).join(' ');
  assert.match(head, /45 açık sipariş/);
  assert.match(head, /Gecikmiş 3 siparişi/);
  assert.match(head, /2 müşteri soru sormuş/);
});

test('patron her dilimde özel karşılanır, günün özetini ve bol iltifat alır', () => {
  const boss = { ...base, isBoss: true };
  const morning = greetingFor(boss);
  assert.match(morning.title, /patron/i);
  assert.equal(morning.emoji, '👑');
  assert.match(morning.text, /Şu an 12 sipariş toplanmayı bekliyor; 3 iade onay bekliyor, 2 soru cevap bekliyor\./);
  assert.match(greetingFor({ ...boss, now: at('2026-11-11T12:15:00') }).title, /patron/i);
  assert.match(greetingFor({ ...boss, now: at('2026-11-11T23:15:00') }).title, /[Pp]atron/);
  assert.match(greetingFor({ ...boss, lateOrders: 2 }).text, /2 tanesi gecikmiş/);
  assert.match(greetingFor({ ...boss, openOrders: 0, waitingClaims: 0, waitingQuestions: 0 }).text, /Bekleyen iş yok/);
  assert.ok(morning.chat.some((line) => /sen/i.test(line)));
  // Çalışanın sohbetinde patron iltifatı yok.
  assert.equal(greetingFor(base).chat.some((line) => /patron/i.test(line)), false);
});

test('doğum günü bütün gün kutlanır; pazartesi, cuma ve özel günler', () => {
  const birthday = greetingFor({ ...base, birthday: '11-11', now: at('2026-11-11T16:00:00') });
  assert.equal(birthday.title, 'İyi ki doğdun Ayşe!');
  assert.equal(birthday.key, '2026-11-11:dogum-gunu');
  assert.equal(greetingFor({ ...base, now: at('2026-11-09T08:00:00') }).title, 'Hayırlı haftalar Ayşe!');
  assert.equal(greetingFor({ ...base, now: at('2026-11-13T15:00:00') }).title, 'Cuma geldi Ayşe!');
  assert.match(greetingFor({ ...base, now: at('2026-10-29T10:00:00') }).title, /Cumhuriyet Bayramı kutlu olsun Ayşe/);
  const anma = greetingFor({ ...base, isBoss: true, now: at('2026-11-10T10:00:00') });
  assert.match(anma.title, /saygı ve özlemle/);
  assert.equal(anma.chat.length, 0);
});

test('kısa selam ve baş harfler', () => {
  assert.equal(shortHello(at('2026-11-11T08:00:00')), 'Günaydın');
  assert.equal(shortHello(at('2026-11-11T12:30:00')), 'Afiyet olsun');
  assert.equal(initials('Ayşe Nur Yılmaz'), 'AY');
  assert.equal(initials('emin'), 'EM');
  assert.equal(initials('ılgaz işçi'), 'Iİ');
});
