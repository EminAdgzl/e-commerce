import type { Claim, ClaimReason, ClaimRules, ClaimStatus } from '../claims.ts';
import type { Adapter, FetchResult, NormalizedLine } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { idefixSplitBody } from '../split.ts';
import type { Question } from '../questions.ts';
import { cargoCode, historyTime, isObject, istanbulParts, kurus, lookbackWindows, money, PAGE_DELAY_MS, parseDate, pause, positiveInt, text } from './common.ts';

const QUESTION_PAGE_SIZE = 50;
const PAGE_SIZE = 100;
const MAX_PAGES = 2000;
const LOOKBACK_MS = 28 * 86_400_000;

const CLAIM_STATUSES: Record<string, ClaimStatus> = {
  ready: 'YOLDA',
  in_cargo: 'YOLDA',
  waiting_vendor_approve: 'BEKLIYOR',
  vendor_decline_request: 'ITIRAZ',
  approved: 'KABUL',
  decline: 'RED',
  cancel: 'IPTAL',
};
const CLAIM_PAGE_SIZE = 50;
const CLAIM_MAX_PAGES = 200;
/** Hızlı çekim son değişenleri ister (canlıda denendi: lastUpdatedAt süzgeci çalışıyor). */
const CLAIM_QUICK_WINDOW_MS = 3 * 3_600_000;

export const IDEFIX_CLAIM_RULES: ClaimRules = {
  descriptionMin: 0,
  descriptionMax: 500,
  // Ret görseli yalnızca adres listesi olarak tanımlı; panel yerel çalıştığı için gönderilmez.
  files: null,
  notes: [
    'Yalnızca ürün deponuza ulaştığında ("Satıcı onayı bekliyor") onaylanabilir ya da reddedilebilir.',
    'Otomatik onay tarihi her iadede yazar; o tarihe kadar işlem yapılmazsa İdefix iadeyi onaylar.',
    'Ret talebini İdefix inceler. İdefix fotoğrafı dosya olarak kabul etmiyor; eklemek için talebi İdefix panelinden reddedin.',
  ],
};

const imageUrl = (value: unknown): string => {
  const url = typeof value === 'string' ? value : isObject(value) ? text(value.src) || text(value.url) || text(value.path) : '';
  return /^https:\/\//.test(url) ? url : '';
};

/** Her iade kalemi ayrı satırdır; onay ve ret kalem kimliğiyle yapılır. */
export function parseIdefixClaim(raw: unknown): { claims: Claim[]; skipped: number } {
  if (!isObject(raw) || !Array.isArray(raw.items)) return { claims: [], skipped: 1 };
  const claimId = text(raw.id);
  const claims: Claim[] = [];
  let skipped = 0;
  for (const item of raw.items) {
    const itemId = isObject(item) ? text(item.id) : '';
    const rawStatus = isObject(item) ? text(item.state) : '';
    const orderNumber = (isObject(item) ? text(item.orderNumber) : '') || text(raw.orderNumber);
    if (!isObject(item) || !claimId || !itemId || !rawStatus || !orderNumber) {
      skipped++;
      continue;
    }
    const status = CLAIM_STATUSES[rawStatus] ?? 'DIGER';
    claims.push({
      marketplace: 'idefix',
      claimId,
      itemId,
      orderNumber,
      stockCode: text(item.merchantSku) || text(item.productCode) || text(item.barcode),
      productName: text(item.productName),
      customerName: text(raw.customerName),
      quantity: 1,
      claimType: '',
      reason: text(item.customerReason),
      customerNote: text(item.customerNote),
      status,
      rawStatus,
      claimDate: parseDate(raw.createdAt),
      deadlineAt: status === 'BEKLIYOR' ? parseDate(item.autoApproveDate) : null,
      images: (Array.isArray(item.claimImages) ? item.claimImages : []).map(imageUrl).filter(Boolean),
      cargoCompany: text(raw.cargoCompanyName),
      cargoCode: cargoCode(raw.cargoTrackingNumber),
      cargoTrackingUrl: /^https?:\/\//.test(text(raw.cargoTrackingUrl)) ? text(raw.cargoTrackingUrl) : '',
      amountKurus: kurus(money(item.discountedTotalPrice ?? item.totalPrice)),
      lastModifiedAt: parseDate(item.stateUpdatedAt),
    });
  }
  return { claims, skipped };
}

export interface IdefixConfig {
  vendorId: string;
  apiKey: string;
  apiSecret: string;
  baseUrl: string;
}

const queryDate = (ms: number) => {
  const { date, time } = istanbulParts(ms);
  return `${date.replaceAll('-', '/')} ${time}`;
};

/** Bölünen gönderi: İdefix kalem listesi olmadan döndürür (canlıda görüldü, 2026-11-16); eksik bilgi değildir. */
export const IDEFIX_SPLIT_STATUS = 'shipment_split';

export function parseIdefixShipment(shipment: unknown): { lines: NormalizedLine[]; skipped: number; closed?: { packageId: string; rawStatus: string } } {
  if (isObject(shipment) && text(shipment.status) === IDEFIX_SPLIT_STATUS && text(shipment.id)) {
    return { lines: [], skipped: 0, closed: { packageId: text(shipment.id), rawStatus: IDEFIX_SPLIT_STATUS } };
  }
  if (!isObject(shipment) || !Array.isArray(shipment.items)) return { lines: [], skipped: 1 };
  const packageId = text(shipment.id);
  const orderNumber = text(shipment.orderNumber);
  const status = text(shipment.status);
  // Canlı veride görüldü (2026-12-02): histories[].state ve createdAt (saat dilimli).
  const shippedAt = historyTime(shipment.histories, ['shipment_in_cargo'], { statusKey: 'state', dateKey: 'createdAt', pick: 'first' });
  const deliveredAt = historyTime(shipment.histories, ['shipment_delivered'], { statusKey: 'state', dateKey: 'createdAt', pick: 'last' });

  const lines: NormalizedLine[] = [];
  let skipped = 0;
  for (const item of shipment.items) {
    const lineId = isObject(item) ? text(item.id) : '';
    if (!isObject(item) || !packageId || !orderNumber || !lineId || !status) {
      skipped++;
      continue;
    }
    lines.push({
      marketplace: 'idefix',
      packageId,
      lineId,
      orderNumber,
      rawStockCode: text(item.merchantSku) || text(item.barcode),
      productName: text(item.productName),
      customerName: text(shipment.customerContactName),
      cargoCompany: text(shipment.cargoCompany),
      // cargoKey baştan atanır; cargoTrackingNumber kargo firması aldıktan sonra dolar.
      cargoCode: cargoCode(shipment.cargoKey) || cargoCode(shipment.cargoTrackingNumber),
      // Doküman örneğinde adet alanı yok, her satırın kendi kimliği var: satır bir adet sayılır.
      quantity: positiveInt(item.quantity) ?? 1,
      // Canlı veride görüldü: discountedTotalPrice kalemin indirimli tutarı, price indirimsiz.
      amountKurus: kurus(money(item.discountedTotalPrice) ?? money(item.price)),
      rawStatus: status,
      deadlineAt: parseDate(item.lastShipmentDate),
      extensionDeadlineAt: null,
      orderDate: parseDate(shipment.orderDate),
      sourceModifiedAt: parseDate(shipment.updatedAt),
      shippedAt,
      deliveredAt,
    });
  }
  return { lines, skipped };
}

/** Doküman statü alanı vermiyor; durum cevap ve arşiv bilgisinden çıkarılır. Müşteri adı alınmaz. */
export function parseIdefixQuestion(raw: unknown): Question | null {
  if (!isObject(raw)) return null;
  const questionId = text(raw.id);
  const body = text(raw.question);
  const askedAt = parseDate(raw.createdAt);
  if (!questionId || !body || askedAt === null) return null;
  const answers = Array.isArray(raw.productQuestionAnswer) ? raw.productQuestionAnswer : [];
  const answer = answers.find((a: unknown) => isObject(a) && text(a.answerBody)) as Record<string, unknown> | undefined;
  const product = isObject(raw.product) ? text(raw.product.name) || text(raw.product.title) : text(raw.product);
  return {
    marketplace: 'idefix',
    questionId,
    stockCode: text(raw.vendorStockCode) || text(raw.barcode),
    productName: product,
    // Ürün numarası gelmiyor; ekran ürün adıyla İdefix araması açar.
    productUrl: '',
    customerRef: text(raw.customerId),
    text: body,
    status: answer ? 'CEVAPLANDI' : raw.isArchived === true ? 'KAPANDI' : 'BEKLIYOR',
    answerText: answer ? text(answer.answerBody) : null,
    askedAt,
    // Dokümanda cevap süresi yok.
    answerDeadlineAt: null,
    answeredAt: null,
  };
}

export function createIdefixAdapter(config: IdefixConfig, http: HttpGet, delayMs: number = PAGE_DELAY_MS): Adapter {
  const headers = () => ({
    'X-API-KEY': Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64'),
  });
  const listUrl = () => `${config.baseUrl}/oms/${encodeURIComponent(config.vendorId)}/list`;
  const itemsOf = (body: unknown): unknown[] => {
    if (!isObject(body) || !Array.isArray(body.items)) {
      throw new PermanentError('İdefix yanıtında liste yok; API biçimi değişmiş olabilir');
    }
    return body.items;
  };

  const claimUrl = (path: string) => `${config.baseUrl}/oms/${encodeURIComponent(config.vendorId)}${path}`;
  const omsUrl = claimUrl;
  let reasonsCache: ClaimReason[] | null = null;

  return {
    marketplace: 'idefix',

    claimRules: IDEFIX_CLAIM_RULES,

    async fetchClaims(nowMs, options) {
      const claims: Claim[] = [];
      let skipped = 0;
      for (let page = 1; page <= CLAIM_MAX_PAGES; page++) {
        const params = new URLSearchParams({ page: String(page), limit: String(CLAIM_PAGE_SIZE) });
        if (options?.openOnly) params.set('lastUpdatedAt', queryDate(nowMs - CLAIM_QUICK_WINDOW_MS));
        const body = await http(`${claimUrl('/claim-list')}?${params}`, headers());
        for (const raw of itemsOf(body)) {
          const parsed = parseIdefixClaim(raw);
          claims.push(...parsed.claims);
          skipped += parsed.skipped;
        }
        const pageCount = isObject(body) ? (positiveInt(body.pageCount) ?? 0) : 0;
        await pause(delayMs);
        if (page >= pageCount) return { claims, skipped, openSnapshot: !options?.openOnly };
      }
      throw new PermanentError(`İdefix iade listesi ${CLAIM_MAX_PAGES} sayfayı aştı; veri eksik kalırdı`);
    },

    async claimReasons() {
      if (reasonsCache) return reasonsCache;
      const body = await http(`${config.baseUrl}/oms/claim-decline-reasons`, headers());
      const list = Array.isArray(body) ? body : isObject(body) && Array.isArray(body.items) ? body.items : [];
      const reasons = list
        .filter(isObject)
        .map((r) => ({ id: text(r.id), label: text(r.name), needsFile: false }))
        .filter((r) => r.id && r.label);
      if (reasons.length === 0) throw new PermanentError('İdefix ret sebepleri alınamadı');
      reasonsCache = reasons;
      return reasons;
    },

    claimBlock(claim) {
      return claim.rawStatus === 'waiting_vendor_approve' ? null : 'İdefix yalnızca ürün deponuza ulaşınca onay ve ret kabul ediyor.';
    },

    async splitPackage(packageId, plan) {
      // Doküman: listede olmayan kalemler kendiliğinden yeni bir gönderiye geçer; eski gönderi shipment_split olur.
      await http(
        omsUrl(`/${encodeURIComponent(packageId)}/split-package`),
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify(idefixSplitBody(plan)), once: true },
      );
    },

    async approveClaim({ claimId, itemIds }) {
      // Doküman örneği kalem kimliklerini metin olarak gönderiyor.
      await http(
        claimUrl(`/${encodeURIComponent(claimId)}/claim-approve`),
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify({ claimLineIds: itemIds }), once: true },
      );
    },

    async rejectClaim({ claimId, itemIds, reasonId, description }) {
      const claimLines = itemIds.map((id) => ({
        id: Number(id),
        claimDeclineReasonId: Number(reasonId),
        description,
        images: [],
      }));
      await http(
        claimUrl(`/${encodeURIComponent(claimId)}/claim-decline-request`),
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify({ claimLines }), once: true },
      );
    },

    supportsHistory: true,
    isConfigured: () => Boolean(config.vendorId && config.apiKey && config.apiSecret),

    async testConnection() {
      const params = new URLSearchParams({ vendor: config.vendorId, page: '1', limit: '1' });
      itemsOf(await http(`${listUrl()}?${params}`, headers()));
    },

    // Dokümanda cevap uzunluğu yok; diğer pazaryerlerindeki üst sınır kullanıldı.
    answerLimits: { min: 1, max: 2000 },

    async answerQuestion(questionId, answer) {
      await http(
        `${config.baseUrl}/pim/vendor/${encodeURIComponent(config.vendorId)}/question/${encodeURIComponent(questionId)}/answer`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify({ answer_body: answer }), once: true },
      );
    },

    async fetchQuestions(nowMs) {
      const questions: Question[] = [];
      let skipped = 0;
      for (const window of lookbackWindows(nowMs)) {
        for (let page = 1; page <= MAX_PAGES; page++) {
          const params = new URLSearchParams({
            page: String(page),
            limit: String(QUESTION_PAGE_SIZE),
            startDate: String(window.start),
            endDate: String(window.end),
            sort: 'newest',
          });
          const url = `${config.baseUrl}/pim/vendor/${encodeURIComponent(config.vendorId)}/question/filter?${params}`;
          const items = itemsOf(await http(url, headers()));
          for (const raw of items) {
            const question = parseIdefixQuestion(raw);
            if (question) questions.push(question);
            else skipped++;
          }
          await pause(delayMs);
          if (items.length < QUESTION_PAGE_SIZE) break;
        }
      }
      return { questions, skipped };
    },

    async fetchLines(nowMs): Promise<FetchResult> {
      const lines: NormalizedLine[] = [];
      const closedPackages: Array<{ packageId: string; rawStatus: string }> = [];
      let skipped = 0;
      for (let page = 1; page <= MAX_PAGES; page++) {
        const params = new URLSearchParams({
          vendor: config.vendorId,
          startDate: queryDate(nowMs - LOOKBACK_MS),
          page: String(page),
          limit: String(PAGE_SIZE),
        });
        const body = await http(`${listUrl()}?${params}`, headers());
        const items = itemsOf(body);
        for (const shipment of items) {
          const parsed = parseIdefixShipment(shipment);
          lines.push(...parsed.lines);
          skipped += parsed.skipped;
          if (parsed.closed) closedPackages.push(parsed.closed);
        }
        const pageCount = positiveInt((body as Record<string, unknown>).pageCount);
        if (items.length === 0 || (pageCount !== null && page >= pageCount)) {
          return { lines, skipped, isSnapshot: false, closedPackages };
        }
        await pause(delayMs);
      }
      throw new PermanentError(`İdefix için ${MAX_PAGES} sayfa sınırı aşıldı, veri eksik kalırdı`);
    },
  };
}
