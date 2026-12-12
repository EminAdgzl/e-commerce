import type { Claim, ClaimReason, ClaimRules, ClaimStatus } from '../claims.ts';
import type { Adapter, FetchResult, NormalizedLine } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { remainderSplitBody } from '../split.ts';
import { productUrlOf, type Question } from '../questions.ts';
import { cargoCode, epochMs, historyTime, isObject, istanbulParts, kurus, lineAmount, lookbackWindows, money, parseDate, PAGE_DELAY_MS, pause, positiveInt, text } from './common.ts';

const URL_BASE = 'https://api.n11.com/rest/delivery/v1/shipmentPackages';
const SPLIT_URL = 'https://api.n11.com/rest/delivery/v1/splitPackageByQuantity';
const PAGE_SIZE = 100;
const STATUSES = ['Created', 'Picking', 'Shipped', 'Delivered', 'Cancelled', 'Unpacked', 'UnSupplied'];
/** 5 dakikalık hızlı çekimde istenenler: toplanacak paketler. */
const OPEN_STATUSES = ['Created', 'Picking'];

export interface N11Config {
  appKey: string;
  appSecret: string;
  deadlineShiftMs: number;
}

export function parseN11Package(
  pkg: unknown,
  deadlineShiftMs: number,
): { lines: NormalizedLine[]; skipped: number } {
  if (!isObject(pkg) || !Array.isArray(pkg.lines)) return { lines: [], skipped: 1 };
  const packageId = text(pkg.id);
  const orderNumber = text(pkg.orderNumber);
  const packageStatus = text(pkg.shipmentPackageStatus);
  const deadline = epochMs(pkg.agreedDeliveryDate);
  const history = Array.isArray(pkg.packageHistories) ? pkg.packageHistories : [];
  const firstEvent: unknown = history[0];
  // n11 Trendyol ile aynı paket geçmişini veriyor; canlıda henüz doğrulanmadı.
  const shippedAt = historyTime(history, ['Shipped'], { statusKey: 'status', dateKey: 'createdDate', pick: 'first' });
  const deliveredAt = historyTime(history, ['Delivered'], { statusKey: 'status', dateKey: 'createdDate', pick: 'last' });

  const lines: NormalizedLine[] = [];
  let skipped = 0;
  for (const line of pkg.lines) {
    const quantity = isObject(line) ? positiveInt(line.quantity) : null;
    const lineId = isObject(line) ? text(line.orderLineId) : '';
    const status = isObject(line) ? text(line.orderItemLineItemStatusName) || packageStatus : '';
    if (!isObject(line) || !packageId || !orderNumber || !lineId || quantity === null || !status) {
      skipped++;
      continue;
    }
    lines.push({
      marketplace: 'n11',
      packageId,
      lineId,
      orderNumber,
      rawStockCode: text(line.stockCode),
      productName: text(line.productName),
      // Kurumsal faturada burada firma ünvanı gelir.
      customerName: text(pkg.customerfullName),
      cargoCompany: text(pkg.cargoProviderName),
      cargoCode: cargoCode(pkg.cargoTrackingNumber),
      quantity,
      // Canlı veriyle henüz doğrulanmadı: dueAmount kalemin ödenen tutarı, yoksa birim fiyat × adet.
      amountKurus: kurus(money(line.dueAmount)) ?? lineAmount(line.price, quantity),
      rawStatus: status,
      deadlineAt: deadline === null ? null : deadline + deadlineShiftMs,
      extensionDeadlineAt: null,
      orderDate: isObject(firstEvent) ? epochMs(firstEvent.createdDate) : null,
      sourceModifiedAt: epochMs(pkg.lastModifiedDate),
      shippedAt,
      deliveredAt,
    });
  }
  return { lines, skipped };
}

const SOAP_URL = 'https://api.n11.com/ws/ProductService/';
/** Doküman: soru listesi dakikada en fazla 1 kez çağrılabilir. */
const QUESTION_LIST_GAP_MS = 61_000;
const QUESTION_STATUSES = ['OPEN', 'CLOSED'];
const QUESTION_PAGE_SIZE = 100;
const QUESTION_LOOKBACK_MS = 28 * 86_400_000;

const xmlEscape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const xmlUnescape = (value: string) =>
  value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** Yanıt basit ve düz olduğu için XML kütüphanesi eklenmedi. */
export function xmlValue(xml: string, name: string): string {
  const match = new RegExp(`<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`).exec(xml);
  return match ? xmlUnescape(match[1]!).trim() : '';
}

export function xmlBlocks(xml: string, name: string): string[] {
  return [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}>[\\s\\S]*?</(?:\\w+:)?${name}>`, 'g'))].map((m) => m[0]);
}

const n11Day = (value: string) => (value ? parseDate(`${value.slice(0, 10)}T00:00:00`) : null);

const RETURN_URL = 'https://api.n11.com/ws/ReturnService/';
const CLAIM_STATUSES: Record<string, ClaimStatus> = {
  REQUESTED: 'BEKLIYOR',
  APPROVAL_WAITING: 'BEKLIYOR',
  // Erteleme istendi: n11 onaylayana kadar karar n11'de.
  PENDING: 'ITIRAZ',
  // Değerlendirme ertelendi: süre bitince yine satıcı karar verir.
  PENDED: 'BEKLIYOR',
  APPROVED: 'KABUL',
  MANUAL_REFUND: 'KABUL',
  DENIED: 'RED',
  CANCELLED: 'IPTAL',
};
/** Doküman: sayfa boyutu sabit 20. */
const CLAIM_PAGE_SIZE = 20;
const CLAIM_MAX_PAGES = 100;
/** Saatlik tam çekim son 90 günü, hızlı çekim yalnızca bekleyenleri ister. */
const CLAIM_LOOKBACK_MS = 90 * 86_400_000;
/** n11 ret sebepleri listesinde tur (seyahat) sebepleri de geliyor; mobilyada anlamsız. */
const HIDDEN_DENY_REASONS = new Set(['23', '24', '25']);
/** "İade ürün mağazaya ulaşmadı": ürün size gelmediği için geri gönderim yoktur. */
const NOT_ARRIVED_REASON = '41';

export const N11_CLAIM_RULES: ClaimRules = {
  descriptionMin: 5,
  descriptionMax: 500,
  // Ret görseli yalnızca internet adresi (URL) olarak kabul ediliyor; panel yerel çalıştığı için gönderilmez.
  files: null,
  notes: [
    'Ret açıklaması zorunludur. n11 fotoğraf ve videoyu dosya olarak kabul etmiyor; eklemek için talebi n11 panelinden reddedin.',
    'Reddedilen ürün müşteriye n11 kampanya kargo koduyla geri gönderilir; kod iade talebinde görünür. "İade ürün mağazaya ulaşmadı" seçilirse geri gönderim olmaz.',
    'Kalan süre n11\'in verdiği "onay için kalan süre"dir.',
  ],
};

/** "1 Gün 3 Saat", "5 Saat 20 Dakika" gibi kalan süreyi milisaniyeye çevirir; okunamazsa null. */
export function n11RemainingMs(value: string): number | null {
  const parts = [...value.matchAll(/(\d+)\s*(gün|saat|dakika|dk)/gi)];
  if (parts.length === 0) return null;
  let ms = 0;
  for (const [, amount, unit] of parts) {
    const n = Number(amount);
    const u = unit!.toLocaleLowerCase('tr');
    ms += u === 'gün' ? n * 86_400_000 : u === 'saat' ? n * 3_600_000 : n * 60_000;
  }
  return ms;
}

/** n11 iadesi tek satırdır. Stok kodu verilmez; panel aynı siparişten bulur. Alıcı telefonu ve e-postası alınmaz. */
export function parseN11Claim(block: string, nowMs: number): Claim | null {
  const id = xmlValue(block, 'claimReturnId');
  const orderNumber = xmlValue(block, 'orderNumber');
  const rawStatus = xmlValue(block, 'status');
  if (!id || !orderNumber || !rawStatus) return null;
  const status = CLAIM_STATUSES[rawStatus] ?? 'DIGER';
  const remaining = n11RemainingMs(xmlValue(block, 'approvalRemainingTime'));
  const quantity = positiveInt(xmlValue(block, 'quantity')) ?? 1;
  const lastDate = ['approvedDate', 'deniedDate', 'cancelledDate', 'pendedDate', 'pendingRequestDate', 'requestDate']
    .map((tag) => n11Day(dmy(xmlValue(block, tag))))
    .find((ms) => ms !== null);
  return {
    marketplace: 'n11',
    claimId: id,
    itemId: id,
    orderNumber,
    stockCode: '',
    productName: [xmlValue(block, 'productName'), xmlValue(block, 'attributesNames')].filter(Boolean).join(', '),
    customerName: xmlValue(block, 'buyerName'),
    quantity,
    claimType: '',
    reason: xmlValue(block, 'returnReasonType'),
    customerNote: xmlValue(block, 'returnReasonDescription'),
    status,
    rawStatus,
    claimDate: n11Day(dmy(xmlValue(block, 'requestDate'))),
    deadlineAt: status === 'BEKLIYOR' && remaining !== null ? nowMs + remaining : null,
    images: [],
    cargoCompany: xmlValue(block, 'shipmentCompany'),
    cargoCode: cargoCode(xmlValue(block, 'trackingNumber')),
    cargoTrackingUrl: '',
    amountKurus: kurus(money(xmlValue(block, 'finalPrice'))) ?? lineAmount(xmlValue(block, 'unitPrice'), quantity),
    lastModifiedAt: lastDate ?? null,
  };
}

/** n11 iade tarihleri "04/11/2026" biçiminde gelir. */
const dmy = (value: string): string => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(value);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : value;
};

/** Liste satırı ve detay yanıtından soru üretir. E-posta ve müşteri adı alınmaz. Dokümanda cevap süresi yok. */
export function parseN11Question(listItem: string, detailXml: string): Question | null {
  // Yanıtın başındaki result.status işlem sonucudur; sorunun durumu productQuestion içindedir.
  const detail = xmlBlocks(detailXml, 'productQuestion')[0] ?? '';
  const questionId = xmlValue(listItem, 'id');
  const body = xmlValue(listItem, 'question');
  const askedAt = n11Day(xmlValue(detail, 'questionDate'));
  if (!questionId || !body || askedAt === null) return null;
  const answer = xmlValue(listItem, 'answer');
  const status = xmlValue(detail, 'status') || 'OPEN';
  return {
    marketplace: 'n11',
    questionId,
    // Servis yalnızca n11 ürün kodunu veriyor, satıcı stok kodu yok.
    stockCode: '',
    productName: xmlValue(listItem, 'productTitle'),
    productUrl: productUrlOf.n11(xmlValue(listItem, 'productId') || xmlValue(detail, 'productId')),
    // n11 müşteri numarası vermiyor; e-posta yalnızca geri çevrilemez koda dönüştürülür, saklanmaz.
    customerRef: xmlValue(detail, 'email'),
    text: body,
    status: status === 'OPEN' ? 'BEKLIYOR' : answer ? 'CEVAPLANDI' : 'KAPANDI',
    answerText: answer || null,
    askedAt,
    answerDeadlineAt: null,
    answeredAt: n11Day(xmlValue(detail, 'answeredDate')),
  };
}

export function createN11Adapter(
  config: N11Config,
  http: HttpGet,
  delayMs: number = PAGE_DELAY_MS,
  questionGapMs: number = QUESTION_LIST_GAP_MS,
): Adapter {
  const details = new Map<string, string>();

  async function soap(inner: string, url = SOAP_URL, service = 'soru servisi'): Promise<string> {
    const auth = `<auth><appKey>${xmlEscape(config.appKey)}</appKey><appSecret>${xmlEscape(config.appSecret)}</appSecret></auth>`;
    const envelope = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:sch="http://www.n11.com/ws/schemas"><soapenv:Header/><soapenv:Body>${inner.replace('{auth}', () => auth)}</soapenv:Body></soapenv:Envelope>`;
    const xml = (await http(url, { 'Content-Type': 'text/xml; charset=utf-8', Accept: 'text/xml' }, { body: envelope, once: true, text: true })) as string;
    if (xmlValue(xmlBlocks(xml, 'result')[0] ?? '', 'status') === 'failure') {
      const reason = xmlValue(xml, 'errorMessage');
      const error = new PermanentError(`n11 ${service}: ${reason || 'istek reddedildi'}`);
      if (reason) error.detail = reason;
      throw error;
    }
    return xml;
  }

  const returns = (inner: string) => soap(inner, RETURN_URL, 'iade servisi');
  let reasonsCache: ClaimReason[] | null = null;

  async function listClaims(status: string, startMs: number, endMs: number, nowMs: number, out: Claim[]): Promise<number> {
    let skipped = 0;
    for (let page = 0; page < CLAIM_MAX_PAGES; page++) {
      const xml = await returns(
        `<sch:ClaimReturnListRequest>{auth}<searchData><status>${status}</status><period><startDate>${day(startMs)}</startDate><endDate>${day(endMs)}</endDate></period></searchData><pagingData><currentPage>${page}</currentPage></pagingData></sch:ClaimReturnListRequest>`,
      );
      const blocks = xmlBlocks(xml, 'claimReturn');
      for (const block of blocks) {
        const claim = parseN11Claim(block, nowMs);
        if (claim) out.push(claim);
        else skipped++;
      }
      const pageCount = positiveInt(xmlValue(xmlBlocks(xml, 'pagingData')[0] ?? '', 'pageCount')) ?? 0;
      await pause(delayMs);
      if (page + 1 >= pageCount || blocks.length < CLAIM_PAGE_SIZE) return skipped;
    }
    throw new PermanentError(`n11 iade listesi ${CLAIM_MAX_PAGES} sayfayı aştı; veri eksik kalırdı`);
  }

  const day = (ms: number) => istanbulParts(ms).date.split('-').reverse().join('/');

  return {
    claimRules: N11_CLAIM_RULES,

    async fetchClaims(nowMs, options) {
      const claims: Claim[] = [];
      let skipped = 0;
      const start = nowMs - CLAIM_LOOKBACK_MS;
      // Bekleyenler her çekimde tam gelir; ALL saatte bir kapanmışların sonucunu yazar.
      for (const status of ['REQUESTED', 'APPROVAL_WAITING', 'PENDING', 'PENDED']) {
        skipped += await listClaims(status, start, nowMs, nowMs, claims);
      }
      if (!options?.openOnly) skipped += await listClaims('ALL', start, nowMs, nowMs, claims);
      const byId = new Map<string, Claim>();
      for (const c of claims) if (!byId.has(c.itemId)) byId.set(c.itemId, c);
      return { claims: [...byId.values()], skipped, openSnapshot: true };
    },

    async claimReasons() {
      if (reasonsCache) return reasonsCache;
      const xml = await returns('<sch:ClaimReturnDenyReasonTypesRequest>{auth}</sch:ClaimReturnDenyReasonTypesRequest>');
      // Canlıda her sebep <denyReasonTypeDataList> içinde geliyor (WSDL denyReasonTypeData diyor); ikisi de okunur.
      const blocks = xmlBlocks(xml, 'denyReasonTypeDataList');
      const reasons = (blocks.length ? blocks : xmlBlocks(xml, 'denyReasonTypeData'))
        .map((b) => ({ id: xmlValue(b, 'id'), label: xmlValue(b, 'value'), needsFile: false }))
        .filter((r) => r.id && r.label && !HIDDEN_DENY_REASONS.has(r.id));
      if (reasons.length === 0) throw new PermanentError('n11 ret sebepleri alınamadı');
      reasonsCache = reasons;
      return reasons;
    },

    claimBlock(claim) {
      return claim.status === 'BEKLIYOR' ? null : 'Bu iade artık onay ya da ret beklemiyor.';
    },

    async approveClaim({ claimId }) {
      await returns(`<sch:ClaimReturnApproveRequest>{auth}<claimReturnId>${xmlEscape(claimId)}</claimReturnId></sch:ClaimReturnApproveRequest>`);
    },

    async rejectClaim({ claimId, reasonId, description }) {
      // Ürün mağazaya ulaşmadıysa geri gönderim yok; diğerlerinde n11 kampanya koduyla müşteriye geri gönderilir.
      const shipment = reasonId === NOT_ARRIVED_REASON ? '' : '<returnShipmentType>CAMPAIGN</returnShipmentType>';
      await returns(
        `<sch:ClaimReturnDenyRequest>{auth}<claimReturnId>${xmlEscape(claimId)}</claimReturnId><denyReasonId>${xmlEscape(reasonId)}</denyReasonId><denyReasonNote>${xmlEscape(description)}</denyReasonNote>${shipment}</sch:ClaimReturnDenyRequest>`,
      );
    },

    answerLimits: { min: 1, max: 2048 },

    async answerQuestion(questionId, answer) {
      await soap(
        `<sch:SaveProductAnswerRequest>{auth}<productQuestionId>${xmlEscape(questionId)}</productQuestionId><answer>${xmlEscape(answer)}</answer></sch:SaveProductAnswerRequest>`,
      );
    },

    async fetchQuestions(nowMs) {
      const questions: Question[] = [];
      let skipped = 0;
      let first = true;
      for (const status of QUESTION_STATUSES) {
        for (let currentPage = 0; ; currentPage++) {
          if (!first) await pause(questionGapMs);
          first = false;
          const xml = await soap(
            `<sch:GetProductQuestionListRequest>{auth}<productQuestionSearch><status>${status}</status><startDate>${day(nowMs - QUESTION_LOOKBACK_MS)}</startDate><endDate>${day(nowMs)}</endDate></productQuestionSearch><pagingData><currentPage>${currentPage}</currentPage><pageSize>${QUESTION_PAGE_SIZE}</pageSize></pagingData></sch:GetProductQuestionListRequest>`,
          );
          for (const item of xmlBlocks(xml, 'productQuestion')) {
            const id = xmlValue(item, 'id');
            const key = `${id}|${status}`;
            let detail = details.get(key);
            if (detail === undefined) {
              detail = await soap(
                `<sch:GetProductQuestionDetailRequest>{auth}<productQuestionId>${xmlEscape(id)}</productQuestionId></sch:GetProductQuestionDetailRequest>`,
              );
              details.set(key, detail);
              await pause(delayMs);
            }
            const question = parseN11Question(item, detail);
            if (question) questions.push(question);
            else skipped++;
          }
          const pageCount = Number(xmlValue(xmlBlocks(xml, 'pagingData')[0] ?? '', 'pageCount')) || 0;
          if (currentPage + 1 >= pageCount) break;
        }
      }
      return { questions, skipped };
    },

    marketplace: 'n11',
    supportsHistory: true,
    isConfigured: () => Boolean(config.appKey && config.appSecret),

    async splitPackage(_packageId, plan) {
      // Doküman: yalnızca Picking paket bölünür; gövdede paket numarası yok, kalem numaraları paketi belirler.
      // Listede olmayan adetler n11'de kendiliğinden ayrı pakete düşer.
      const body = await http(
        SPLIT_URL,
        { appKey: config.appKey, appSecret: config.appSecret, 'Content-Type': 'application/json' },
        { body: JSON.stringify(remainderSplitBody(plan)), once: true },
      );
      // n11 hata durumunda da 200 dönebiliyor; code/message alanına bakılır.
      if (isObject(body) && body.code !== undefined && Number(body.code) !== 200) {
        const error = new PermanentError(`n11 bölme isteği reddetti (${text(body.code) || 'hata'})`);
        error.detail = JSON.stringify({ message: text(body.message) || 'açıklama yok' });
        throw error;
      }
    },

    async testConnection() {
      const params = new URLSearchParams({ status: 'Created', page: '0', size: '1' });
      const body = await http(`${URL_BASE}?${params}`, { appKey: config.appKey, appSecret: config.appSecret });
      if (!isObject(body) || !Array.isArray(body.content)) {
        throw new PermanentError('n11 beklenmeyen bir yanıt döndürdü');
      }
    },

    supportsOpenOnly: true,

    async fetchLines(nowMs, options): Promise<FetchResult> {
      const headers = { appKey: config.appKey, appSecret: config.appSecret };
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
              orderByField: 'true',
              orderByDirection: 'DESC',
            });
            const body = await http(`${URL_BASE}?${params}`, headers);
            if (!isObject(body) || !Array.isArray(body.content)) {
              throw new PermanentError('n11 yanıtında content listesi yok; API biçimi değişmiş olabilir');
            }
            for (const pkg of body.content) {
              const parsed = parseN11Package(pkg, config.deadlineShiftMs);
              lines.push(...parsed.lines);
              skipped += parsed.skipped;
            }
            totalPages = body.content.length === 0 ? 0 : (positiveInt(body.totalPages) ?? 0);
            page++;
            await pause(delayMs);
          }
        }
      }
      return { lines, skipped, isSnapshot: openOnly };
    },
  };
}
