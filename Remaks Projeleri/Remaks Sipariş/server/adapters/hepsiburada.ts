import type { Claim, ClaimReason, ClaimRules, ClaimStatus } from '../claims.ts';
import type { Adapter, FetchResult, NormalizedLine } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { parseCargoOptions } from '../cargo.ts';
import { mutualBarcodeNote, parseLabelPayload, resolveLabels } from '../labels.ts';
import { LINE_PACKAGE_PREFIX, type LineCancellation } from '../domain.ts';

const CANCEL_PAGE_SIZE = 50;
const CANCEL_LOOKBACK_MS = 28 * 86_400_000;
import { hepsiburadaSplitBody } from '../split.ts';
import { productUrlOf, type Question, type QuestionStatus } from '../questions.ts';
import { cargoCode, isObject, kurus, lineAmount, money, multipartForm, parseDate, positiveInt, text, type Json } from './common.ts';

const ORDER_PAGE_SIZE = 100;
const AWAITING_PAGE_SIZE = 50;
const PACKAGE_PAGE_SIZE = 10;
const PACKAGE_TIMESPAN_HOURS = 24 * 30;
const MAX_PAGES = 2000;

export interface HepsiburadaConfig {
  merchantId: string;
  username: string;
  password: string;
  userAgent: string;
  baseUrl: string;
}

/**
 * Doküman bazı listelerde yalnızca HBSKU veriyor. Satıcı stok kodu yoksa kalem
 * "HB:" önekiyle ayrı görünür ve panelden eşlenene kadar başka ürünle toplanmaz.
 */
export function hepsiburadaStockCode(item: Json): string {
  const merchantSku = text(item.merchantSku) || text(item.merchantSKU) || text(item.MerchantSku);
  if (merchantSku) return merchantSku;
  const hbSku = text(item.hbSku) || text(item.sku) || text(item.Sku);
  return hbSku ? `HB:${hbSku}` : '';
}

/** Canlı veride görüldü: totalPrice ve unitPrice { amount, currency } nesnesi. Paket kaleminde yoksa null kalır. */
function itemAmount(item: Json, quantity: number): number | null {
  return kurus(money(item.totalPrice)) ?? lineAmount(item.unitPrice, quantity);
}

function itemCargoCompany(item: Json): string {
  return text(item.cargoCompany) || (isObject(item.cargoCompanyModel) ? text(item.cargoCompanyModel.name) : '');
}

/** Hata mesajında yalnızca alan adları bulunur; değerler müşteri verisi içerebilir. */
function itemsOf(body: unknown, service: string): unknown[] {
  if (Array.isArray(body)) return body;
  if (isObject(body) && Array.isArray(body.items)) return body.items;
  // Canlı yanıtta görüldü: sipariş yokken liste boş dizi değil null gelir.
  if (isObject(body) && body.items === null && body.totalCount === 0) return [];
  const shape = isObject(body) ? `alanlar: ${Object.keys(body).join(', ') || 'yok'}` : `tür: ${body === null ? 'boş' : typeof body}`;
  throw new PermanentError(`Hepsiburada ${service} yanıtında liste bulunamadı (${shape}); API biçimi değişmiş olabilir`);
}

/**
 * Canlıda görüldü (2026-11-25): ödeme bekleyenler servisi alan adlarını büyük harfle veriyor
 * (Id, OrderNumber, Quantity, Name, MerchantSku, Sku, OrderDate); iki yazım da okunur.
 */
export function parseOpenItem(item: unknown): NormalizedLine | null {
  if (!isObject(item)) return null;
  const lineId = text(item.id) || text(item.lineItemId) || text(item.Id);
  const orderNumber = text(item.orderNumber) || text(item.OrderNumber);
  const quantity = positiveInt(item.quantity ?? item.Quantity);
  if (!lineId || !orderNumber || quantity === null) return null;
  return {
    marketplace: 'hepsiburada',
    packageId: '',
    lineId,
    orderNumber,
    rawStockCode: hepsiburadaStockCode(item),
    productName: text(item.name) || text(item.productName) || text(item.Name),
    customerName: text(item.customerName),
    cargoCompany: itemCargoCompany(item),
    // Kargo barkodu paketlenince oluşur.
    cargoCode: cargoCode(item.barcode),
    quantity,
    amountKurus: itemAmount(item, quantity),
    rawStatus: text(item.status) || 'Open',
    deadlineAt: parseDate(item.dueDate),
    extensionDeadlineAt: null,
    orderDate: parseDate(item.orderDate ?? item.OrderDate),
    sourceModifiedAt: parseDate(item.lastStatusUpdateDate),
  };
}

export function parseAwaitingItem(item: unknown): NormalizedLine | null {
  const line = parseOpenItem(item);
  return line && { ...line, rawStatus: 'PaymentAwaiting', deadlineAt: null };
}

export function parsePackage(pkg: unknown): { lines: NormalizedLine[]; skipped: number } {
  if (!isObject(pkg) || !Array.isArray(pkg.items)) return { lines: [], skipped: 1 };
  const packageId = text(pkg.packageNumber) || text(pkg.id);
  const packageStatus = text(pkg.status);
  // Doküman açık paketi "gönderime hazır" olarak tanımlıyor; farklı statüler görünür kalsın.
  const rawStatus = packageStatus.toLowerCase() === 'open' ? 'Packaged' : packageStatus || 'Bilinmiyor';

  const lines: NormalizedLine[] = [];
  let skipped = 0;
  pkg.items.forEach((item: unknown, index: number) => {
    const quantity = isObject(item) ? positiveInt(item.quantity) : null;
    const orderNumber = isObject(item) ? text(item.orderNumber) || text(item.OrderNumber) : '';
    if (!isObject(item) || !packageId || !orderNumber || quantity === null) {
      skipped++;
      return;
    }
    lines.push({
      marketplace: 'hepsiburada',
      packageId,
      lineId: text(item.lineItemId) || text(item.id) || `sira-${index}`,
      orderNumber,
      rawStockCode: hepsiburadaStockCode(item),
      productName: text(item.name) || text(item.productName),
      customerName: text(pkg.customerName) || text(pkg.recipientName) || text(item.customerName),
      cargoCompany: text(pkg.cargoCompany) || itemCargoCompany(item),
      cargoCode: cargoCode(pkg.barcode),
      quantity,
      amountKurus: itemAmount(item, quantity),
      rawStatus,
      deadlineAt: parseDate(pkg.dueDate),
      extensionDeadlineAt: null,
      orderDate: parseDate(pkg.orderDate),
      sourceModifiedAt: null,
    });
  });
  return { lines, skipped };
}

const QUESTION_STATUSES: Record<string, QuestionStatus> = {
  waitingforanswer: 'BEKLIYOR',
  answered: 'CEVAPLANDI',
  rejected: 'KAPANDI',
  autoclosed: 'KAPANDI',
};
/** Doküman: 1 bekleyen, 2 cevaplanan, 4 süresi dolan. */
const QUESTION_STATUS_CODES = ['1', '2', '4'];
const QUESTION_PAGE_SIZE = 50;
const QUESTION_LOOKBACK_MS = 28 * 86_400_000;

/**
 * Canlı veride görüldü: süre günün sonuna bağlanınca `expireDate` "2026-11-10T00:00:00Z" gelir, ama
 * Hepsiburada paneli bunu Türkiye saatiyle gece yarısı gösterir. Saati olan değerler gerçek UTC'dir.
 */
export function hepsiburadaExpireDate(value: unknown): number | null {
  if (typeof value === 'string' && /T00:00:00(\.0+)?Z$/.test(value.trim())) return parseDate(value.trim().replace(/Z$/, ''));
  return parseDate(value);
}

/** Son cevap tarihini Hepsiburada `expireDate` ile kendisi verir. Müşteri bilgisi alınmaz. */
export function parseHepsiburadaQuestion(raw: unknown): Question | null {
  if (!isObject(raw)) return null;
  const questionId = text(raw.issueNumber);
  const status = QUESTION_STATUSES[text(raw.status).toLowerCase()];
  const askedAt = parseDate(raw.createdAt);
  if (!questionId || !status || askedAt === null) return null;
  const conversations = Array.isArray(raw.conversations) ? raw.conversations.filter(isObject) : [];
  const asked = conversations.find((c) => text(c.from).toLowerCase() === 'customer');
  const answer = conversations.filter((c) => text(c.from).toLowerCase() === 'merchant').pop();
  const product: Json = isObject(raw.product) ? raw.product : {};
  return {
    marketplace: 'hepsiburada',
    questionId,
    stockCode: text(product.stockCode) || (text(product.sku) ? `HB:${text(product.sku)}` : ''),
    productName: text(product.name),
    productUrl: productUrlOf.hepsiburada(text(product.sku)),
    customerRef: text(raw.customerId),
    text: (asked ? text(asked.content) : '') || text(raw.lastContent),
    status,
    answerText: answer ? text(answer.content) || null : null,
    askedAt,
    answerDeadlineAt: status === 'BEKLIYOR' ? hepsiburadaExpireDate(raw.expireDate) : null,
    answeredAt: answer ? parseDate(answer.createdAt) : null,
  };
}

const CLAIM_STATUSES: Record<string, ClaimStatus> = {
  newrequest: 'YOLDA',
  awaitingaction: 'BEKLIYOR',
  awaitingpreapproval: 'BEKLIYOR',
  indispute: 'ITIRAZ',
  accepted: 'KABUL',
  refunded: 'KABUL',
  rejected: 'RED',
  cancelled: 'IPTAL',
};
/** Durum adresiyle tam listesi çekilen açık durumlar. */
const OPEN_CLAIM_STATUSES = ['NewRequest', 'AwaitingAction', 'AwaitingPreApproval', 'InDispute'];
const CLAIM_PAGE_SIZE = 100;
/** Tüm talepler oluşturma tarihine göre süzülür; saatlik tam çekim son 30 günü yeniler. */
const CLAIM_LOOKBACK_MS = 30 * 86_400_000;

export const HEPSIBURADA_CLAIM_TYPES: Record<string, string> = {
  Return: 'İade',
  RenewProduct: 'Yeni ürün talebi',
  MissingItem: 'Eksik ürün',
  MissingPart: 'Eksik parça',
  DamagedWithReport: 'Hasarlı ürün',
  WrongProduct: 'Yanlış ürün',
  UndeliveredProduct: 'Teslim edilemedi',
  MissingInvoice: 'Eksik fatura',
  MissingWarranty: 'Eksik garanti belgesi',
  ExtraProduct: 'Fazla gönderilen ürün',
  Exchange: 'Değişim talebi',
};

const MISSING_TYPES = ['MissingItem', 'MissingPart'];

/** Doküman: ret sebebinin kodu gönderilir; açıklaması yalnızca bilgi içindir. */
export const HEPSIBURADA_REJECT_REASONS: ClaimReason[] = [
  ['CustomerReturnedWrongItem', 'İade edilen ürün siparişteki ürün değil'],
  ['ProductIsDamaged', 'İade edilen ürün kusurlu / hasarlı'],
  ['MissingQuantity', 'İade edilen ürünün adedi eksik'],
  ['NoSuchAccessory', 'İade edilen ürün kullanılmış, tekrar satılabilir değil'],
  ['BoxIsEmptyWithReport', 'İade paketi boş geldi, tutanak var'],
  ['BoxIsEmptyWithoutReport', 'İade paketi boş geldi, tutanak yok'],
  ['SomePartsOrSomeAccessoriesOrSomePapersAreMissing', 'İade edilen ürünün parçası / aksesuarı / faturası eksik'],
  ['ReturnedProductIsNotDelivered', 'İade edilen ürün teslim edilmedi'],
  ['ExtraProductHasBeenReturned', 'Müşteri fazla gönderdiğim ürünü iade etti'],
  ['ProductNotWrong', 'Müşteriye gönderdiğim ürün yanlış değil'],
  ['ProductNotDefective', 'Müşteriye gönderdiğim ürün kusurlu değil'],
  ['MarkedAsServiceProcess', 'İade ürün servis / analiz sürecine alınacak'],
]
  .map(([id, label]): ClaimReason => ({ id: id!, label: label!, needsFile: false }))
  .concat(
    [
      ['ProductSentComplete', 'Ürün eksiksiz gönderildi'],
      ['MissingItemOrPartCannotBeSupplied', 'Eksik ürün / parça tedarik edilemiyor'],
      ['ClaimedComponentIsNotPartOfTheProduct', 'Talep edilen parça paket içeriğine dahil değil'],
      ['PartialShipmentMissingPackageWillBeDelivered', 'Parçalı sevkiyat, eksik paket teslim edilecek'],
      ['CustomerProblemSolved', 'Müşterinin sorunu çözüldü'],
      ['Other', 'Diğer'],
    ].map(([id, label]): ClaimReason => ({ id: id!, label: label!, needsFile: false, claimTypes: MISSING_TYPES })),
  )
  .map((r) => (r.claimTypes ? r : { ...r, claimTypes: ['Return', 'DamagedWithReport', 'WrongProduct', 'UndeliveredProduct', 'ExtraProduct'] }));

export const HEPSIBURADA_CLAIM_RULES: ClaimRules = {
  descriptionMin: 5,
  descriptionMax: 500,
  // Ret yalnızca internet adresi (URL) olarak görsel kabul ediyor; panel yerel çalıştığı için gönderilmez.
  files: null,
  notes: [
    'Yalnızca "Aksiyon bekliyor" durumundaki talepler panelden onaylanır ya da reddedilir; son tarih her talepte yazar.',
    'Ret açıklaması zorunludur. Hepsiburada fotoğrafı dosya olarak kabul etmiyor; fotoğraf eklemek için talebi Hepsiburada panelinden reddedin.',
    'Yeni ürün / değişim talepleri ve eksik fatura talepleri Hepsiburada panelinden yanıtlanır.',
  ],
};

/** Talebin tamamı tek satırdır; müşteri fotoğrafları Reports içinde gelir. Ürün adı verilmez. */
export function parseHepsiburadaClaim(raw: unknown): Claim | null {
  if (!isObject(raw)) return null;
  const number = text(raw.number);
  const orderNumber = text(raw.orderNumber);
  const rawStatus = text(raw.status);
  const quantity = positiveInt(raw.quantity) ?? 1;
  if (!number || !orderNumber || !rawStatus) return null;
  const status = CLAIM_STATUSES[rawStatus.toLowerCase()] ?? 'DIGER';
  const reports = Array.isArray(raw.Reports) ? raw.Reports.filter(isObject) : [];
  const deliveries = Array.isArray(raw.Deliveries) ? raw.Deliveries.filter(isObject) : [];
  const delivery = deliveries.find((d) => text(d.Direction) === 'CustomerToMerchant') ?? deliveries[0];
  const cargo = delivery && isObject(delivery.CargoCompany) ? delivery.CargoCompany : {};
  const deadline = rawStatus.toLowerCase() === 'awaitingpreapproval' ? raw.awaitingPreApprovalExpireDate : raw.AwaitingActionExpireDate;
  return {
    marketplace: 'hepsiburada',
    claimId: number,
    itemId: number,
    orderNumber,
    stockCode: text(raw.MerchantSku) || (text(raw.sku) ? `HB:${text(raw.sku)}` : ''),
    productName: '',
    customerName: text(raw.customerName),
    quantity,
    // Değişim isteyen talep (yeni beden/renk) onaylanırken değişim mi iade mi seçilmeli; panelden yapılmaz.
    claimType: isObject(raw.RequestedProduct) ? 'Exchange' : text(raw.claimType),
    reason: text(raw.Reason),
    customerNote: text(raw.explanation),
    status,
    rawStatus,
    claimDate: parseDate(raw.claimDate),
    deadlineAt: status === 'BEKLIYOR' ? parseDate(deadline) : null,
    images: reports.map((r) => text(r.ImageUrl)).filter((u) => /^https:\/\//.test(u)),
    cargoCompany: text(cargo.Name) || text(cargo.ShortName),
    cargoCode: delivery ? cargoCode(delivery.DeliveryCode) : '',
    cargoTrackingUrl: '',
    amountKurus: kurus(money(raw.totalPriceAmount)),
    lastModifiedAt: null,
  };
}

/** Hepsiburada tarih süzgeci "yyyy-MM-dd HH:mm" biçiminde, Türkiye saatiyle. */
function hbDate(ms: number): string {
  return new Date(ms + 3 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
}

export function createHepsiburadaAdapter(config: HepsiburadaConfig, http: HttpGet): Adapter {
  // Sipariş servisiyle aynı ortam: test adresinde "-sit" bulunur.
  const questionsUrl = () =>
    `https://api-asktoseller-merchant${config.baseUrl.includes('-sit') ? '-sit' : ''}.hepsiburada.com/api/v1.0/issues`;

  const headers = () => ({
    Authorization: `Basic ${Buffer.from(`${config.username}:${config.password}`).toString('base64')}`,
    'User-Agent': config.userAgent,
  });

  async function readAll(path: string, pageSize: number, extra: Record<string, string> = {}): Promise<unknown[]> {
    const all: unknown[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const params = new URLSearchParams({ ...extra, offset: String(page * pageSize), limit: String(pageSize) });
      const service = path.split('/').filter((part) => part !== config.merchantId && part !== encodeURIComponent(config.merchantId)).join('/');
      const items = itemsOf(await http(`${config.baseUrl}${path}?${params}`, headers()), service);
      all.push(...items);
      if (items.length < pageSize) return all;
    }
    // Yarım liste anlık görüntü sayılırsa açık siparişler yanlışlıkla LISTE_DISI olurdu.
    throw new PermanentError(`Hepsiburada ${path} için ${MAX_PAGES} sayfa sınırı aşıldı`);
  }

  async function readClaims(path: string, extra: Record<string, string>, out: Claim[]): Promise<number> {
    let skipped = 0;
    for (const raw of await readAll(path, CLAIM_PAGE_SIZE, extra)) {
      const claim = parseHepsiburadaClaim(raw);
      if (claim) out.push(claim);
      else skipped++;
    }
    return skipped;
  }

  return {
    marketplace: 'hepsiburada',

    claimRules: HEPSIBURADA_CLAIM_RULES,

    async fetchClaims(nowMs, options) {
      const id = encodeURIComponent(config.merchantId);
      const byNumber = new Map<string, Claim>();
      const collected: Claim[] = [];
      let skipped = 0;
      // Açık listeler her çekimde tam gelir; listede olmayan açık talep sonuçlanmıştır.
      for (const status of OPEN_CLAIM_STATUSES) {
        skipped += await readClaims(`/claims/merchantId/${id}/status/${status}`, {}, collected);
      }
      if (!options?.openOnly) {
        skipped += await readClaims(`/claims/merchantId/${id}`, { beginDate: hbDate(nowMs - CLAIM_LOOKBACK_MS), endDate: hbDate(nowMs + 60_000) }, collected);
      }
      // Açık listedeki kayıt önce gelir ve kalır: tarih listesi aynı talebin eski halini verebilir.
      for (const c of collected) if (!byNumber.has(c.itemId)) byNumber.set(c.itemId, c);
      return { claims: [...byNumber.values()], skipped, openSnapshot: true };
    },

    async claimReasons() {
      return HEPSIBURADA_REJECT_REASONS;
    },

    claimBlock(claim) {
      if (claim.rawStatus !== 'AwaitingAction') {
        return claim.rawStatus === 'AwaitingPreApproval'
          ? 'Ön onay bekleyen değişim talebini Hepsiburada panelinden yanıtlayın.'
          : 'Hepsiburada yalnızca "Aksiyon bekliyor" durumundaki talepte onay ve ret kabul ediyor.';
      }
      if (claim.claimType === 'Exchange') return 'Değişim talebini Hepsiburada panelinden yanıtlayın (değişim mi para iadesi mi seçilmeli).';
      if (claim.claimType === 'RenewProduct') return 'Yeni ürün talebini Hepsiburada panelinden yanıtlayın (değişim mi para iadesi mi seçilmeli).';
      if (claim.claimType === 'MissingInvoice') return 'Eksik fatura talebi fatura yüklenerek Hepsiburada panelinden kapatılır.';
      return null;
    },

    async fetchCancellations(nowMs) {
      // Canlı yanıt (2026-11-16): {orderNumber, lineItemId, cancelDate, cancelledBy, cancelReasonCode, quantity, sku, merchantSku}.
      // Tarih süzgeci iptal tarihine göredir; fiyat ve sipariş tarihi yoktur, bilinen kaleme uygulanır.
      const id = encodeURIComponent(config.merchantId);
      const items = await readAll(`/orders/merchantid/${id}/cancelled`, CANCEL_PAGE_SIZE, {
        begindate: hbDate(nowMs - CANCEL_LOOKBACK_MS),
        enddate: hbDate(nowMs),
      });
      const out: LineCancellation[] = [];
      for (const item of items) {
        if (!isObject(item)) continue;
        const lineId = text(item.lineItemId) || text(item.id);
        const quantity = positiveInt(item.quantity);
        if (!lineId || quantity === null) continue;
        out.push({
          lineId,
          orderNumber: text(item.orderNumber),
          quantity,
          cancelledAt: parseDate(item.cancelDate),
          reason: text(item.cancelReasonCode),
        });
      }
      return out;
    },

    async changeCargo(packageId, provider) {
      // Paketlenmiş sipariş paket numarasıyla, paketlenmemiş kalem kalem numarasıyla değişir (iki ayrı servis).
      const id = encodeURIComponent(config.merchantId);
      const url = packageId.startsWith(LINE_PACKAGE_PREFIX)
        ? `${config.baseUrl}/lineitems/merchantid/${id}/orderlineid/${encodeURIComponent(packageId.slice(LINE_PACKAGE_PREFIX.length))}/cargocompany`
        : `${config.baseUrl}/packages/merchantid/${id}/packagenumber/${encodeURIComponent(packageId)}/changecargocompany`;
      await http(url, { ...headers(), 'Content-Type': 'application/json' }, { body: JSON.stringify({ CargoCompanyShortName: provider }), once: true, method: 'PUT' });
    },

    async fetchLabel({ packageId }) {
      // Ortak barkod (HepsiJet ve Aras): tek GET, etiketi ilk istekte oluşturur. Yanıt: {format, data: string[]}.
      // Canlıda görüldü (2026-11-17): "ZPL" ve "Zpl" reddediliyor (500, "Requested value was not found");
      // kabul edilenler: boş (base64zpl), zpl, Pdf/PDF, Png. Png istenir: Hepsiburada'nın kendi çizimi Türkçe harfleri
      // doğru basıyor; panelin ZPL çizicisinde "ğ" yok. Resim 1500 × 1500 nokta, etiket alt bölümde; panel boşluğu kırpar.
      const url = `${config.baseUrl}/packages/merchantid/${encodeURIComponent(config.merchantId)}/packagenumber/${encodeURIComponent(packageId)}/labels?format=Png`;
      const body = await http(url, headers(), { body: '', method: 'GET', detail: true });
      const files = await resolveLabels(parseLabelPayload(body));
      if (files.length === 0) throw new PermanentError('Hepsiburada bu paket için etiket vermedi; paketin kargo firmasında ortak barkod olmayabilir');
      return { files, note: mutualBarcodeNote(body) };
    },

    async cargoOptions(packageId) {
      const id = encodeURIComponent(config.merchantId);
      const url = packageId.startsWith(LINE_PACKAGE_PREFIX)
        ? `${config.baseUrl}/delivery/changeablecargocompanies/merchantid/${id}/orderlineid/${encodeURIComponent(packageId.slice(LINE_PACKAGE_PREFIX.length))}`
        : `${config.baseUrl}/packages/merchantid/${id}/packagenumber/${encodeURIComponent(packageId)}/changablecargocompanies`;
      return parseCargoOptions(await http(url, headers()));
    },

    async splitPackage(packageId, plan) {
      // Paketi bozup kalemleri verilen paketlere koyar; ana paket dahil bütün paketler gönderilir.
      await http(
        `${config.baseUrl}/packages/merchantid/${encodeURIComponent(config.merchantId)}/packagenumber/${encodeURIComponent(packageId)}/split`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify(hepsiburadaSplitBody(plan)), once: true },
      );
    },

    async approveClaim({ claimId }) {
      await http(
        `${config.baseUrl}/claims/number/${encodeURIComponent(claimId)}/accept`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: '{}', once: true },
      );
    },

    async rejectClaim({ claimId, reasonId, description }) {
      await http(
        `${config.baseUrl}/claims/number/${encodeURIComponent(claimId)}/reject`,
        { ...headers(), 'Content-Type': 'application/json' },
        { body: JSON.stringify({ ClaimRejectionReason: reasonId, MerchantStatement: description }), once: true },
      );
    },

    isConfigured: () => Boolean(config.merchantId && config.username && config.password && config.userAgent),

    async testConnection() {
      const id = encodeURIComponent(config.merchantId);
      itemsOf(await http(`${config.baseUrl}/orders/merchantid/${id}?offset=0&limit=1`, headers()), '/orders/merchantid');
    },

    answerLimits: { min: 1, max: 2000 },

    async answerQuestion(questionId, answer) {
      const form = multipartForm([{ name: 'Answer', value: answer }]);
      await http(
        `${questionsUrl()}/${encodeURIComponent(questionId)}/answer`,
        { ...headers(), merchantId: config.merchantId, 'Content-Type': form.contentType },
        { body: form.body, once: true },
      );
    },

    async fetchQuestions(nowMs) {
      const questions: Question[] = [];
      let skipped = 0;
      for (const status of QUESTION_STATUS_CODES) {
        pages: for (let page = 1; page <= MAX_PAGES; page++) {
          const params = new URLSearchParams({ status, size: String(QUESTION_PAGE_SIZE), page: String(page), sortBy: '0', desc: 'true' });
          const body = await http(`${questionsUrl()}?${params}`, { ...headers(), merchantId: config.merchantId });
          // Canlı yanıtta görüldü: soru listesi `data` alanında gelir.
          const items = itemsOf(isObject(body) && 'data' in body ? { items: body.data, totalCount: body.totalItemCount } : body, 'soru listesi');
          for (const raw of items) {
            const question = parseHepsiburadaQuestion(raw);
            if (!question) {
              skipped++;
              continue;
            }
            // Liste yeniden eskiye sıralı; kapanmış eski sorular için tüm geçmiş okunmaz.
            if (status !== '1' && question.askedAt < nowMs - QUESTION_LOOKBACK_MS) break pages;
            questions.push(question);
          }
          if (items.length < QUESTION_PAGE_SIZE) break;
        }
      }
      return { questions, skipped, waitingIsComplete: true };
    },

    async fetchLines(): Promise<FetchResult> {
      const id = encodeURIComponent(config.merchantId);
      const lines: NormalizedLine[] = [];
      let skipped = 0;

      const add = (line: NormalizedLine | null) => {
        if (line) lines.push(line);
        else skipped++;
      };

      for (const item of await readAll(`/orders/merchantid/${id}/paymentawaiting`, AWAITING_PAGE_SIZE)) {
        add(parseAwaitingItem(item));
      }
      for (const item of await readAll(`/orders/merchantid/${id}`, ORDER_PAGE_SIZE)) {
        add(parseOpenItem(item));
      }
      const packages = await readAll(`/packages/merchantid/${id}`, PACKAGE_PAGE_SIZE, {
        timespan: String(PACKAGE_TIMESPAN_HOURS),
      });
      for (const pkg of packages) {
        const parsed = parsePackage(pkg);
        lines.push(...parsed.lines);
        skipped += parsed.skipped;
      }
      return { lines, skipped, isSnapshot: true };
    },
  };
}
