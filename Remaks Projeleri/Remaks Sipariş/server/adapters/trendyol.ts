import type { Claim, ClaimReason, ClaimRules, ClaimStatus } from '../claims.ts';
import type { Adapter, FetchResult, NormalizedLine, QuestionFetchResult } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { parseLabelPayload, resolveLabels } from '../labels.ts';
import { trendyolSplitBody } from '../split.ts';
import { productUrlOf, type Question, type QuestionStatus } from '../questions.ts';
import {
  cargoCode,
  epochMs,
  fileContentType,
  fullName,
  isObject,
  lineAmount,
  lookbackWindows,
  multipartFiles,
  PAGE_DELAY_MS,
  pause,
  positiveInt,
  text,
  historyTime,
} from './common.ts';

const DEFAULT_BASE_URL = 'https://apigw.trendyol.com/integration/order/sellers';
const PAGE_SIZE = 200;
const MAX_RECORDS = 10_000;

const STATUSES = [
  'Created',
  'Picking',
  'Invoiced',
  'Awaiting',
  'Verified',
  'Shipped',
  'AtCollectionPoint',
  'Delivered',
  'UnDelivered',
  'Returned',
  'Cancelled',
  'UnSupplied',
  'UnPacked',
];

/** 5 dakikalık hızlı çekimde istenenler: toplanacak ve ödemesi beklenen paketler. */
const OPEN_STATUSES = ['Created', 'Picking', 'Invoiced', 'Awaiting', 'Verified'];

export interface TrendyolConfig {
  sellerId: string;
  apiKey: string;
  apiSecret: string;
  baseUrl?: string;
  deadlineShiftMs: number;
}

/**
 * Trendyol paketin orderDate alanını İstanbul saatini UTC'ymiş gibi yazarak veriyor: değer gerçek andan 3 saat ileride.
 * Canlı veriyle doğrulandı (2026-11-14): panel siparişi orderDate'ten 175-180 dakika önce görüyordu, sipariş saatleri
 * 00-02 arasında yoğunlaşıyordu. agreedDeliveryDate, iade ve soru tarihleri doğru geliyor; yalnızca bu alan düzeltilir.
 */
export const TRENDYOL_ORDER_DATE_SHIFT_MS = 3 * 3_600_000;

export function trendyolOrderDate(value: unknown): number | null {
  const ms = epochMs(value);
  return ms === null ? null : ms - TRENDYOL_ORDER_DATE_SHIFT_MS;
}

export function parseTrendyolPackage(pkg: unknown, deadlineShiftMs: number): { lines: NormalizedLine[]; skipped: number } {
  if (!isObject(pkg) || !Array.isArray(pkg.lines)) return { lines: [], skipped: 1 };
  const packageId = text(pkg.shipmentPackageId) || text(pkg.id);
  // Canlı veride görüldü: sipariş oluşurken birkaç saniye paket numarası 0 gelir. Kalem sonra gerçek
  // paket numarasıyla döner; bu kayıt yazılsaydı hiç güncellenmeden açık kalırdı.
  if (packageId === '0') return { lines: [], skipped: 0 };
  const orderNumber = text(pkg.orderNumber);
  const packageStatus = text(pkg.shipmentPackageStatus) || text(pkg.status);
  const deadline = epochMs(pkg.agreedDeliveryDate);
  const extensionEnd = pkg.agreedDeliveryDateExtendible === true ? epochMs(pkg.agreedDeliveryExtensionEndDate) : null;
  const customerName = fullName(pkg.customerFirstName, pkg.customerLastName);
  // Canlı veride görüldü (2026-12-02): packageHistories Shipped ve Delivered kayıtlarını doğru saatle veriyor (orderDate gibi kaymıyor).
  const shippedAt = historyTime(pkg.packageHistories, ['Shipped'], { statusKey: 'status', dateKey: 'createdDate', pick: 'first' });
  const deliveredAt = historyTime(pkg.packageHistories, ['Delivered'], { statusKey: 'status', dateKey: 'createdDate', pick: 'last' });

  const lines: NormalizedLine[] = [];
  let skipped = 0;
  for (const line of pkg.lines) {
    const quantity = isObject(line) ? positiveInt(line.quantity) : null;
    const lineId = isObject(line) ? text(line.lineId) || text(line.id) : '';
    // Satıcı panelindeki sekmeler paket bazlı sayıyor; paket statüsü öncelikli.
    const status = packageStatus || (isObject(line) ? text(line.orderLineItemStatusName) : '');
    if (!isObject(line) || !packageId || !orderNumber || !lineId || quantity === null || !status) {
      skipped++;
      continue;
    }
    lines.push({
      marketplace: 'trendyol',
      packageId,
      lineId,
      orderNumber,
      rawStockCode: text(line.stockCode),
      productName: text(line.productName),
      customerName,
      cargoCompany: text(pkg.cargoProviderName),
      // Satıcı panelindeki "Kargo Kodu". cargoSenderNumber kargo firmasının kendi takip numarasıdır.
      cargoCode: cargoCode(pkg.cargoTrackingNumber),
      quantity,
      // Canlı veride doğrulandı: lineUnitPrice indirimler düşülmüş birim fiyat; adetle çarpımı paket toplamını tutuyor.
      amountKurus: lineAmount(line.lineUnitPrice ?? line.price, quantity),
      rawStatus: status,
      deadlineAt: deadline === null ? null : deadline + deadlineShiftMs,
      extensionDeadlineAt: extensionEnd === null ? null : extensionEnd + deadlineShiftMs,
      orderDate: trendyolOrderDate(pkg.orderDate),
      sourceModifiedAt: epochMs(pkg.lastModifiedDate),
      shippedAt,
      deliveredAt,
    });
  }
  return { lines, skipped };
}

const QUESTION_STATUSES: Record<string, QuestionStatus> = {
  WAITING_FOR_ANSWER: 'BEKLIYOR',
  ANSWERED: 'CEVAPLANDI',
  REPORTED: 'KAPANDI',
  REJECTED: 'KAPANDI',
  UNANSWERED: 'KAPANDI',
};
const QUESTION_PAGE_SIZE = 50;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const ISTANBUL_OFFSET_MS = 3 * HOUR_MS;
const ANSWER_WORK_MS = 12 * HOUR_MS;
const WORK_START_HOUR = 8;
const WORK_END_HOUR = 20;

/**
 * Trendyol süreyi alan olarak vermiyor. Akademi: ürün soruları 12 saatte cevaplanır, hesap mesai saatleri
 * (08.00-20.00) üzerinden yapılır. Pazar sayılmaz. Cumartesi ve resmî tatiller için net kural bulunamadı;
 * cumartesi sayılıyor, tatiller bilinmiyor. Süre geçse de soru 3 iş günü içinde cevaplanabilir.
 */
export function answerDeadline(askedAt: number): number {
  let local = askedAt + ISTANBUL_OFFSET_MS;
  let remaining = ANSWER_WORK_MS;
  for (;;) {
    const dayStart = local - (local % DAY_MS);
    const workStart = dayStart + WORK_START_HOUR * HOUR_MS;
    const workEnd = dayStart + WORK_END_HOUR * HOUR_MS;
    if (new Date(dayStart).getUTCDay() !== 0 && local < workEnd) {
      const from = Math.max(local, workStart);
      if (remaining <= workEnd - from) return from + remaining - ISTANBUL_OFFSET_MS;
      remaining -= workEnd - from;
    }
    local = dayStart + DAY_MS;
  }
}

/** Müşteri adı ve numarası bilinçli olarak alınmaz. */
export function parseTrendyolQuestion(raw: unknown): Question | null {
  if (!isObject(raw)) return null;
  const questionId = text(raw.id);
  const body = text(raw.text);
  const status = QUESTION_STATUSES[text(raw.status)];
  const askedAt = epochMs(raw.creationDate);
  if (!questionId || !body || !status || askedAt === null) return null;
  const answer = isObject(raw.answer) ? raw.answer : null;
  return {
    marketplace: 'trendyol',
    questionId,
    stockCode: text(raw.productMainId),
    productName: text(raw.productName),
    productUrl: productUrlOf.trendyol(text(raw.webUrl)),
    customerRef: text(raw.customerId),
    text: body,
    status,
    answerText: answer ? text(answer.text) || null : null,
    askedAt,
    answerDeadlineAt: status === 'BEKLIYOR' ? answerDeadline(askedAt) : null,
    answeredAt: answer ? epochMs(answer.creationDate) : null,
  };
}

const CLAIM_STATUSES: Record<string, ClaimStatus> = {
  Created: 'YOLDA',
  WaitingInAction: 'BEKLIYOR',
  // Onaylanmış, dolandırıcılık kontrolünde ("Askıda İadeler").
  WaitingFraudCheck: 'KABUL',
  Unresolved: 'ITIRAZ',
  InAnalysis: 'ITIRAZ',
  Accepted: 'KABUL',
  Rejected: 'RED',
  Cancelled: 'IPTAL',
};
/** Tam çekimde tarihsiz istenen açık durumlar; ne kadar eski olursa olsun hepsi gelir. */
const OPEN_CLAIM_STATUSES = ['Created', 'WaitingInAction', 'Unresolved', 'InAnalysis', 'WaitingFraudCheck'];
/** Canlıda denendi: 200 kabul ediliyor, 1000 reddediliyor. */
const CLAIM_PAGE_SIZE = 200;
/** Tarih süzgeci son değişiklik tarihine göredir; 28 gün tek sorguda kabul ediliyor (canlıda denendi). */
const CLAIM_FULL_WINDOW_MS = 28 * DAY_MS;
/** Hızlı çekim yalnızca son değişenleri ister; 5 dakikalık döngü kaçırsa bile tam çekim saatte bir tamamlar. */
const CLAIM_QUICK_WINDOW_MS = 3 * HOUR_MS;
const CLAIM_MAX_PAGES = 200;
const REASONS_TTL_MS = 24 * HOUR_MS;
/** Doküman: bu sebeplerde dosya zorunlu değil; diğer bütün sebeplerde zorunlu. */
const NO_FILE_REASONS = new Set(['1651', '451', '2101']);

export const TRENDYOL_CLAIM_RULES: ClaimRules = {
  descriptionMin: 0,
  descriptionMax: 500,
  // Doküman dosya sayısı sınırı vermiyor; panel 5 ile sınırlar.
  files: { maxCount: 5, maxBytes: 5 * 1024 * 1024, extensions: ['jpg', 'jpeg', 'png', 'pdf', 'tif', 'tiff', 'doc', 'docx', 'mp4', 'mov'] },
  notes: [
    'Yalnızca ürün size ulaştıktan sonra ("Aksiyon bekliyor") onaylanabilir ya da reddedilebilir.',
    '48 saat içinde işlem yapılmazsa iade otomatik kabul edilir.',
    'Dosya 3 sebep dışında zorunlu: "İade paketi tarafıma teslim edilmedi", "Ürünü analize alacağım" ve "Sipariş sorusundan gelen değişim talebi".',
    '"İade paketi tarafıma teslim edilmedi" aksiyon beklemeye geçtikten sonraki ilk 24 saatte seçilemez.',
    'Dosya başına en fazla 5 MB: fotoğraf (jpg, png, tiff), belge (pdf, doc, docx), video (mp4, mov). Açıklama en fazla 500 karakter.',
  ],
};

/** Her iade kalemi (adet) ayrı satırdır; onay ve ret kalem kimliğiyle yapılır. */
export function parseTrendyolClaim(raw: unknown): { claims: Claim[]; skipped: number } {
  if (!isObject(raw) || !Array.isArray(raw.items)) return { claims: [], skipped: 1 };
  const claimId = text(raw.id) || text(raw.claimId);
  const orderNumber = text(raw.orderNumber);
  const claims: Claim[] = [];
  let skipped = 0;
  for (const item of raw.items) {
    const orderLine = isObject(item) && isObject(item.orderLine) ? item.orderLine : {};
    const claimItems = isObject(item) && Array.isArray(item.claimItems) ? item.claimItems : [];
    for (const ci of claimItems) {
      const itemId = isObject(ci) ? text(ci.id) : '';
      const rawStatus = isObject(ci) && isObject(ci.claimItemStatus) ? text(ci.claimItemStatus.name) : '';
      if (!isObject(ci) || !claimId || !orderNumber || !itemId || !rawStatus) {
        skipped++;
        continue;
      }
      const status = CLAIM_STATUSES[rawStatus] ?? 'DIGER';
      const reason = isObject(ci.customerClaimItemReason) ? text(ci.customerClaimItemReason.name) : '';
      claims.push({
        marketplace: 'trendyol',
        claimId,
        itemId,
        orderNumber,
        stockCode: text(orderLine.merchantSku) || text(orderLine.barcode),
        productName: text(orderLine.productName),
        customerName: fullName(raw.customerFirstName, raw.customerLastName),
        quantity: 1,
        claimType: '',
        reason: reason || (isObject(ci.trendyolClaimItemReason) ? text(ci.trendyolClaimItemReason.name) : ''),
        // Canlıda görüldü: müşteri yazmayınca not yerine 8 haneli bir kod (ör. "ba78c87a") geliyor.
        customerNote: /^[0-9a-f]{8}$/i.test(text(ci.customerNote)) ? '' : text(ci.customerNote),
        status,
        rawStatus,
        claimDate: epochMs(raw.claimDate),
        deadlineAt: status === 'BEKLIYOR' ? epochMs(ci.autoApproveDate) : null,
        // Trendyol müşterinin iade fotoğraflarını API'de vermiyor.
        images: [],
        cargoCompany: text(raw.cargoProviderName),
        cargoCode: cargoCode(raw.cargoTrackingNumber),
        cargoTrackingUrl: /^https?:\/\//.test(text(raw.cargoTrackingLink)) ? text(raw.cargoTrackingLink) : '',
        amountKurus: lineAmount(orderLine.price, 1),
        lastModifiedAt: epochMs(raw.lastModifiedDate),
      });
    }
  }
  return { claims, skipped };
}

/** Aynı kalem hem açık durum listesinde hem tarih listesinde gelebilir; en son değişen kalır. */
function newestClaims(claims: Claim[]): Claim[] {
  const byId = new Map<string, Claim>();
  for (const c of claims) {
    const current = byId.get(c.itemId);
    if (!current || (c.lastModifiedAt ?? 0) >= (current.lastModifiedAt ?? 0)) byId.set(c.itemId, c);
  }
  return [...byId.values()];
}

/**
 * Picking bildirimi gövdesi. lineId Trendyol'da long; sayı olarak yazılır (metin değil). Numara JavaScript'in
 * güvenli tamsayı sınırını aşabileceği için JSON elle kurulur; yalnızca rakamdan oluşan numara kabul edilir.
 */
export function trendyolPickingBody(lines: Array<{ lineId: string; quantity: number }>): string {
  if (lines.length === 0 || !lines.every((l) => /^\d{1,19}$/.test(l.lineId) && Number.isInteger(l.quantity) && l.quantity > 0)) {
    throw new PermanentError('Paketin kalem bilgisi geçersiz; Trendyol\'a gönderilmedi');
  }
  return `{"lines":[${lines.map((l) => `{"lineId":${l.lineId},"quantity":${l.quantity}}`).join(',')}],"params":{},"status":"Picking"}`;
}

export function createTrendyolAdapter(config: TrendyolConfig, http: HttpGet, delayMs: number = PAGE_DELAY_MS): Adapter {
  const headers = () => ({
    Authorization: `Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64')}`,
    'User-Agent': `${config.sellerId} - SelfIntegration`,
  });
  const ordersUrl = () => `${config.baseUrl ?? DEFAULT_BASE_URL}/${encodeURIComponent(config.sellerId)}/v2/orders`;
  const questionsUrl = () =>
    `${(config.baseUrl ?? DEFAULT_BASE_URL).replace('/order/', '/qna/')}/${encodeURIComponent(config.sellerId)}/questions`;
  const claimsUrl = () => `${config.baseUrl ?? DEFAULT_BASE_URL}/${encodeURIComponent(config.sellerId)}/claims`;
  let reasonsCache: { at: number; reasons: ClaimReason[] } | null = null;

  async function readClaims(params: Record<string, string>, out: Claim[]): Promise<number> {
    let skipped = 0;
    for (let page = 0; page < CLAIM_MAX_PAGES; page++) {
      const query = new URLSearchParams({ ...params, size: String(CLAIM_PAGE_SIZE), page: String(page) });
      const body = await http(`${claimsUrl()}?${query}`, headers());
      if (!isObject(body)) throw new PermanentError('Trendyol iade yanıtı beklenen biçimde değil; API biçimi değişmiş olabilir');
      // Canlıda görüldü: kayıt yokken content alanı hiç gelmez.
      const content = Array.isArray(body.content) ? body.content : [];
      for (const raw of content) {
        const parsed = parseTrendyolClaim(raw);
        out.push(...parsed.claims);
        skipped += parsed.skipped;
      }
      const totalPages = positiveInt(body.totalPages) ?? 0;
      await pause(delayMs);
      if (page + 1 >= totalPages) return skipped;
    }
    throw new PermanentError(`Trendyol iade listesi ${CLAIM_MAX_PAGES} sayfayı aştı; veri eksik kalırdı`);
  }

  return {
    async fetchQuestions(nowMs, options): Promise<QuestionFetchResult> {
      const questions: Question[] = [];
      let skipped = 0;
      // Hızlı çekimde yalnızca bekleyenler; cevaplananlar saatlik tam çekimde gelir.
      const statuses = options?.openOnly ? ['WAITING_FOR_ANSWER'] : Object.keys(QUESTION_STATUSES);

      for (const status of statuses) {
        for (const window of lookbackWindows(nowMs)) {
          let page = 0;
          let totalPages = 1;
          while (page < totalPages) {
            const params = new URLSearchParams({
              supplierId: config.sellerId,
              status,
              startDate: String(window.start),
              endDate: String(window.end),
              page: String(page),
              size: String(QUESTION_PAGE_SIZE),
              orderByField: 'CreatedDate',
              orderByDirection: 'DESC',
            });
            const body = await http(`${questionsUrl()}/filter?${params}`, headers());
            if (!isObject(body) || !Array.isArray(body.content)) {
              throw new PermanentError('Trendyol soru yanıtında content listesi yok; API biçimi değişmiş olabilir');
            }
            if (typeof body.totalElements === 'number' && body.totalElements > MAX_RECORDS) {
              throw new PermanentError(
                `Trendyol ${status} için ${body.totalElements} soru döndürdü; ${MAX_RECORDS} sınırı aşıldığı için veri eksik kalırdı`,
              );
            }
            for (const raw of body.content) {
              const question = parseTrendyolQuestion(raw);
              if (question) questions.push(question);
              else skipped++;
            }
            totalPages = positiveInt(body.totalPages) ?? 0;
            page++;
            await pause(delayMs);
          }
        }
      }
      // Bekleyen listesi her iki çekimde de son 28 günün tamamıdır: listede olmayan bekleyen soru artık
      // cevaplanmış ya da kapanmıştır. Cevabı saatlik tam çekimde yazılır.
      return { questions, skipped, waitingIsComplete: true };
    },

    answerLimits: { min: 10, max: 2000 },

    async answerQuestion(questionId, answer) {
      await http(
        `${questionsUrl()}/${encodeURIComponent(questionId)}/answers`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify({ text: answer }), once: true },
      );
    },

    marketplace: 'trendyol',
    supportsHistory: true,
    isConfigured: () => Boolean(config.sellerId && config.apiKey && config.apiSecret),

    async testConnection() {
      const body = await http(`${ordersUrl()}?${new URLSearchParams({ status: 'Created', page: '0', size: '1' })}`, headers());
      if (!isObject(body) || !Array.isArray(body.content)) {
        throw new PermanentError('Trendyol beklenmeyen bir yanıt döndürdü');
      }
    },

    supportsOpenOnly: true,

    claimRules: TRENDYOL_CLAIM_RULES,

    async fetchClaims(nowMs, options) {
      const claims: Claim[] = [];
      let skipped = 0;
      const end = String(nowMs + 5 * 60_000);
      if (options?.openOnly) {
        skipped += await readClaims({ startDate: String(nowMs - CLAIM_QUICK_WINDOW_MS), endDate: end }, claims);
        return { claims: newestClaims(claims), skipped, openSnapshot: false };
      }
      for (const status of OPEN_CLAIM_STATUSES) skipped += await readClaims({ claimItemStatus: status }, claims);
      skipped += await readClaims({ startDate: String(nowMs - CLAIM_FULL_WINDOW_MS), endDate: end }, claims);
      return { claims: newestClaims(claims), skipped, openSnapshot: true };
    },

    async claimReasons() {
      if (reasonsCache && Date.now() - reasonsCache.at < REASONS_TTL_MS) return reasonsCache.reasons;
      const body = await http(`${(config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/sellers$/, '')}/claim-issue-reasons`, headers());
      if (!Array.isArray(body)) throw new PermanentError('Trendyol ret sebepleri alınamadı');
      const reasons = body
        .filter(isObject)
        .map((r) => ({ id: text(r.id), label: text(r.name), needsFile: !NO_FILE_REASONS.has(text(r.id)) }))
        .filter((r) => r.id && r.label);
      reasonsCache = { at: Date.now(), reasons };
      return reasons;
    },

    claimBlock(claim) {
      return claim.rawStatus === 'WaitingInAction' ? null : 'Trendyol yalnızca ürün size ulaşınca ("Aksiyon bekliyor") onay ve ret kabul ediyor.';
    },

    async approveClaim({ claimId, itemIds }) {
      await http(
        `${claimsUrl()}/${encodeURIComponent(claimId)}/items/approve`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify({ claimLineItemIdList: itemIds, params: {} }), once: true, method: 'PUT' },
      );
    },

    async rejectClaim({ claimId, itemIds, reasonId, description, files }) {
      const query = new URLSearchParams({ claimIssueReasonId: reasonId, claimItemIdList: itemIds.join(','), description });
      const form = multipartFiles(
        'files',
        files.map((f) => ({ name: f.name, data: f.data, contentType: fileContentType(f.name) })),
      );
      await http(
        `${claimsUrl()}/${encodeURIComponent(claimId)}/issue?${query}`,
        { ...headers(), 'Content-Type': form.contentType },
        { body: form.body, once: true },
      );
    },

    async splitPackage(packageId, plan) {
      // Barkod bazlı bölme: her yeni paket için kalem ve adet; listede olmayanlar Trendyol'da ayrı pakette kalır.
      await http(
        `${config.baseUrl ?? DEFAULT_BASE_URL}/${encodeURIComponent(config.sellerId)}/shipment-packages/${encodeURIComponent(packageId)}/split-packages`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify(trendyolSplitBody(plan)), once: true },
      );
    },

    async fetchLabel({ cargoCode, boxes }) {
      // Ortak etiket (TEX ve Aras, Trendyol öder modeli): önce oluşturma isteği (POST, yalnızca ZPL), sonra okuma (GET).
      // Daha önce oluşturulmuşsa okuma doğrudan verir; tekrar oluşturma istenmez.
      const url = `${(config.baseUrl ?? DEFAULT_BASE_URL).replace('/order/', '/')}/${encodeURIComponent(config.sellerId)}/common-label/${encodeURIComponent(cargoCode)}`;
      const read = async () => resolveLabels(parseLabelPayload(await http(url, headers(), { body: '', method: 'GET', detail: true })));
      try {
        const existing = await read();
        if (existing.length > 0) return { files: existing, note: null };
      } catch (error) {
        // Etiket henüz yoksa okuma 400/404 döner; yetki hatası ve diğerleri olduğu gibi gösterilir.
        if (!(error instanceof PermanentError) || !/\((400|404)\)/.test(error.message)) throw error;
      }
      await http(url, { ...headers(), 'Content-Type': 'application/json' }, { body: JSON.stringify({ format: 'ZPL', boxQuantity: boxes }), once: true });
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        await pause(delayMs === 0 ? 0 : 1_500);
        try {
          const created = await read();
          if (created.length > 0) return { files: created, note: null };
        } catch (error) {
          lastError = error;
        }
      }
      if (lastError) throw lastError;
      throw new PermanentError('Trendyol etiketi oluşturdu ama henüz vermedi; birkaç saniye sonra tekrar deneyin');
    },

    async markPicking(packageId, lines) {
      // Paket Statü Bildirimi (updatePackage): Picking; Trendyol panelinde "Sipariş İşleme Alınmıştır" görünür.
      await http(
        `${config.baseUrl ?? DEFAULT_BASE_URL}/${encodeURIComponent(config.sellerId)}/shipment-packages/${encodeURIComponent(packageId)}`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: trendyolPickingBody(lines), once: true, method: 'PUT' },
      );
    },

    async changeCargo(packageId, provider) {
      // Trendyol: aynı paket 5 dakikada bir değiştirilebilir; sonuç sipariş listesinden kontrol edilir.
      await http(
        `${config.baseUrl ?? DEFAULT_BASE_URL}/${encodeURIComponent(config.sellerId)}/shipment-packages/${encodeURIComponent(packageId)}/cargo-providers`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify({ cargoProvider: provider }), once: true, method: 'PUT' },
      );
    },

    async fetchLines(nowMs, options): Promise<FetchResult> {
      const lines: NormalizedLine[] = [];
      let skipped = 0;
      const openOnly = options?.openOnly === true;

      for (const status of openOnly ? OPEN_STATUSES : STATUSES) {
        for (const window of lookbackWindows(nowMs)) {
          let page = 0;
          let totalPages = 1;
          while (page < totalPages) {
            const params = new URLSearchParams({
              status,
              startDate: String(window.start),
              endDate: String(window.end),
              page: String(page),
              size: String(PAGE_SIZE),
              orderByField: 'PackageLastModifiedDate',
              orderByDirection: 'DESC',
            });
            const body = await http(`${ordersUrl()}?${params}`, headers());
            if (!isObject(body) || !Array.isArray(body.content)) {
              throw new PermanentError('Trendyol yanıtında content listesi yok; API biçimi değişmiş olabilir');
            }
            if (typeof body.totalElements === 'number' && body.totalElements > MAX_RECORDS) {
              throw new PermanentError(
                `Trendyol ${status} için ${body.totalElements} kayıt döndürdü; ${MAX_RECORDS} sınırı aşıldığı için veri eksik kalırdı`,
              );
            }
            for (const pkg of body.content) {
              const parsed = parseTrendyolPackage(pkg, config.deadlineShiftMs);
              lines.push(...parsed.lines);
              skipped += parsed.skipped;
            }
            totalPages = positiveInt(body.totalPages) ?? 0;
            page++;
            await pause(delayMs);
          }
        }
      }
      return { lines, skipped, isSnapshot: openOnly };
    },
  };
}
