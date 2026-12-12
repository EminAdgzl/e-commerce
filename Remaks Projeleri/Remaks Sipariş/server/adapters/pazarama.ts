import type { Claim, ClaimReason, ClaimRules, ClaimStatus } from '../claims.ts';
import type { Adapter, FetchResult, NormalizedLine } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { productUrlOf, type Question, type QuestionStatus } from '../questions.ts';
import { cargoCode, isObject, istanbulParts, kurus, lineAmount, money, PAGE_DELAY_MS, parseDate, pause, positiveInt, text, type Json } from './common.ts';

const PAGE_SIZE = 100;
const MAX_PAGES = 2000;
const LOOKBACK_MS = 28 * 86_400_000;
const DAY_MS = 86_400_000;
/** Token bir saat geçerli; süresi dolmadan yenilenir. */
const TOKEN_LIFETIME_MS = 50 * 60_000;

/** Doküman: getRefund statüleri. 3 = satıcı reddetti, karar Pazarama ekibinde. */
const CLAIM_STATUSES: Record<string, ClaimStatus> = {
  '1': 'BEKLIYOR',
  '2': 'KABUL',
  '3': 'ITIRAZ',
  '4': 'KABUL',
  '5': 'RED',
  '6': 'KABUL',
  '7': 'IPTAL',
  '8': 'KABUL',
  '10': 'KABUL',
};
const CLAIM_PAGE_SIZE = 100;
const CLAIM_MAX_PAGES = 100;
/** Canlıda denendi: tarihsiz istek hata veriyor, bir yıllık aralık kabul ediliyor. */
const CLAIM_LOOKBACK_MS = 365 * DAY_MS;

/** Doküman: RefundRejectType değerleri; ret yalnızca bu kodla gider, açıklama alanı yok. */
export const PAZARAMA_REJECT_REASONS: ClaimReason[] = [
  'Gelen ürün bana ait değil',
  'Gelen ürün defolu / zarar görmüş',
  'Gelen ürün adedi eksik',
  'Gelen ürün yanlış',
  'Gelen ürün kullanılmış',
  'Gelen ürün sahte',
  'Gelen ürünün parçası / aksesuarı eksik',
  'Gönderdiğim ürün kusurlu değil',
  'Gönderdiğim ürün yanlış değil',
  'İade paketi boş geldi',
  'İade paketi elime ulaşmadı',
  'Diğer',
].map((label, i) => ({ id: String(i + 1), label, needsFile: false }));

export const PAZARAMA_CLAIM_RULES: ClaimRules = {
  descriptionMin: 0,
  descriptionMax: 0,
  files: null,
  notes: [
    'Pazarama retle yalnızca sebep kodunu alıyor; açıklama ve dosya gönderilemez.',
    'Reddedilen iadeyi Pazarama ekibi inceler; ek bilgi isterse talebi Pazarama panelinden yanıtlayın.',
    'İşlem yapılmazsa Pazarama iadeyi otomatik onaylar; süresi dokümanda yazmıyor.',
  ],
};

const TR_MONTHS = ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'];

/** Doküman örneği tarihi "6 Ekim 2021 14:53" biçiminde veriyor; ISO gelirse o da okunur. */
export function pazaramaDate(value: unknown): number | null {
  const raw = text(value);
  const m = /^(\d{1,2})\s+(\p{L}+)\s+(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/u.exec(raw);
  if (m) {
    const month = TR_MONTHS.indexOf(m[2]!.toLocaleLowerCase('tr'));
    if (month < 0) return null;
    const pad = (n: string | number) => String(n).padStart(2, '0');
    return parseDate(`${m[3]}-${pad(month + 1)}-${pad(m[1]!)}T${pad(m[4] ?? 0)}:${m[5] ?? '00'}:00`);
  }
  return parseDate(raw);
}

/** Pazarama iadesi tek satırdır; adet verilmez. Müşteri e-postası, telefonu ve adresi alınmaz. */
export function parsePazaramaRefund(raw: unknown): Claim | null {
  if (!isObject(raw)) return null;
  const refundId = text(raw.refundId);
  const orderNumber = text(raw.orderNumber);
  const rawStatus = text(raw.refundStatus);
  if (!refundId || !orderNumber || !rawStatus) return null;
  const status = CLAIM_STATUSES[rawStatus] ?? 'DIGER';
  return {
    marketplace: 'pazarama',
    claimId: refundId,
    itemId: refundId,
    orderNumber,
    stockCode: text(raw.productStockCode) || text(raw.productCode),
    productName: text(raw.productName),
    customerName: text(raw.customerName),
    quantity: 1,
    claimType: '',
    reason: text(raw.refundType),
    customerNote: text(raw.description),
    status,
    rawStatus: text(raw.refundStatusName) || rawStatus,
    claimDate: pazaramaDate(raw.refundDate),
    deadlineAt: null,
    images: [],
    cargoCompany: text(raw.shipmentCompanyName),
    cargoCode: cargoCode(raw.shipmentCode),
    cargoTrackingUrl: '',
    amountKurus: kurus(money(raw.refundAmount)),
    lastModifiedAt: null,
  };
}

export interface PazaramaConfig {
  clientId: string;
  clientSecret: string;
  baseUrl: string;
  tokenUrl: string;
}

export function parsePazaramaOrder(order: unknown): { lines: NormalizedLine[]; skipped: number } {
  if (!isObject(order) || !Array.isArray(order.items)) return { lines: [], skipped: 1 };
  const orderNumber = text(order.orderNumber);

  const lines: NormalizedLine[] = [];
  let skipped = 0;
  for (const item of order.items) {
    const lineId = isObject(item) ? text(item.orderItemId) : '';
    const quantity = isObject(item) ? positiveInt(item.quantity) : null;
    const status = isObject(item) ? text(item.orderItemStatus) : '';
    if (!isObject(item) || !orderNumber || !lineId || quantity === null || !status) {
      skipped++;
      continue;
    }
    const product: Json = isObject(item.product) ? item.product : {};
    lines.push({
      marketplace: 'pazarama',
      packageId: orderNumber,
      lineId,
      orderNumber,
      rawStockCode: text(product.stockCode),
      productName: text(product.name),
      customerName: text(order.customerName),
      cargoCompany: isObject(item.cargo) ? text(item.cargo.companyName) : '',
      cargoCode: isObject(item.cargo) ? cargoCode(item.cargo.trackingNumber) : '',
      quantity,
      // Canlı veriyle henüz doğrulanmadı: totalPrice kalem toplamı, yoksa satış fiyatı × adet.
      amountKurus: kurus(money(item.totalPrice)) ?? lineAmount(item.salePrice, quantity),
      rawStatus: status,
      deadlineAt: parseDate(item.estimatedShippingDate),
      extensionDeadlineAt: null,
      orderDate: parseDate(order.orderDate),
      sourceModifiedAt: null,
    });
  }
  return { lines, skipped };
}

/** Doküman: 0 cevap bekliyor, 1 cevaplandı, 2 onay bekliyor, 3 reddedildi. */
const QUESTION_STATUSES: Record<string, QuestionStatus> = { '0': 'BEKLIYOR', '1': 'CEVAPLANDI', '2': 'CEVAPLANDI', '3': 'KAPANDI' };
const QUESTION_PAGE_SIZE = 100;

/** Liste soru metnini vermez; metin detay servisinden gelir. Müşteri bilgisi alınmaz. Dokümanda cevap süresi yok. */
export function parsePazaramaQuestion(detail: unknown): Question | null {
  if (!isObject(detail)) return null;
  const questionId = text(detail.questionId);
  const body = text(detail.question);
  const status = QUESTION_STATUSES[text(detail.questionStatus)];
  const askedAt = parseDate(detail.questionDate);
  if (!questionId || !body || !status || askedAt === null) return null;
  return {
    marketplace: 'pazarama',
    questionId,
    stockCode: text(detail.barcode),
    productName: text(detail.productName),
    productUrl: productUrlOf.pazarama(text(detail.barcode)),
    customerRef: text(detail.userId),
    text: body,
    status,
    answerText: text(detail.answer) || text(detail.sellerAnswer) || text(detail.answerText) || null,
    askedAt,
    answerDeadlineAt: null,
    answeredAt: parseDate(detail.answerDate),
  };
}

export function createPazaramaAdapter(config: PazaramaConfig, http: HttpGet, delayMs: number = PAGE_DELAY_MS): Adapter {
  let cached: { key: string; token: string; expiresAt: number } | null = null;
  // Detay her soru için ayrı istek; durumu değişmeyen soru yeniden istenmez.
  const details = new Map<string, Question>();

  async function accessToken(): Promise<string> {
    const key = `${config.clientId}:${config.clientSecret}`;
    if (cached && cached.key === key && cached.expiresAt > Date.now()) return cached.token;

    let body: unknown;
    try {
      body = await http(
        config.tokenUrl,
        {
          Authorization: `Basic ${Buffer.from(key).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        { body: 'grant_type=client_credentials&scope=merchantgatewayapi.fullaccess' },
      );
    } catch (error) {
      if (error instanceof PermanentError) {
        throw new PermanentError('Pazarama API bilgilerini kabul etmedi. Client ID ve Client Secret değerlerini kontrol edin.');
      }
      throw error;
    }
    const data = isObject(body) && isObject(body.data) ? body.data : body;
    const token = isObject(data) ? text(data.accessToken) || text(data.access_token) : '';
    if (!token) throw new PermanentError('Pazarama token yanıtı beklenen biçimde değil');
    cached = { key, token, expiresAt: Date.now() + TOKEN_LIFETIME_MS };
    return token;
  }

  async function listPage(body: Record<string, unknown>): Promise<unknown[]> {
    const response = await http(
      `${config.baseUrl}/order/getOrdersForApi`,
      { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
      { body: JSON.stringify(body) },
    );
    if (!isObject(response) || !Array.isArray(response.data)) {
      throw new PermanentError('Pazarama yanıtında sipariş listesi yok; API biçimi değişmiş olabilir');
    }
    return response.data;
  }

  /** Pazarama hata durumunda da 200 döner; `success: false` işlem yapılmadı demektir. */
  async function postApi(path: string, body: unknown, once = false): Promise<unknown> {
    const response = await http(
      `${config.baseUrl}${path}`,
      { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
      { body: JSON.stringify(body), once },
    );
    if (isObject(response) && response.success === false) {
      const reason = text(response.userMessage) || text(response.message);
      const error = new PermanentError(`Pazarama ${path} isteği reddetti`);
      if (reason) error.detail = reason.slice(0, 300);
      throw error;
    }
    return response;
  }

  return {
    marketplace: 'pazarama',

    claimRules: PAZARAMA_CLAIM_RULES,

    async fetchClaims(nowMs) {
      const claims: Claim[] = [];
      let skipped = 0;
      for (let page = 1; page <= CLAIM_MAX_PAGES; page++) {
        const response = await postApi('/order/getRefund', {
          pageSize: CLAIM_PAGE_SIZE,
          pageNumber: page,
          requestStartDate: istanbulParts(nowMs - CLAIM_LOOKBACK_MS).date,
          requestEndDate: istanbulParts(nowMs + DAY_MS).date,
        });
        const data = isObject(response) && isObject(response.data) ? response.data : null;
        if (!data) throw new PermanentError('Pazarama iade yanıtı beklenen biçimde değil; API biçimi değişmiş olabilir');
        const list = Array.isArray(data.refundList) ? data.refundList : [];
        for (const raw of list) {
          const claim = parsePazaramaRefund(raw);
          if (claim) claims.push(claim);
          else skipped++;
        }
        const totalPages = isObject(data.responsePage) ? (positiveInt(data.responsePage.totalPages) ?? 0) : 0;
        await pause(delayMs);
        if (page >= totalPages || list.length < CLAIM_PAGE_SIZE) return { claims, skipped, openSnapshot: true };
      }
      throw new PermanentError(`Pazarama iade listesi ${CLAIM_MAX_PAGES} sayfayı aştı; veri eksik kalırdı`);
    },

    async claimReasons() {
      return PAZARAMA_REJECT_REASONS;
    },

    claimBlock(claim) {
      return claim.status === 'BEKLIYOR' ? null : 'Bu iade artık onay ya da ret beklemiyor.';
    },

    async approveClaim({ claimId }) {
      await postApi('/order/updateRefund', { refundId: claimId, status: 2 }, true);
    },

    async rejectClaim({ claimId, reasonId }) {
      await postApi('/order/updateRefund', { refundId: claimId, status: 3, RefundRejectType: Number(reasonId) }, true);
    },

    supportsHistory: true,
    isConfigured: () => Boolean(config.clientId && config.clientSecret),

    async testConnection(nowMs) {
      await listPage({
        pageSize: 1,
        pageNumber: 1,
        startDate: istanbulParts(nowMs - DAY_MS).date,
        endDate: istanbulParts(nowMs + DAY_MS).date,
      });
    },

    // Dokümanda cevap uzunluğu yok; diğer pazaryerlerindeki üst sınır kullanıldı.
    answerLimits: { min: 1, max: 2000 },

    async answerQuestion(questionId, answer) {
      const response = await http(
        `${config.baseUrl}/QuestionAnswer/sellerAnswer`,
        { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
        { body: JSON.stringify({ questionId, text: answer }), once: true, method: 'PUT' },
      );
      // Örnek başarılı yanıtta data false geliyor; sonucu success belirler.
      if (isObject(response) && response.success === false) throw new PermanentError('Pazarama cevabı kabul etmedi');
    },

    async fetchQuestions() {
      const questions: Question[] = [];
      const seen = new Set<string>();
      let skipped = 0;
      let total = 0;
      for (let pageIndex = 1; pageIndex <= MAX_PAGES; pageIndex++) {
        const params = new URLSearchParams({ pageIndex: String(pageIndex), pageSize: String(QUESTION_PAGE_SIZE) });
        const auth = { Authorization: `Bearer ${await accessToken()}` };
        const response = await http(`${config.baseUrl}/QuestionAnswer/getApprovalAnswersByMerchant?${params}`, auth);
        const data = isObject(response) ? response.data : null;
        if (!isObject(data) || !Array.isArray(data.approvalAnswersByMerchant)) {
          throw new PermanentError('Pazarama soru yanıtında liste yok; API biçimi değişmiş olabilir');
        }
        const paging = isObject(data.pageResponse) ? data.pageResponse : {};
        total = positiveInt(paging.totalCount) ?? 0;
        for (const row of data.approvalAnswersByMerchant) {
          const id = isObject(row) ? text(row.questionId) : '';
          if (!id || seen.has(id)) continue;
          seen.add(id);
          const key = `${id}|${isObject(row) ? text(row.questionStatus) : ''}`;
          let question = details.get(key);
          if (!question) {
            const detail = await http(`${config.baseUrl}/QuestionAnswer/getApprovalAnswerById?${new URLSearchParams({ questionId: id })}`, auth);
            question = parsePazaramaQuestion(isObject(detail) ? detail.data : null) ?? undefined;
            if (question) details.set(key, question);
            await pause(delayMs);
          }
          if (question) questions.push(question);
          else skipped++;
        }
        if (pageIndex >= (positiveInt(paging.totalPages) ?? 1)) break;
      }
      // Sayfa parametresi dikkate alınmazsa liste eksik kalır; o zaman bekleyen soru kapatılmaz.
      return { questions, skipped, waitingIsComplete: seen.size >= total };
    },

    async fetchLines(nowMs): Promise<FetchResult> {
      const lines: NormalizedLine[] = [];
      let skipped = 0;
      for (let pageNumber = 1; pageNumber <= MAX_PAGES; pageNumber++) {
        const orders = await listPage({
          pageSize: PAGE_SIZE,
          pageNumber,
          startDate: istanbulParts(nowMs - LOOKBACK_MS).date,
          // Bitiş günü sonuca dahil değil, bu yüzden yarının tarihi gönderilir.
          endDate: istanbulParts(nowMs + DAY_MS).date,
        });
        for (const order of orders) {
          const parsed = parsePazaramaOrder(order);
          lines.push(...parsed.lines);
          skipped += parsed.skipped;
        }
        if (orders.length < PAGE_SIZE) return { lines, skipped, isSnapshot: false };
        await pause(delayMs);
      }
      throw new PermanentError(`Pazarama için ${MAX_PAGES} sayfa sınırı aşıldı, veri eksik kalırdı`);
    },
  };
}
