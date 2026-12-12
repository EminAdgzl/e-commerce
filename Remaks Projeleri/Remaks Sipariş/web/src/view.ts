import type { BoardGroup, BoardLine } from '../../server/board.ts';
import type { Question } from '../../server/questions.ts';
import {
  baseMarketplace,
  MARKETPLACES,
  storeOf,
  URGENCY_RANK,
  type BaseMarketplace,
  type Marketplace,
  productionGroup,
  type PanelStatus,
  type ProductionGroup,
  type Store,
  type Urgency,
} from '../../server/domain.ts';

export type StatusFilter = 'hepsi' | 'onay' | 'islemde' | 'odeme' | 'tanimsiz';

export interface Filters {
  /** Seçili son tarihler; boşsa hepsi. Birden çok seçilebilir (ör. gecikmiş + bugün). */
  urgency: Urgency[];
  status: StatusFilter;
  marketplace: Marketplace | null;
  /** Stok kodu önekinden çıkan üretim grubu. */
  group: ProductionGroup | null;
  query: string;
  /** Aramanın yapılacağı alan. */
  searchField: SearchField;
}

export type SearchField = 'hepsi' | 'stok' | 'urun' | 'siparis' | 'musteri' | 'kargoKodu' | 'kargoFirma';

export const INITIAL_FILTERS: Filters = { urgency: [], status: 'hepsi', marketplace: null, group: null, query: '', searchField: 'hepsi' };

export const GROUP_LABEL: Record<ProductionGroup, string> = {
  DEMIRHANE: 'Demirhane',
  MODULER: 'Modüler',
  FASON: 'Fason',
  MOBLEN: 'Moblen',
  DIGER: 'Diğer',
};

export const MARKETPLACE_NAME: Record<Marketplace, string> = {
  trendyol: 'Trendyol Remaks',
  trendyol_modaks: 'Trendyol Modaks',
  hepsiburada: 'Hepsiburada Remaks',
  hepsiburada_modaks: 'Hepsiburada Modaks',
  hepsiburada_violet: 'Hepsiburada Violet',
  n11: 'n11 Remaks',
  n11_modaks: 'n11 Modaks',
  idefix: 'İdefix Remaks',
  idefix_modaks: 'İdefix Modaks',
  pazarama: 'Pazarama Remaks',
  pazarama_modaks: 'Pazarama Modaks',
  koctas: 'Koçtaş Remaks',
  koctas_modaks: 'Koçtaş Modaks',
  pttavm: 'PttAVM Remaks',
  pttavm_modaks: 'PttAVM Modaks',
};

export const BASE_NAME: Record<BaseMarketplace, string> = {
  trendyol: 'Trendyol',
  hepsiburada: 'Hepsiburada',
  n11: 'n11',
  idefix: 'İdefix',
  pazarama: 'Pazarama',
  koctas: 'Koçtaş',
  pttavm: 'PttAVM',
};

export const STORE_LABEL: Record<Store, string> = { remaks: 'Remaks', modaks: 'Modaks', violet: 'Violet' };

/** Mağazaların logosu aynı; yalnızca logo gösterilen dar sütunlarda bu ad ayırır. */
export const storeLabel = (marketplace: Marketplace): string => STORE_LABEL[storeOf(marketplace)];

export const URGENCY_LABEL: Record<Urgency, string> = {
  GECIKMIS: 'Gecikmiş',
  BUGUN: 'Bugün',
  YARIN: 'Yarın',
  SONRA: 'Sonra',
  TERMIN_YOK: 'Son tarih yok',
};

export const STATUS_LABEL: Record<PanelStatus, string> = {
  ONAY_BEKLIYOR: 'Onay bekliyor',
  ISLEMDE: 'İşlemde',
  ODEME_BEKLIYOR: 'Beklemede',
  KAPANDI: 'Kapandı',
  PASIF: 'Pasif',
  LISTE_DISI: 'Listeden çıktı',
  BILINMIYOR: 'Tanınmayan statü',
};

export const STATUS_FILTER_LABEL: Record<StatusFilter, string> = {
  hepsi: 'Tümü',
  onay: 'Onay bekliyor',
  islemde: 'İşlemde',
  odeme: 'Beklemede',
  tanimsiz: 'Tanınmayan',
};

const isActive = (status: PanelStatus) => status === 'ONAY_BEKLIYOR' || status === 'ISLEMDE';

function matchesStatus(status: PanelStatus, filter: StatusFilter): boolean {
  switch (filter) {
    // Beklemedekiler toplama listesine girmez; ayrı seçilerek görülür.
    case 'hepsi':
      return isActive(status) || status === 'BILINMIYOR';
    case 'onay':
      return status === 'ONAY_BEKLIYOR';
    case 'islemde':
      return status === 'ISLEMDE';
    case 'odeme':
      return status === 'ODEME_BEKLIYOR';
    case 'tanimsiz':
      return status === 'BILINMIYOR';
  }
}

const trLower = (value: string) => value.toLocaleLowerCase('tr');

export const STALE_QUESTION_MS = 30 * 86_400_000;

/**
 * 30 günden uzun süredir bekleyen ve son cevap tarihi olmayan ya da geçmiş soru. Canlı veride görüldü:
 * Pazarama 2025 başından kalma soruları hâlâ "bekliyor" listeliyor.
 */
export function isStaleWaiting(q: Question, now: number): boolean {
  return q.status === 'BEKLIYOR' && now - q.askedAt > STALE_QUESTION_MS && (q.answerDeadlineAt === null || q.answerDeadlineAt < now);
}

/** Stok kodu, ürün adı, soru ve cevap metninde arar. */
/**
 * Müşteri koduna göre sorular (en yeni önce). Kodu boş sorular (müşteri bilinmiyor) eşlenmez.
 * Sorunun kendisi dışındakiler "bu müşterinin diğer soruları"dır.
 */
export function questionsByCustomer(questions: Question[]): Map<string, Question[]> {
  const map = new Map<string, Question[]>();
  for (const q of questions) {
    if (!q.customerKey) continue;
    const list = map.get(q.customerKey);
    if (list) list.push(q);
    else map.set(q.customerKey, [q]);
  }
  for (const list of map.values()) list.sort((a, b) => b.askedAt - a.askedAt);
  return map;
}

export function otherQuestionsOf(byCustomer: Map<string, Question[]>, question: Question): Question[] {
  if (!question.customerKey) return [];
  return (byCustomer.get(question.customerKey) ?? []).filter((q) => q.marketplace !== question.marketplace || q.questionId !== question.questionId);
}

/** Ürün sayfası bilinmeyen sorularda pazaryerinin kendi araması (İdefix ve Koçtaş ürün numarası vermiyor; eski kayıtlar). */
const PRODUCT_SEARCH: Record<BaseMarketplace, string> = {
  trendyol: 'https://www.trendyol.com/sr?q=',
  hepsiburada: 'https://www.hepsiburada.com/ara?q=',
  n11: 'https://www.n11.com/arama?q=',
  idefix: 'https://www.idefix.com/arama?q=',
  pazarama: 'https://www.pazarama.com/arama?q=',
  koctas: 'https://www.koctas.com.tr/search?q=',
  pttavm: 'https://www.pttavm.com/arama?q=',
};

/** "Ürüne git" adresi: ürün sayfası (exact) ya da ürün adıyla pazaryeri araması; ikisi de yoksa null. */
export function productLink(question: Pick<Question, 'marketplace' | 'productUrl' | 'productName'>): { url: string; exact: boolean } | null {
  if (question.productUrl.startsWith('https://')) return { url: question.productUrl, exact: true };
  const name = question.productName.trim();
  if (!name) return null;
  return { url: PRODUCT_SEARCH[baseMarketplace(question.marketplace)] + encodeURIComponent(name), exact: false };
}

export function searchQuestions(questions: Question[], query: string): Question[] {
  const wanted = trLower(query.trim());
  if (!wanted) return questions;
  return questions.filter((q) =>
    [q.stockCode, q.productName, q.text, q.answerText ?? ''].some((value) => trLower(value).includes(wanted)),
  );
}

/** Sorusu olan pazaryerleri, en çok sorusu olan önce. Eşitlikte pazaryeri sırası korunur. */
export function questionMarketCounts(questions: Question[]): { base: BaseMarketplace; count: number }[] {
  const counts = new Map<BaseMarketplace, number>();
  for (const m of MARKETPLACES) {
    const count = questions.filter((q) => q.marketplace === m).length;
    counts.set(baseMarketplace(m), (counts.get(baseMarketplace(m)) ?? 0) + count);
  }
  return [...counts].map(([base, count]) => ({ base, count })).sort((a, b) => b.count - a.count);
}

/** Arama yalnızca seçilen alanda yapılır; "Tümü" hepsine bakar. */
export const SEARCH_FIELDS: { key: SearchField; label: string; placeholder: string }[] = [
  { key: 'hepsi', label: 'Tümü', placeholder: 'Stok kodu, ürün, sipariş, müşteri veya kargo ara' },
  { key: 'stok', label: 'Stok kodu', placeholder: 'Stok kodunda ara' },
  { key: 'urun', label: 'Ürün adı', placeholder: 'Ürün adında ara' },
  { key: 'siparis', label: 'Sipariş no', placeholder: 'Sipariş numarasında ara' },
  { key: 'musteri', label: 'Müşteri', placeholder: 'Müşteri adında ara' },
  { key: 'kargoKodu', label: 'Kargo kodu', placeholder: 'Kargo kodunda ara' },
  { key: 'kargoFirma', label: 'Kargo firması', placeholder: 'Kargo firmasında ara' },
];

/** Grup satırında görünen metin; kalem alanı seçiliyse grup düzeyinde eşleşme yapılmaz. */
function groupSearchText(group: BoardGroup, field: SearchField): string | null {
  if (field === 'hepsi') return `${group.sku} ${group.productName}`;
  if (field === 'stok') return group.sku;
  return field === 'urun' ? group.productName : null;
}

function lineSearchText(line: BoardLine, field: SearchField): string {
  switch (field) {
    case 'hepsi':
      return `${line.orderNumber} ${line.rawStockCode} ${line.productName} ${line.customerName} ${line.cargoCode} ${line.cargoCompany}`;
    case 'stok':
      return line.rawStockCode;
    case 'urun':
      return line.productName;
    case 'siparis':
      return line.orderNumber;
    case 'musteri':
      return line.customerName;
    case 'kargoKodu':
      return line.cargoCode;
    case 'kargoFirma':
      return line.cargoCompany;
  }
}

/**
 * Müşteri, kargo ve sipariş numarası yalnızca kalem satırında görünür; aramayla bulunan grup açık gelsin
 * diye kullanılır. Stok kodu ve ürün adı grup satırında zaten görünür.
 */
export function matchesLineDetail(group: BoardGroup, query: string, field: SearchField = 'hepsi'): boolean {
  const wanted = trLower(query.trim());
  if (wanted === '' || field === 'stok' || field === 'urun') return false;
  const text = (line: BoardLine) => (field === 'hepsi' ? `${line.customerName} ${line.cargoCode}` : lineSearchText(line, field));
  return group.lines.some((line) => trLower(text(line)).includes(wanted));
}

/** Filtre bir grubun kalemlerini daraltır; adetler kalan kalemlerden yeniden hesaplanır. */
export function applyFilters(groups: BoardGroup[], filters: Filters): BoardGroup[] {
  const query = trLower(filters.query.trim());
  const field = filters.searchField;
  const result: BoardGroup[] = [];

  for (const group of groups) {
    if (filters.group && productionGroup(group.sku) !== filters.group) continue;
    const groupText = groupSearchText(group, field);
    const groupMatches = !query || (groupText !== null && trLower(groupText).includes(query));
    const lines = group.lines.filter(
      (line) =>
        matchesStatus(line.panelStatus, filters.status) &&
        (!filters.marketplace || line.marketplace === filters.marketplace) &&
        (filters.urgency.length === 0 || (isActive(line.panelStatus) && filters.urgency.includes(line.urgency))) &&
        (groupMatches || trLower(lineSearchText(line, field)).includes(query)),
    );
    if (lines.length > 0) result.push(summarize(group, lines));
  }

  // Her zaman en çok adetli ürün üstte; eşitlikte daha acil olan öne geçer.
  return result.sort(
    (a, b) =>
      groupTotal(b) - groupTotal(a) ||
      URGENCY_RANK[a.worstUrgency] - URGENCY_RANK[b.worstUrgency] ||
      (a.nearestDeadline ?? Infinity) - (b.nearestDeadline ?? Infinity) ||
      a.sku.localeCompare(b.sku, 'tr'),
  );
}

/** Dışa aktarmada seçilen pazaryerlerinin kalemleri kalır; adetler yeniden hesaplanır, sıra korunur. */
export function restrictToMarketplaces(groups: BoardGroup[], markets: ReadonlySet<Marketplace>): BoardGroup[] {
  return groups.flatMap((group) => {
    const lines = group.lines.filter((line) => markets.has(line.marketplace));
    return lines.length > 0 ? [summarize(group, lines)] : [];
  });
}

function summarize(group: BoardGroup, lines: BoardLine[]): BoardGroup {
  const next: BoardGroup = {
    ...group,
    lines: [...lines].sort(
      (a, b) => b.quantity - a.quantity || (a.deadlineAt ?? Infinity) - (b.deadlineAt ?? Infinity),
    ),
    approvalQty: 0,
    processingQty: 0,
    otherQty: 0,
    qtyByMarketplace: {},
    worstUrgency: 'TERMIN_YOK',
    nearestDeadline: null,
  };
  for (const line of lines) {
    if (line.panelStatus === 'ONAY_BEKLIYOR') next.approvalQty += line.quantity;
    else if (line.panelStatus === 'ISLEMDE') next.processingQty += line.quantity;
    else next.otherQty += line.quantity;
    next.qtyByMarketplace[line.marketplace] = (next.qtyByMarketplace[line.marketplace] ?? 0) + line.quantity;
    if (!isActive(line.panelStatus)) continue;
    if (URGENCY_RANK[line.urgency] < URGENCY_RANK[next.worstUrgency]) next.worstUrgency = line.urgency;
    if (line.deadlineAt !== null && (next.nearestDeadline === null || line.deadlineAt < next.nearestDeadline)) {
      next.nearestDeadline = line.deadlineAt;
    }
  }
  return next;
}

export const groupTotal = (group: BoardGroup) => group.approvalQty + group.processingQty + group.otherQty;

/** Pazaryeri panelleri paket başına sayar; paketi olmayan kalemde sipariş numarası kullanılır. */
const orderKey = (line: BoardLine) => `${line.marketplace}|${line.packageId || line.orderNumber}`;

export const countOrders = (lines: BoardLine[]) => new Set(lines.map(orderKey)).size;
export const groupOrderCount = (group: BoardGroup) => countOrders(group.lines);

export function groupOrderNumbers(group: BoardGroup): string[] {
  return [...new Set(group.lines.map((line) => line.orderNumber))];
}

/** Son tarih düğmelerindeki sipariş sayıları; seçili son tarihten etkilenmez. */
export function urgencyOrderTotals(groups: BoardGroup[], filters: Filters): Record<Urgency, number> {
  const lines = applyFilters(groups, { ...filters, urgency: [] })
    .flatMap((group) => group.lines)
    .filter((line) => isActive(line.panelStatus));
  const count = (urgency: Urgency) => countOrders(lines.filter((line) => line.urgency === urgency));
  return {
    GECIKMIS: count('GECIKMIS'),
    BUGUN: count('BUGUN'),
    YARIN: count('YARIN'),
    SONRA: count('SONRA'),
    TERMIN_YOK: count('TERMIN_YOK'),
  };
}

/** Birden çok son tarihin birlikte seçildiği düğmedeki sipariş sayısı; bir sipariş iki kez sayılmaz. */
export function urgencySetOrders(groups: BoardGroup[], filters: Filters, urgencies: Urgency[]): number {
  return countOrders(applyFilters(groups, { ...filters, urgency: urgencies }).flatMap((group) => group.lines));
}

/** Gecikmiş ve bugün çıkması gerekenler: depoda her gün birlikte istenen seçim. */
export const DUE_NOW: Urgency[] = ['GECIKMIS', 'BUGUN'];

export const sameUrgencies = (a: Urgency[], b: Urgency[]): boolean => a.length === b.length && a.every((u) => b.includes(u));

/** Statü sekmelerindeki adetler; seçili statüden etkilenmez. */
export function statusTotals(groups: BoardGroup[], filters: Filters): Record<StatusFilter, number> {
  const count = (status: StatusFilter) =>
    applyFilters(groups, { ...filters, status }).reduce((sum, group) => sum + groupTotal(group), 0);
  return {
    hepsi: count('hepsi'),
    onay: count('onay'),
    islemde: count('islemde'),
    odeme: count('odeme'),
    tanimsiz: count('tanimsiz'),
  };
}

/**
 * Statü sekmelerindeki sipariş sayısı. Pazaryeri panelleriyle karşılaştırılabilsin diye
 * paket başına bir sayılır; paketi olmayan kalemlerde sipariş numarası kullanılır.
 */
export function orderTotals(groups: BoardGroup[], filters: Filters): Record<StatusFilter, number> {
  const count = (status: StatusFilter) =>
    countOrders(applyFilters(groups, { ...filters, status }).flatMap((group) => group.lines));
  return {
    hepsi: count('hepsi'),
    onay: count('onay'),
    islemde: count('islemde'),
    odeme: count('odeme'),
    tanimsiz: count('tanimsiz'),
  };
}

/** Pazaryeri düğmelerindeki ve üst menüdeki sayı: o mağazada toplanacak siparişler. */
export function marketplaceOrderTotals(groups: BoardGroup[]): Record<Marketplace, number> {
  const lines = groups.flatMap((group) => group.lines).filter((line) => isActive(line.panelStatus));
  return Object.fromEntries(
    MARKETPLACES.map((m) => [m, countOrders(lines.filter((line) => line.marketplace === m))]),
  ) as Record<Marketplace, number>;
}

export function describeFilters(filters: Filters): string {
  const parts = [`Pazaryeri: ${filters.marketplace ? MARKETPLACE_NAME[filters.marketplace] : 'Tümü'}`];
  parts.push(`Üretim grubu: ${filters.group ? GROUP_LABEL[filters.group] : 'Tümü'}`);
  parts.push(`Statü: ${STATUS_FILTER_LABEL[filters.status]}`);
  parts.push(`Son tarih: ${filters.urgency.length > 0 ? [...filters.urgency].sort((a, b) => URGENCY_RANK[a] - URGENCY_RANK[b]).map((u) => URGENCY_LABEL[u]).join(' + ') : 'Tümü'}`);
  if (filters.query.trim()) {
    const field = SEARCH_FIELDS.find((f) => f.key === filters.searchField)!;
    parts.push(filters.searchField === 'hepsi' ? `Arama: ${filters.query.trim()}` : `Arama (${field.label}): ${filters.query.trim()}`);
  }
  return parts.join(', ');
}

const TIME_ZONE = 'Europe/Istanbul';
const timeFormat = new Intl.DateTimeFormat('tr-TR', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('tr-TR', { timeZone: TIME_ZONE, day: 'numeric', month: 'short' });
const fullFormat = new Intl.DateTimeFormat('tr-TR', { timeZone: TIME_ZONE, dateStyle: 'long', timeStyle: 'short' });
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE });

export const formatTime = (ms: number) => timeFormat.format(ms);
export const formatFull = (ms: number) => fullFormat.format(ms);

export function formatDeadline(deadline: number | null, now: number): string {
  if (deadline === null) return 'Son tarih yok';
  const day = dayKey.format(deadline);
  if (day === dayKey.format(now)) return `Bugün ${timeFormat.format(deadline)}`;
  if (day === dayKey.format(now + 86_400_000)) return `Yarın ${timeFormat.format(deadline)}`;
  if (day === dayKey.format(now - 86_400_000)) return `Dün ${timeFormat.format(deadline)}`;
  return `${dateFormat.format(deadline)} ${timeFormat.format(deadline)}`;
}

const longDayFormat = new Intl.DateTimeFormat('tr-TR', { timeZone: TIME_ZONE, day: 'numeric', month: 'long', weekday: 'long' });

export type QuestionGroupTone = 'late' | 'today' | 'plain';

export interface QuestionGroup {
  key: string;
  label: string;
  tone: QuestionGroupTone;
  questions: Question[];
}

function dayLabel(ms: number, now: number): string {
  const day = dayKey.format(ms);
  if (day === dayKey.format(now)) return 'Bugün';
  if (day === dayKey.format(now + 86_400_000)) return 'Yarın';
  if (day === dayKey.format(now - 86_400_000)) return 'Dün';
  return longDayFormat.format(ms);
}

/**
 * Listeyi gelen sırayı bozmadan günlere ayırır. Cevap bekleyen soru son cevap gününe,
 * diğerleri sorulduğu güne göre gruplanır.
 */
export function groupQuestions(questions: Question[], now: number): QuestionGroup[] {
  const groups: QuestionGroup[] = [];
  const add = (key: string, label: string, tone: QuestionGroupTone, question: Question) => {
    const group = groups.find((g) => g.key === key);
    if (group) group.questions.push(question);
    else groups.push({ key, label, tone, questions: [question] });
  };
  for (const q of questions) {
    const deadline = q.answerDeadlineAt;
    if (q.status !== 'BEKLIYOR') add(`soru-${dayKey.format(q.askedAt)}`, dayLabel(q.askedAt, now), 'plain', q);
    else if (deadline === null) add('tarihsiz', 'Son tarih yok', 'plain', q);
    else if (deadline < now) add('gecmis', 'Süresi geçen', 'late', q);
    else add(`son-${dayKey.format(deadline)}`, dayLabel(deadline, now), dayKey.format(deadline) === dayKey.format(now) ? 'today' : 'plain', q);
  }
  return groups;
}

export function formatOverdue(deadline: number, now: number): string {
  const minutes = Math.floor((now - deadline) / 60_000);
  if (minutes < 60) return `${minutes} dakika geçti`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} saat geçti`;
  return `${Math.floor(hours / 24)} gün geçti`;
}

export function formatAgo(ms: number, now: number): string {
  const minutes = Math.floor((now - ms) / 60_000);
  if (minutes < 1) return 'az önce güncellendi';
  if (minutes < 60) return `${minutes} dk önce güncellendi`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} sa önce güncellendi`;
  return `${Math.floor(hours / 24)} gün önce güncellendi`;
}
