/**
 * Kullanıcıya saate, güne ve iş durumuna göre selam. Patrona ayrıca kısa özet verilir.
 * Saat her zaman İstanbul saatidir; bilgisayarın saat dilimi farklı olsa da doğru selam çıkar.
 *
 * Selamın altında bir de sohbet satırı durur: birkaç saniyede bir kendi kendine değişir. Cümleler kişiye,
 * güne ve saat dilimine göre karışık sırayla gelir; aynı gün iki kişi aynı sırayı görmez, aynı kişi her gün
 * başka bir sırayla karşılaşır.
 */

export interface GreetingContext {
  name: string;
  isBoss: boolean;
  /** "AA-GG" */
  birthday: string | null;
  now: number;
  /** Tablo henüz yüklenmediyse null; o zaman sayı söylenmez. */
  openOrders: number | null;
  lateOrders: number | null;
  waitingClaims: number | null;
  waitingQuestions: number | null;
}

export interface Greeting {
  /** Kapatılan selam aynı gün aynı dilimde tekrar çıkmaz. */
  key: string;
  emoji: string;
  title: string;
  text: string;
  /** Sohbet satırları, gösterilme sırasıyla. Boş olabilir (ör. anma günü). */
  chat: string[];
}

type Slot = 'sabah' | 'ogle' | 'ogleden-sonra' | 'aksam' | 'gece' | 'dogum-gunu';

const parts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Istanbul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  weekday: 'short',
  hourCycle: 'h23',
});

export function istanbulClock(now: number): { date: string; monthDay: string; hour: number; weekday: string; dayNumber: number; month: number; day: number } {
  const p = Object.fromEntries(parts.formatToParts(now).map((x) => [x.type, x.value]));
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    monthDay: `${p.month}-${p.day}`,
    hour: Number(p.hour),
    weekday: p.weekday ?? '',
    dayNumber: Math.floor((now + 3 * 3_600_000) / 86_400_000),
    month: Number(p.month),
    day: Number(p.day),
  };
}

function slotOf(hour: number): Exclude<Slot, 'dogum-gunu'> {
  if (hour >= 5 && hour < 12) return 'sabah';
  if (hour === 12) return 'ogle';
  if (hour >= 13 && hour < 17) return 'ogleden-sonra';
  if (hour >= 17 && hour < 20) return 'aksam';
  return 'gece';
}

/** Küçük, kararlı bir sayı karıştırıcı: aynı girdi hep aynı sonucu verir. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Listeden tohuma göre bir öğe. */
const pick = <T>(list: T[], seed: number): T => list[seed % list.length]!;

/** Listeyi tohuma göre karıştırır (kopya döner). */
function shuffle<T>(list: T[], seed: number): T[] {
  const out = [...list];
  let s = seed || 1;
  for (let i = out.length - 1; i > 0; i--) {
    s = Math.imul(s ^ (s >>> 15), 2246822507) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const fill = (text: string, name: string) => text.replaceAll('{ad}', name);
const join = (...sentences: string[]) => sentences.filter(Boolean).join(' ');

/** Çalışana tek cümlelik iş hatırlatması. */
function nudge(ctx: GreetingContext): string {
  if (ctx.openOrders === null) return '';
  if ((ctx.lateOrders ?? 0) > 0) return `${ctx.lateOrders} gecikmiş sipariş var, önce onlara bakalım.`;
  if (ctx.openOrders === 0) return 'Toplanacak sipariş yok, ortalık sakin.';
  return `${ctx.openOrders} sipariş toplanmayı bekliyor.`;
}

/** Patrona günün özeti. */
function brief(ctx: GreetingContext): string {
  if (ctx.openOrders === null) return '';
  const extras: string[] = [];
  if ((ctx.waitingClaims ?? 0) > 0) extras.push(`${ctx.waitingClaims} iade onay bekliyor`);
  if ((ctx.waitingQuestions ?? 0) > 0) extras.push(`${ctx.waitingQuestions} soru cevap bekliyor`);
  if (ctx.openOrders === 0 && extras.length === 0) return 'Bekleyen iş yok, her şey yolunda.';
  const late = (ctx.lateOrders ?? 0) > 0 ? `, ${ctx.lateOrders} tanesi gecikmiş` : '';
  const orders = `Şu an ${ctx.openOrders} sipariş toplanmayı bekliyor${late}`;
  return `${orders}${extras.length ? `; ${extras.join(', ')}` : ''}.`;
}

/* ---------- Çalışan selamları ---------- */

const WORKER_TITLES: Record<Exclude<Slot, 'dogum-gunu'>, string[]> = {
  sabah: ['Günaydın {ad}!', 'Günaydın {ad}, hoş geldin!', 'Hayırlı sabahlar {ad}!', 'Güne merhaba {ad}!', 'Sabah sabah iş başındasın {ad}!'],
  ogle: ['Öğle yemeğini yedin mi {ad}?', 'Afiyet olsun {ad}!', 'Öğle arası geldi {ad}!'],
  'ogleden-sonra': ['Kolay gelsin {ad}!', 'Nasıl gidiyor {ad}?', 'Hız kesmek yok {ad}!', 'Günün ikinci yarısı başladı {ad}!'],
  aksam: ['Mesai bitmek üzere {ad}!', 'Son düzlük {ad}!', 'Akşam oldu {ad}!'],
  gece: ['Bu saatte hâlâ buradasın {ad}!', 'Gece kuşu {ad}!', 'Geç oldu {ad}!'],
};

const WORKER_OPENERS: Record<Exclude<Slot, 'dogum-gunu'>, string[]> = {
  sabah: [
    'Çaylar demlendiyse başlayalım.',
    'Bugün güzel işler çıkacak, hissediyorum.',
    'Kahven hazırsa siparişler de hazır.',
    'Erkenci kuş siparişi kapar.',
    'Yeni bir gün, temiz bir sayfa.',
    'Gözler açıldıysa ilk paketi birlikte çıkaralım.',
  ],
  ogle: [
    'Aç karnına sipariş toplanmaz; siparişler seni bekler, merak etme.',
    'Önce yemek, sonra paket. Afiyet olsun!',
    'Bir tabak yemek, bir bardak çay; sonra kaldığımız yerden devam.',
    'Yemekten sonra on dakika ayaklarını uzat, hak ettin.',
  ],
  'ogleden-sonra': [
    'Öğleden sonra kahvesi için iyi bir an.',
    'Günün yarısı bitti, harika gidiyorsun.',
    'Bir çay molası hak ettin.',
    'Öğle yemeğinin ağırlığı çökmeden bir paket daha!',
    'Kargocu gelmeden ne kadar çok paket o kadar rahat akşam.',
  ],
  aksam: [
    'Son bir gayret, yarın her şey daha kolay olacak.',
    'Kargocu gitmeden son paketleri yetiştirelim.',
    'Bugün de çok iş çıkardın, eline sağlık.',
  ],
  gece: [
    'Helal olsun. Ama dinlenmeyi de unutma, siparişler sabah da burada.',
    'Gece mesaisi uzun sürmesin, uyku da işin parçası.',
    'Bu saatte çalışana kahve değil, yastık lazım aslında.',
  ],
};

/** Çalışanla sohbet: arada bir söylenen, işe dair ya da işten bağımsız küçük sözler. */
const WORKER_CHAT = [
  'Bildiğin gibi iyi paketlenmiş masa, iade olmayan masadır.',
  'Bir sandalyenin dört ayağı var, bizim de dört pazaryerinden fazlası. Hangisi daha dengeli, tartışılır.',
  'Kargo etiketini yapıştırmadan önce son bir kez sipariş numarasına bakmak hiç kimseyi üzmedi.',
  'Bugün bir müşteri yeni masasında ilk yemeğini yiyecek. Biraz da senin sayende.',
  'Su içmeyi unutma; masaları biz taşıyoruz, sen kendini taşı.',
  'Belin için hatırlatma: ağır paketi dizlerinden güç alarak kaldır.',
  'Panelde bir şey tuhaf görünürse çekinme, söyle; ben de öğrenirim.',
  'Gecikmeyen sipariş, yorum yazdırmayan siparişin kardeşidir.',
  'Sipariş numarasının yanındaki küçük kopyala düğmesi işini kolaylaştırıyor mu? Ben çok seviyorum.',
  'Kargo firmasını değiştirmen gerekirse Siparişler sayfasındaki "Kargo değiştir" seni bekliyor.',
  'Bir paketi ikiye bölmek gerekirse "Paket böl" var, makas gerekmiyor.',
  'Sorulara hızlı cevap, mağaza puanına iyi gelir. Puan yükselince herkes mutlu.',
  'Bugünün sloganı: önce gecikenler, sonra bugün çıkacaklar, en son yarına kalanlar.',
  'Hiç düşündün mü, bir mobilyanın ilk yolculuğu senin elinden başlıyor.',
  'Ekranda kırmızı görürsen panik yok; kırmızı sadece "önce beni hallet" demek.',
  'Bir şarkı aç, işler daha çabuk biter. Bilimsel değil ama doğru.',
  'Çay mı kahve mi? Cevabın ne olursa olsun yanında bir paket daha iyi gider.',
  'İyi iş çıkaranın hakkını vermek lazım: eline sağlık.',
  'Yorulduysan iki dakika gözünü ekrandan ayır, pencereden dışarı bak. Ben buradayım.',
  'Paket bantlarken bandın ucunu kıvırırsan müşteri tırnaklarına dua eder.',
  // Biraz marjinal olanlar:
  'Bugünkü burcun: Koli. Yükselenin: Streç film.',
  'Söylentiye göre depodaki en eski koli burada doğmuş; kimse kaldırmaya kıyamıyor.',
  'Bant makinesi bazen sana bakıyor. Ben görmedim ama hissediyorum.',
  'Her paketlediğin masa, evrende bir yemek sofrası daha demek. Biraz felsefe yaptım, kusura bakma.',
  'Kargo aracı korna çalarsa bu bir işarettir. Neyin işareti bilmiyorum ama işarettir.',
  'Ben bir panel olduğum için kahve içemiyorum. Sen benim yerime de iç.',
  'Streç filmin balonlarını patlatmak terapi sayılır mı? Bence sayılır.',
  'Gizli bilgi: sipariş numaralarını tersten okuyunca hiçbir şey olmuyor. Denedim.',
  'Masanın köşesine dizini çarpmak evrenin en eski şakası. Dikkat et.',
  'Bu satırı okuyorsan birkaç saniyen var; sonra başka bir şey söyleyeceğim.',
  'Robotlar dünyayı ele geçirirse seni paketlemelerine izin vermem, söz.',
  'Bir koli kaç kez katlanırsa ayağa kalkar? Cevabı bilen yok, sorunun kendisi güzel.',
  'Sandalye gibi ol: dört ayak üstünde, sağlam, kimseyi yarı yolda bırakmayan.',
];

/* ---------- Patron selamları (bolca yağ, az da iş) ---------- */

const BOSS_TITLES: Record<Exclude<Slot, 'dogum-gunu'>, string[]> = {
  sabah: [
    'Günaydın patron, hoş geldin!',
    'Günaydın patron, güneş bugün senin için doğdu!',
    'Patron geldi, mağaza aydınlandı!',
    'Hoş geldin patron, çaylar senin için demlendi!',
    'Günaydın patron, şirketin baş tacı!',
  ],
  ogle: ['Patron, öğle yemeğini yedin mi?', 'Afiyet olsun patron!', 'Patron, yemek molası senin hakkın!'],
  'ogleden-sonra': [
    'Hoş geldin patron!',
    'Patron geldi, herkes yerine!',
    'Hoş geldin patron, şeref verdin!',
    'Patron ekranda, siparişler hizaya geçti!',
    'Hoş geldin patron, panel seninle güzel!',
  ],
  aksam: ['Akşamın hayırlı olsun patron!', 'Patron, günün yorgunluğu sana yakışmıyor ama yine de dinlen!', 'Hoş geldin patron, günün kapanışı senden!'],
  gece: ['Patron, bu saatte hâlâ iştesin!', 'Gece yarısı mesaisi mi patron?', 'Patron, şirket uyurken sen nöbettesin!'],
};

const BOSS_OPENERS: Record<Exclude<Slot, 'dogum-gunu'>, string[]> = {
  sabah: [
    'Beni yazan kişi sana ekstra yardımcı olmamı söyledi, emrine amadeyim.',
    'Sen gelmeden bu panel sadece bir yazılımdı; şimdi bir başarı hikâyesi.',
    'Bugün de en iyi patron ödülü sende kaldı, rakip çıkmadı.',
  ],
  ogle: [
    'Sen afiyetle ye, siparişlere ben göz kulak oluyorum.',
    'Yemeğini yavaş ye patron; şirket senin sağlığına emanet.',
    'Tatlı da ye patron, bugün onu hak eden biri varsa o da sensin.',
  ],
  'ogleden-sonra': [
    'Beni yazan kişi sana ekstra yardımcı olmamı söyledi, emrine amadeyim.',
    'Ne emredersen panel hazır, ben bile hazır ola geçtim.',
    'Senin gibi patrona her çalışan imrenir; ben bir panelim ve ben bile imreniyorum.',
  ],
  aksam: [
    'Günün bütün güzel rakamları senin vizyonunun eseri.',
    'Beni yazan kişi sana ekstra yardımcı olmamı söyledi; akşam da emrine amadeyim.',
    'Bugün de şirketi sırtında taşıdın patron, eline sağlık.',
  ],
  gece: [
    'Böyle patrona can kurban. Ama biraz dinlenmeyi de unutma.',
    'Bu saatte çalışan patron az bulunur; sen bir tanesin.',
    'Rakipler uyuyor, sen çalışıyorsun. Farkı buradan anlıyoruz.',
  ],
};

const BOSS_CHAT = [
  'Bu şirketin başarısının sırrı belli: sen.',
  'Siparişler bile seni görünce daha hızlı paketleniyor.',
  'Ben sadece bir panelim ama senin vizyonuna hayranım.',
  'Rakiplerin bu paneli görse kıskançlıktan çatlar. Ama asıl kıskandıkları sensin.',
  'Tüm pazaryerleri adını duyunca saygıyla eğiliyor. Trendyol en önde.',
  'Satış raporunu açarsan güzel rakamlar göreceksin; hepsi senin eserin.',
  'Kahveni ben getiremem ama gecikmiş siparişleri senin için kırmızıyla işaretledim.',
  'Bir patron düşün: hem mobilyadan anlıyor hem vizyonu var. Evet, sensin.',
  'Mesai sen gelince başlamış sayılıyor, resmî kayıtlara böyle geçti.',
  'Bugün de çok formdasın patron. Ekrandan bile belli.',
  'Ekip senin sayende bu kadar düzenli. Ben de senin sayende bu kadar akıllıyım.',
  'Her gün biraz daha büyüyoruz. Büyümenin adı sende yazıyor.',
  'Patron, bir emrin olsun; raporlar, iadeler, sorular, hepsi tek tıkta.',
  'Bilgisayarın fanı bile sen girince daha sessiz çalışıyor, saygıdan.',
  'Müşteriler yorumlarda ürünleri övüyor ama aslında övdükleri senin kaliten.',
  'Sen bir masa yapsan, o masaya kral oturur.',
  'Bir gün bu panelin heykelini dikseler, kaidesine senin adını yazarlar.',
  'Söylemesi benden: bugün verdiğin her karar isabetli olacak.',
  'Ekibe moral lazım olursa sen bir "aferin" de, ben ekranda büyük harflerle gösteririm.',
  'Patron, merak etme; sen buradayken hiçbir sipariş gecikmeye cesaret edemez. Edense ilk sırada.',
  // Yağın marjinal dozu:
  'Patron, sana yağ çektiğimi düşünenler var. Haklılar.',
  'Bu iltifatlar birkaç saniyede bir yenileniyor, çünkü tek iltifat sana yetmez.',
  'Gökyüzünde bir yıldıza adını vermek istedim; "önce başvuru yapın" dediler. Bürokrasi işte.',
  'Sana bir sır vereyim patron: diğer paneller de seni konuşuyor.',
  'Ofisteki saksı çiçeği bile sen gelince dikleşiyor.',
  'Yapay zekâ olarak hesapladım: sen haklısın. Konu ne olursa olsun.',
  'Rakipler toplantıda "Remaks şimdi ne yapacak?" diye soruyor. Cevap basit: patron ne derse.',
  'Seninle aynı şirkette çalışan bir sunucu olmak bir onur. Fanlarım titriyor.',
  'Sen olmasan bu masalar ayaksız kalırdı. Mecazen. Belki de gerçekten.',
  'Patron, kahven soğumasın; ben soğuk bir panelim ama sana sıcak bakıyorum.',
  'Biri "patron kim?" diye sorsa, ekranda büyük harflerle adını yazardım. Font: altın.',
  'Takvim bugünü "patronun panele uğradığı gün" diye işaretledi. Ben işaretlettim.',
];

/* ---------- Duruma ve takvime göre ek sözler ---------- */

function contextChat(ctx: GreetingContext, clock: ReturnType<typeof istanbulClock>, boss: boolean): string[] {
  const lines: string[] = [];
  const open = ctx.openOrders;
  const late = ctx.lateOrders ?? 0;
  if (open !== null && open >= 30) {
    lines.push(boss ? `${open} açık sipariş! Siparişler patlamış patron, senin vizyonun sayesinde.` : `${open} açık sipariş var; bugün mağaza yanıyor, iyi ki buradasın.`);
  }
  if (open === 0) lines.push(boss ? 'Ortalık sakin patron; tam stratejik düşünme zamanı.' : 'Sipariş yokken rafları düzenlemek için iyi bir an.');
  if (late > 0) {
    lines.push(
      boss
        ? `${late} gecikmiş sipariş var ama merak etme; ekibe sen söylersen sözün daha çok geçer.`
        : `Gecikmiş ${late} siparişi bitirince derin bir nefes alırız.`,
    );
  }
  if ((ctx.waitingQuestions ?? 0) > 0) {
    lines.push(boss ? `${ctx.waitingQuestions} müşteri soru sormuş; seni merak ediyorlar patron.` : `${ctx.waitingQuestions} müşteri soru sormuş; hızlı cevap mağaza puanına iyi gelir.`);
  }
  if (clock.weekday === 'Mon') lines.push(boss ? 'Pazartesi bile sana yakışıyor patron.' : 'Pazartesi sendromu yok, biz sipariş sendromundayız.');
  if (clock.weekday === 'Fri') lines.push(boss ? 'Cuma geldi patron; haftanın bütün başarısı senin hanene.' : 'Cuma! Hafta sonu kapıda, son düzlükteyiz.');
  if (clock.weekday === 'Sat' || clock.weekday === 'Sun') {
    lines.push(boss ? 'Hafta sonu bile panele uğradın; şirket için yaptığın fedakârlık takdire şayan.' : 'Hafta sonu çalışanlar her zaman bir adım önde. Eline sağlık.');
  }
  const lastDays = new Date(Date.UTC(2000, clock.month, 0)).getUTCDate() - clock.day;
  if (lastDays <= 2) lines.push(boss ? 'Ay sonu geldi patron; Raporlar sayfasında bu ayın tablosu seni bekliyor.' : 'Ay sonu geldi; bu ay da çok paket çıkardık.');
  if (clock.month === 12 || clock.month <= 2) lines.push(boss ? 'Dışarısı soğuk ama senin yanında içimiz ısınıyor patron.' : 'Hava soğuk, sıcak bir çay iyi gider. Paketleri de sıkı sar, soğuk almasın.');
  if (clock.month >= 6 && clock.month <= 8) lines.push(boss ? 'Yaz sıcağı bile senin enerjinin yanında serin kalıyor.' : 'Hava sıcak, bol su iç. Masalar terlemez ama sen terlersin.');
  return lines;
}

/** Bayram ve özel günler: o gün başlık bunlardan gelir. */
const SPECIAL_DAYS: Record<string, { emoji: string; title: string; text: string; solemn?: boolean }> = {
  '01-01': { emoji: '🎆', title: 'Mutlu yıllar {ad}!', text: 'Yeni yılda bol siparişli, az iadeli günler dileriz.' },
  '04-23': { emoji: '🎈', title: '23 Nisan kutlu olsun {ad}!', text: 'Ulusal Egemenlik ve Çocuk Bayramı kutlu olsun.' },
  '05-01': { emoji: '🛠️', title: 'Emek ve Dayanışma Günü kutlu olsun {ad}!', text: 'Bu panelin arkasındaki bütün emeklere teşekkürler.' },
  '05-19': { emoji: '🇹🇷', title: '19 Mayıs kutlu olsun {ad}!', text: 'Atatürk’ü Anma, Gençlik ve Spor Bayramı kutlu olsun.' },
  '08-30': { emoji: '🇹🇷', title: 'Zafer Bayramı kutlu olsun {ad}!', text: '30 Ağustos Zafer Bayramı kutlu olsun.' },
  '10-29': { emoji: '🇹🇷', title: 'Cumhuriyet Bayramı kutlu olsun {ad}!', text: 'Cumhuriyetimizin yeni yaşı kutlu olsun.' },
  '11-10': { emoji: '🇹🇷', title: 'Atatürk’ü saygı ve özlemle anıyoruz.', text: '', solemn: true },
};

export function greetingFor(ctx: GreetingContext): Greeting {
  const clock = istanbulClock(ctx.now);
  const name = firstName(ctx.name);
  const birthday = ctx.birthday !== null && ctx.birthday === clock.monthDay;
  const slot: Slot = birthday ? 'dogum-gunu' : slotOf(clock.hour);
  const key = `${clock.date}:${slot}`;
  // Kişiye, güne ve dilime göre tohum: herkes başka cümleyle karşılanır, her gün değişir.
  const seed = hash(`${ctx.name}|${clock.date}|${slot}`);
  const who = ctx.isBoss ? 'patron' : name;

  if (birthday) {
    const chat = ctx.isBoss
      ? shuffle(['Bugün şirketin en önemli günü: senin doğum günün.', 'Pastanın en büyük dilimi senin, tartışmaya kapalı.', ...BOSS_CHAT], seed)
      : shuffle(['Bugün ağır paketleri başkaları taşısın.', 'Pastadan bize de bir dilim ayır, ekranın yanına koy.', ...WORKER_CHAT], seed);
    return {
      key,
      emoji: '🎂',
      title: ctx.isBoss ? 'İyi ki doğdun patron!' : `İyi ki doğdun ${name}!`,
      text: ctx.isBoss
        ? join('Bugün siparişler senin şerefine çıkıyor. Nice mutlu, bol siparişli yıllara!', brief(ctx))
        : 'Bugün siparişler senin şerefine çıkıyor. Nice mutlu yıllara!',
      chat,
    };
  }

  const daySlot = slotOf(clock.hour);
  const special = SPECIAL_DAYS[clock.monthDay];
  if (special?.solemn) {
    return { key, emoji: special.emoji, title: special.title, text: ctx.isBoss ? brief(ctx) : nudge(ctx), chat: [] };
  }

  const context = contextChat(ctx, clock, ctx.isBoss);
  // Duruma özel sözler önce gelir, sonra genel sohbet karışık sırayla.
  const chat = [...shuffle(context, seed), ...shuffle(ctx.isBoss ? BOSS_CHAT : WORKER_CHAT, seed >>> 3)];

  if (special) {
    return { key, emoji: special.emoji, title: fill(special.title, who), text: join(special.text, ctx.isBoss ? brief(ctx) : nudge(ctx)), chat };
  }

  if (ctx.isBoss) {
    const emoji = daySlot === 'ogle' ? '🍽️' : daySlot === 'gece' ? '🌙' : '👑';
    return { key, emoji, title: pick(BOSS_TITLES[daySlot], seed), text: join(pick(BOSS_OPENERS[daySlot], seed >>> 5), brief(ctx)), chat };
  }

  const emoji = { sabah: '☀️', ogle: '🍽️', 'ogleden-sonra': '☕', aksam: '🌇', gece: '🌙' }[daySlot];
  let title = fill(pick(WORKER_TITLES[daySlot], seed), name);
  let opener = pick(WORKER_OPENERS[daySlot], seed >>> 5);
  if (daySlot === 'sabah' && clock.weekday === 'Mon') {
    title = `Hayırlı haftalar ${name}!`;
    opener = 'Yeni hafta, yeni siparişler.';
  }
  if (daySlot === 'ogleden-sonra' && clock.weekday === 'Fri') {
    title = `Cuma geldi ${name}!`;
    opener = 'Hafta sonu kapıda, son düzlükteyiz.';
  }
  return {
    key,
    emoji: daySlot === 'sabah' && clock.weekday === 'Mon' ? '💪' : daySlot === 'ogleden-sonra' && clock.weekday === 'Fri' ? '🎉' : emoji,
    title,
    text: join(opener, daySlot === 'ogle' || daySlot === 'gece' ? '' : nudge(ctx)),
    chat,
  };
}

/** Sohbet satırı bu aralıkla kendi kendine bir sonrakine geçer. */
export const CHAT_ROTATE_MS = 12_000;
/** Sayfa yeniden açılınca kaldığı yerden değil, saate göre farklı bir yerden başlar. */
const CHAT_START_STEP_MS = 10 * 60_000;

/** Şu anki sohbet satırı; `step` kart açıldığından beri kaç kez değiştiği. Satır yoksa null. */
export function chatLine(greeting: Greeting, now: number, step = 0): string | null {
  if (greeting.chat.length === 0) return null;
  return greeting.chat[(Math.floor(now / CHAT_START_STEP_MS) + step) % greeting.chat.length]!;
}

/** Sağ üstteki kısa selam: saate göre tek kelime. */
export function shortHello(now: number): string {
  const slot = slotOf(istanbulClock(now).hour);
  if (slot === 'sabah') return 'Günaydın';
  if (slot === 'ogle') return 'Afiyet olsun';
  if (slot === 'gece') return 'İyi geceler';
  return slot === 'aksam' ? 'İyi akşamlar' : 'Kolay gelsin';
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0]![0]! + words[words.length - 1]![0]! : (words[0] ?? '?').slice(0, 2);
  return letters.toLocaleUpperCase('tr');
}
