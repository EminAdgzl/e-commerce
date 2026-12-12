/**
 * Remaks panelleri arası geçiş düğmesi (sağ alt köşe).
 *
 * DÖRT PROJEDE BİREBİR AYNI DOSYADIR. Ana kopya: "Remaks Ortak/panel-gecis.ts".
 * Değiştirdikten sonra `node "Remaks Ortak/esitle.mjs"` ile dört projeye dağıtın; projelerdeki
 * kopyayı elle değiştirmeyin.
 *
 * - Fareyle üzerine gelince, tıklayınca ya da klavyeyle odaklanınca menü açılır; Esc kapatır.
 * - Alt + 1..4 doğrudan o panele geçer.
 * - Her panel kendi adlı sekmesinde açılır: panel zaten açıksa yeni sekme açılmaz, o sekmeye geçilir.
 * - Menü açılınca panellerin açık mı kapalı mı olduğu yoklanır (yalnızca yanıt gelip gelmediğine bakılır).
 * - Sayfanın altında sabit bir çubuk (kaydet çubuğu, toplu işlem çubuğu, bildirim) varsa düğme
 *   onun üstüne çıkar; ekranı kaplayan pencere ya da çekmece açıkken gizlenir; baskıda görünmez.
 * - Stiller gölge DOM içindedir: panellerin CSS'i (Tailwind dahil) düğmeyi bozmaz, düğme de onları.
 *
 * Bağımlılığı yoktur; React, Next.js ve düz sayfada aynı şekilde çalışır.
 * Sunucuya taşınınca yalnızca PANELS içindeki adresler değişir.
 */

export type PanelId = 'siparis' | 'fiyat' | 'maliyet' | 'eticaret';

export type PanelInfo = {
  id: PanelId;
  name: string;
  detail: string;
  /** Panelin açılış adresi. */
  url: string;
  /** Açık mı diye yoklanan hafif adres (herhangi bir yanıt "açık" sayılır). */
  ping: string;
  /** Kapalıyken nasıl açılacağı. */
  start: string;
  icon: string;
};

const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const PANELS: readonly PanelInfo[] = [
  {
    id: 'siparis',
    name: 'Siparişler',
    detail: 'Pazaryeri siparişleri, etiket, iade',
    url: 'http://127.0.0.1:4310/',
    ping: 'http://127.0.0.1:4310/healthz',
    start: 'Remaks Sipariş klasöründeki Baslat.bat ile açın.',
    icon: svg(
      '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><path d="m3.3 7 7.7 4.73a2 2 0 0 0 2 0L20.7 7"/><path d="m7.5 4.27 9 5.15"/>',
    ),
  },
  {
    id: 'fiyat',
    name: 'Fiyat Takip',
    detail: 'Fiyat, stok ve rekabet',
    url: 'http://127.0.0.1:4330/',
    ping: 'http://127.0.0.1:4330/healthz',
    start: 'Remaks Fiyat Takip klasöründeki Baslat.bat ile açın.',
    icon: svg(
      '<path d="M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.42l8.7 8.7a2.43 2.43 0 0 0 3.42 0l6.58-6.58a2.43 2.43 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r="1.2" fill="currentColor"/>',
    ),
  },
  {
    id: 'maliyet',
    name: 'Maliyet',
    detail: 'Reçete, maliyet ve satış fiyatı',
    url: 'http://localhost:3737/',
    ping: 'http://localhost:3737/favicon.ico',
    start: 'Maaliyet Hesaplama klasöründeki BASLAT.bat ile açın.',
    icon: svg(
      '<rect width="16" height="20" x="4" y="2" rx="2"/><path d="M8 6h8"/><path d="M16 14v4"/><path d="M16 10h.01"/><path d="M12 10h.01"/><path d="M8 10h.01"/><path d="M12 14h.01"/><path d="M8 14h.01"/><path d="M12 18h.01"/><path d="M8 18h.01"/>',
    ),
  },
  {
    id: 'eticaret',
    name: 'E-Ticaret',
    detail: 'Site yönetimi: ürün, sipariş, kampanya',
    url: 'http://localhost:3000/admin',
    ping: 'http://localhost:3000/robots.txt',
    start: 'Remaks E-Ticaret klasöründeki Baslat.bat ile açın.',
    icon: svg(
      '<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/><path d="M22 7v3a2 2 0 0 1-2 2 2.7 2.7 0 0 1-2-1 2.7 2.7 0 0 1-4 0 2.7 2.7 0 0 1-4 0 2.7 2.7 0 0 1-4 0 2.7 2.7 0 0 1-2 1 2 2 0 0 1-2-2V7"/>',
    ),
  },
];

/** E-Ticaret sitesinin müşterinin gördüğü yüzü (menünün altındaki bağlantı). */
export const STORE_URL = 'http://localhost:3000/';

/** Panelin açıldığı sekmenin adı; aynı adlı sekme varsa yenisi açılmaz. */
export const tabName = (id: PanelId) => `remaks-${id}`;

/** Alt + 1..4 hangi panele gider? Başka tuş ya da bulunulan panel için null. */
export function shortcutTarget(
  e: { code: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
  current: PanelId,
): PanelInfo | null {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  const match = /^Digit([1-9])$/.exec(e.code);
  if (!match) return null;
  const panel = PANELS[Number(match[1]) - 1];
  return panel && panel.id !== current ? panel : null;
}

/**
 * Düğmenin altında sabit bir öğe varsa ne yapılacağı.
 * Ekranı büyük ölçüde kaplayan öğe (açık pencere, çekmece) düğmeyi gizler;
 * alt çubuk ya da bildirim ise düğmeyi üstüne kaldırır.
 */
export function placementFor(
  box: { top: number; width: number; height: number } | null,
  viewport: { width: number; height: number },
): { hidden: boolean; lift: number } {
  if (!box) return { hidden: false, lift: 0 };
  if (box.height > viewport.height * 0.5) return { hidden: true, lift: 0 };
  // Düğmenin alt kenarı (20 px boşluk) çubuğun 12 px üstünde kalsın.
  const lift = Math.ceil(viewport.height - box.top - 20 + 12);
  if (lift <= 0) return { hidden: false, lift: 0 };
  // Çubuk ekranın yarısından yükseğe çıkarsa düğmeyi göğe taşımak yerine gizle.
  if (lift > viewport.height * 0.5) return { hidden: true, lift: 0 };
  return { hidden: false, lift };
}

type Status = 'checking' | 'up' | 'down';

async function isUp(url: string): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    // no-cors: yanıtın içi okunmaz, yalnızca sunucunun cevap verip vermediğine bakılır. Çerez gönderilmez.
    await fetch(url, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: ctrl.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

const GOLD = '#d6b658';

const CSS = `
:host { all: initial; position: fixed; right: 20px; bottom: calc(20px + var(--lift, 0px)); z-index: 2147483000;
  font-family: "Fira Sans", "Segoe UI", system-ui, sans-serif; color: #f5f5f4; line-height: 1.4;
  transition: bottom 220ms cubic-bezier(.2,.8,.2,1), opacity 160ms ease; }
:host([data-hidden]) { opacity: 0; pointer-events: none; visibility: hidden; transition: opacity 120ms ease, visibility 0s 120ms; }
@media print { :host { display: none !important; } }
*, *::before, *::after { box-sizing: border-box; }
.wrap { position: relative; display: flex; flex-direction: column; align-items: flex-end; }

.fab { display: grid; place-items: center; width: 56px; height: 56px; padding: 0; border: 1px solid rgb(214 182 88 / 45%);
  border-radius: 18px; background: #141414; color: ${GOLD}; cursor: pointer;
  box-shadow: 0 10px 28px -8px rgb(0 0 0 / 55%), 0 2px 6px rgb(0 0 0 / 25%);
  transition: background-color 160ms ease, color 160ms ease, transform 160ms ease, border-radius 220ms ease; }
.fab:hover { transform: translateY(-2px); }
.fab:active { transform: scale(.96); }
.fab[aria-expanded="true"] { background: ${GOLD}; color: #141414; border-color: ${GOLD}; border-radius: 28px; }
.fab:focus-visible, a:focus-visible { outline: 3px solid ${GOLD}; outline-offset: 3px; }
.fab svg { width: 26px; height: 26px; }
.fab .on { fill: currentColor; }

.menu { position: absolute; right: 0; bottom: 68px; width: min(452px, calc(100vw - 40px)); padding: 14px;
  border: 1px solid #2c2a26; border-radius: 20px; background: #141414;
  box-shadow: 0 24px 60px -12px rgb(0 0 0 / 60%), 0 4px 14px rgb(0 0 0 / 30%);
  transform-origin: calc(100% - 28px) calc(100% + 40px); }
.menu[hidden] { display: none; }
.wrap[data-open] .menu { animation: pop 180ms cubic-bezier(.2,.8,.2,1); }
@keyframes pop { from { opacity: 0; transform: scale(.92) translateY(6px); } to { opacity: 1; transform: none; } }

.head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 2px 4px 12px; }
.title { font-size: 15px; font-weight: 600; color: #fafaf9; }
.hint { font-size: 12.5px; color: #a8a29e; }
kbd { font: inherit; font-size: 12px; padding: 1px 6px; border: 1px solid #3a3731; border-bottom-width: 2px; border-radius: 6px; color: #d6d3d1; background: #1c1b19; }

.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.tile { position: relative; display: grid; grid-template-columns: 36px 1fr; gap: 4px 12px; align-content: start;
  min-height: 112px; padding: 14px 14px 12px; border: 1px solid #2c2a26; border-radius: 14px; background: #1c1b19;
  color: inherit; text-decoration: none; cursor: pointer; transition: border-color 140ms ease, background-color 140ms ease; }
a.tile:hover { border-color: rgb(214 182 88 / 70%); background: #23211d; }
.tile[aria-current] { border-color: ${GOLD}; background: linear-gradient(160deg, rgb(214 182 88 / 16%), rgb(214 182 88 / 4%) 60%); cursor: default; }
.ico { grid-row: span 2; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 10px; background: #2a2823; color: ${GOLD}; }
.tile[aria-current] .ico { background: ${GOLD}; color: #141414; }
.ico svg { width: 20px; height: 20px; }
.name { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 16px; font-weight: 600; color: #fafaf9; }
.detail { font-size: 13px; color: #a8a29e; }
.state { grid-column: 1 / -1; display: flex; align-items: center; gap: 7px; margin-top: 8px; font-size: 13px; color: #d6d3d1; }
.dot { width: 8px; height: 8px; flex: none; border-radius: 50%; background: #78716c; }
.state[data-s="up"] .dot { background: #4ade80; box-shadow: 0 0 0 3px rgb(74 222 128 / 18%); }
.state[data-s="down"] { color: #fca5a5; }
.state[data-s="down"] .dot { background: #f87171; }
.state[data-s="here"] { color: ${GOLD}; }
.state[data-s="here"] .dot { background: ${GOLD}; }
.state[data-s="checking"] .dot { animation: blink 900ms ease-in-out infinite alternate; }
@keyframes blink { to { opacity: .3; } }
.start { grid-column: 1 / -1; font-size: 12.5px; color: #a8a29e; }

.foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 10px; padding: 10px 4px 0; border-top: 1px solid #2c2a26; }
.store { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; font-size: 13.5px; color: #e7e5e4; text-decoration: none; }
.store:hover { color: ${GOLD}; }
.store svg { width: 15px; height: 15px; }

@media (max-width: 520px) {
  :host { right: 14px; bottom: calc(14px + var(--lift, 0px)); }
  .menu { width: calc(100vw - 28px); }
  .grid { grid-template-columns: 1fr; }
  .tile { min-height: 0; }
  .hint { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  :host, .fab, .tile { transition: none; }
  .wrap[data-open] .menu, .state[data-s="checking"] .dot { animation: none; }
}
`;

/** Düğmenin simgesi: dört panelin küçük haritası; bulunulan panelin karesi dolu. */
function gridIcon(current: PanelId): string {
  const cells = PANELS.map((p, i) => {
    const x = i % 2 === 0 ? 3.5 : 13.5;
    const y = i < 2 ? 3.5 : 13.5;
    return `<rect x="${x}" y="${y}" width="7" height="7" rx="2"${p.id === current ? ' class="on"' : ''}/>`;
  }).join('');
  return svg(cells);
}

const EXTERNAL = svg('<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>');

const STATUS_TEXT: Record<Status, string> = { checking: 'Bakılıyor', up: 'Açık', down: 'Kapalı' };

/**
 * Düğmeyi sayfaya ekler; kaldıran işlevi döndürür (React'te useEffect dönüşü olarak kullanın).
 * Yalnızca giriş yapılmış ekranlarda çağırın.
 */
export function mountPanelSwitcher(current: PanelId): () => void {
  if (typeof document === 'undefined') return () => {};
  document.getElementById('remaks-panel-gecis')?.remove();

  // Bu sekme bu panelin sekmesidir: başka panelden buraya geçişte yeni sekme açılmaz.
  // Sekme adı sayfa değişse de kalır; aynı sekme başka bir panelden geldiyse adı düzeltilir.
  if (!window.name || PANELS.some((p) => window.name === tabName(p.id))) window.name = tabName(current);

  const host = document.createElement('div');
  host.id = 'remaks-panel-gecis';
  const root = host.attachShadow({ mode: 'open' });
  const others = PANELS.filter((p) => p.id !== current);
  const here = PANELS.find((p) => p.id === current);

  const tiles = PANELS.map((p, i) => {
    const key = `<kbd title="Alt + ${i + 1}">Alt ${i + 1}</kbd>`;
    if (p.id === current) {
      return `<div class="tile" aria-current="page"><span class="ico">${p.icon}</span>
        <span class="name">${p.name}</span><span class="detail">${p.detail}</span>
        <span class="state" data-s="here"><i class="dot"></i>Buradasınız</span></div>`;
    }
    return `<a class="tile" href="${p.url}" target="${tabName(p.id)}" data-id="${p.id}"><span class="ico">${p.icon}</span>
      <span class="name">${p.name}${key}</span><span class="detail">${p.detail}</span>
      <span class="state" data-s="checking" aria-live="polite"><i class="dot"></i><span class="st">${STATUS_TEXT.checking}</span></span>
      <span class="start" hidden>${p.start}</span></a>`;
  }).join('');

  root.innerHTML = `<style>${CSS}</style>
    <div class="wrap">
      <nav class="menu" id="menu" aria-label="Remaks panelleri" hidden>
        <div class="head"><span class="title">Remaks panelleri</span><span class="hint">Hızlı geçiş: <kbd>Alt</kbd> + <kbd>1-4</kbd></span></div>
        <div class="grid">${tiles}</div>
        <div class="foot"><a class="store" href="${STORE_URL}" target="remaks-magaza">${EXTERNAL}Mağaza sitesini aç</a></div>
      </nav>
      <button class="fab" type="button" aria-expanded="false" aria-controls="menu"
        aria-label="Remaks panelleri${here ? `, şu an ${here.name}` : ''}" title="Remaks panelleri">${gridIcon(current)}</button>
    </div>`;

  const wrap = root.querySelector<HTMLElement>('.wrap')!;
  const menu = root.querySelector<HTMLElement>('.menu')!;
  const fab = root.querySelector<HTMLButtonElement>('.fab')!;

  // --- Panel durumları ---
  let checkedAt = 0;
  const setStatus = (id: PanelId, status: Status) => {
    const tile = root.querySelector<HTMLElement>(`[data-id="${id}"]`);
    const state = tile?.querySelector<HTMLElement>('.state');
    if (!tile || !state) return;
    state.dataset.s = status;
    state.querySelector('.st')!.textContent = STATUS_TEXT[status];
    tile.querySelector<HTMLElement>('.start')!.hidden = status !== 'down';
  };
  const refresh = () => {
    if (Date.now() - checkedAt < 15_000) return;
    checkedAt = Date.now();
    for (const p of others) {
      setStatus(p.id, 'checking');
      void isUp(p.ping).then((up) => setStatus(p.id, up ? 'up' : 'down'));
    }
  };

  // --- Açma / kapama ---
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let openedAt = 0;
  const isOpen = () => !menu.hidden;
  const open = () => {
    clearTimeout(closeTimer);
    if (isOpen()) return;
    openedAt = Date.now();
    menu.hidden = false;
    wrap.dataset.open = '';
    fab.setAttribute('aria-expanded', 'true');
    refresh();
  };
  const close = () => {
    clearTimeout(closeTimer);
    if (!isOpen()) return;
    menu.hidden = true;
    delete wrap.dataset.open;
    fab.setAttribute('aria-expanded', 'false');
  };

  // Fare: üzerine gelince açılır, çıkınca kısa bir gecikmeyle kapanır (menüye geçerken kapanmasın).
  wrap.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') open(); });
  wrap.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(close, 280);
  });
  // Dokunmatik ve klavye: tıklayınca açılır/kapanır. Fareyle gelip hemen tıklayan kişi, üzerine gelince
  // açılan menüyü kapatmasın diye açıldıktan sonraki ilk yarım saniyedeki tıklama menüyü açık bırakır.
  fab.addEventListener('click', () => {
    if (!isOpen()) open();
    else if (Date.now() - openedAt > 500) close();
  });
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) {
      e.stopPropagation();
      close();
      fab.focus();
    }
  });
  wrap.addEventListener('focusout', (e) => {
    if (!e.relatedTarget || !root.contains(e.relatedTarget as Node)) close();
  });
  menu.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a')) close();
  });
  const onDocPointer = (e: PointerEvent) => {
    if (isOpen() && !e.composedPath().includes(host)) close();
  };
  const onKey = (e: KeyboardEvent) => {
    const target = shortcutTarget(e, current);
    if (!target) return;
    e.preventDefault();
    close();
    window.open(target.url, tabName(target.id));
  };

  // --- Alttaki sabit çubuklardan kaçma ---
  const scan = () => {
    if (document.hidden) return;
    const x = window.innerWidth - (window.innerWidth <= 520 ? 14 : 20) - 28;
    const y = window.innerHeight - 20 - 28;
    let box: { top: number; width: number; height: number } | null = null;
    const topmost = document.elementsFromPoint(x, y).find((el) => el !== host);
    for (let el: Element | null = topmost ?? null; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      const pos = getComputedStyle(el).position;
      if (pos === 'fixed' || pos === 'sticky') {
        const r = el.getBoundingClientRect();
        box = { top: r.top, width: r.width, height: r.height };
        break;
      }
    }
    const place = placementFor(box, { width: window.innerWidth, height: window.innerHeight });
    host.style.setProperty('--lift', `${place.lift}px`);
    if (place.hidden) {
      close();
      host.setAttribute('data-hidden', '');
    } else {
      host.removeAttribute('data-hidden');
    }
  };
  const scanTimer = setInterval(scan, 400);

  document.addEventListener('pointerdown', onDocPointer, true);
  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', scan);
  document.body.append(host);
  scan();

  return () => {
    clearInterval(scanTimer);
    clearTimeout(closeTimer);
    document.removeEventListener('pointerdown', onDocPointer, true);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', scan);
    host.remove();
  };
}
