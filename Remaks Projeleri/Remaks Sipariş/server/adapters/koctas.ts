import type { Adapter, FetchResult, NormalizedLine } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import type { Question } from '../questions.ts';
import { cargoCode, fullName, isObject, kurus, lineAmount, money, multipartForm, PAGE_DELAY_MS, parseDate, pause, positiveInt, text } from './common.ts';

/** Mirakl sayfalamada en fazla 100 kayıt veriyor. */
const PAGE_SIZE = 100;
const MAX_PAGES = 2000;
const LOOKBACK_MS = 28 * 86_400_000;

export interface KoctasConfig {
  apiKey: string;
  baseUrl: string;
}

export function parseMiraklOrder(order: unknown): { lines: NormalizedLine[]; skipped: number } {
  if (!isObject(order) || !Array.isArray(order.order_lines)) return { lines: [], skipped: 1 };
  const orderNumber = text(order.order_id);

  const lines: NormalizedLine[] = [];
  let skipped = 0;
  for (const line of order.order_lines) {
    const lineId = isObject(line) ? text(line.order_line_id) : '';
    const quantity = isObject(line) ? positiveInt(line.quantity) : null;
    const status = isObject(line) ? text(line.order_line_state) || text(order.order_state) : '';
    if (!isObject(line) || !orderNumber || !lineId || quantity === null || !status) {
      skipped++;
      continue;
    }
    lines.push({
      marketplace: 'koctas',
      packageId: orderNumber,
      lineId,
      orderNumber,
      // offer_sku satıcının kendi tanımladığı koddur.
      rawStockCode: text(line.offer_sku) || text(line.product_shop_sku),
      productName: text(line.product_title),
      customerName: isObject(order.customer) ? fullName(order.customer.firstname, order.customer.lastname) : '',
      cargoCompany: text(order.shipping_company),
      cargoCode: cargoCode(order.shipping_tracking),
      quantity,
      // Canlı veride görüldü: price kalemin kargo hariç tutarı (price_unit × adet); total_price kargoyu da içerir.
      amountKurus: kurus(money(line.price)) ?? lineAmount(line.price_unit, quantity),
      rawStatus: status,
      deadlineAt: parseDate(order.shipping_deadline),
      extensionDeadlineAt: null,
      orderDate: parseDate(order.created_date),
      sourceModifiedAt: parseDate(order.last_updated_date),
      // Canlı veride görüldü (2026-12-02): kalemde shipped_date ve received_date (müşteri teslim aldı) geliyor.
      shippedAt: parseDate(line.shipped_date),
      deliveredAt: parseDate(line.received_date),
    });
  }
  return { lines, skipped };
}

const THREAD_TYPES = ['MMP_OFFER', 'MMP_ORDER'];
const THREAD_PAGE_SIZE = 50;

/**
 * Mirakl soruları mesaj dizisi olarak verir. Müşterinin başlattığı dizi soru sayılır; operatör
 * yazışmaları soru değildir. Müşteri adı alınmaz. Son cevap tarihi servisle gelmez.
 */
export function parseMiraklThread(thread: unknown): Question | null {
  if (!isObject(thread) || !Array.isArray(thread.messages)) return null;
  const messages = thread.messages.filter(isObject);
  const from = (m: Record<string, unknown>) => (isObject(m.from) ? text(m.from.type) : '');
  const byTime = [...messages].sort((a, b) => (parseDate(a.date_created) ?? 0) - (parseDate(b.date_created) ?? 0));
  const asked = byTime.find((m) => from(m) === 'CUSTOMER_USER');
  const questionId = text(thread.id);
  const askedAt = asked ? parseDate(asked.date_created) : null;
  if (!asked || !questionId || askedAt === null) return null;
  const answer = byTime.filter((m) => from(m) === 'SHOP_USER').pop();
  const entities = Array.isArray(thread.entities) ? thread.entities.filter(isObject) : [];
  const waiting = isObject(thread.metadata) && Boolean(thread.metadata.shop_reply_needed_since);
  return {
    marketplace: 'koctas',
    questionId,
    stockCode: '',
    productName: entities[0] ? text(entities[0].label) : '',
    productUrl: '',
    customerRef: isObject(asked.from) ? text(asked.from.id) : '',
    text: text(asked.body),
    status: waiting ? 'BEKLIYOR' : answer ? 'CEVAPLANDI' : 'KAPANDI',
    answerText: answer ? text(answer.body) : null,
    askedAt,
    answerDeadlineAt: null,
    answeredAt: answer ? parseDate(answer.date_created) : null,
  };
}

export function createKoctasAdapter(config: KoctasConfig, http: HttpGet, delayMs: number = PAGE_DELAY_MS): Adapter {
  const headers = () => ({ Authorization: config.apiKey });

  async function readThreads(entityType: string, sinceMs: number): Promise<unknown[]> {
    const all: unknown[] = [];
    let pageToken = '';
    for (let page = 0; page < MAX_PAGES; page++) {
      const params = new URLSearchParams(
        pageToken
          ? { page_token: pageToken }
          : { entity_type: entityType, updated_since: new Date(sinceMs).toISOString(), with_messages: 'true', limit: String(THREAD_PAGE_SIZE) },
      );
      const body = await http(`${config.baseUrl}/api/inbox/threads?${params}`, headers());
      if (!isObject(body) || !Array.isArray(body.data)) {
        throw new PermanentError('Koçtaş mesaj yanıtında liste yok; API biçimi değişmiş olabilir');
      }
      all.push(...body.data);
      pageToken = text(body.next_page_token);
      await pause(delayMs);
      if (!pageToken) return all;
    }
    throw new PermanentError(`Koçtaş mesajları için ${MAX_PAGES} sayfa sınırı aşıldı, veri eksik kalırdı`);
  }

  async function listPage(query: Record<string, string>, offset: number, max: number) {
    const params = new URLSearchParams({ ...query, offset: String(offset), max: String(max) });
    const body = await http(`${config.baseUrl}/api/orders?${params}`, headers());
    if (!isObject(body) || !Array.isArray(body.orders)) {
      throw new PermanentError('Koçtaş yanıtında sipariş listesi yok; API biçimi değişmiş olabilir');
    }
    return { orders: body.orders as unknown[], total: positiveInt(body.total_count) ?? 0 };
  }

  return {
    marketplace: 'koctas',
    supportsHistory: true,
    isConfigured: () => Boolean(config.apiKey),

    async testConnection() {
      await listPage({}, 0, 1);
    },

    // Dokümanda cevap uzunluğu yok; diğer pazaryerlerindeki üst sınır kullanıldı.
    answerLimits: { min: 1, max: 2000 },

    async answerQuestion(threadId, answer) {
      const url = `${config.baseUrl}/api/inbox/threads/${encodeURIComponent(threadId)}`;
      const thread = await http(url, headers());
      const participants = isObject(thread) && Array.isArray(thread.authorized_participants) ? thread.authorized_participants : [];
      const customer = participants.find((p: unknown) => isObject(p) && text(p.type) === 'CUSTOMER') as Record<string, unknown> | undefined;
      const id = customer ? text(customer.id) : '';
      const form = multipartForm([
        {
          name: 'message_input',
          contentType: 'application/json',
          value: JSON.stringify({ body: answer, to: [{ type: 'CUSTOMER', ...(id ? { id } : {}) }] }),
        },
      ]);
      await http(`${url}/message`, { ...headers(), 'Content-Type': form.contentType }, { body: form.body, once: true });
    },

    async fetchQuestions(nowMs) {
      const questions: Question[] = [];
      for (const type of THREAD_TYPES) {
        for (const thread of await readThreads(type, nowMs - LOOKBACK_MS)) {
          const question = parseMiraklThread(thread);
          if (question) questions.push(question);
        }
      }
      return { questions, skipped: 0 };
    },

    async fetchLines(nowMs): Promise<FetchResult> {
      const lines: NormalizedLine[] = [];
      let skipped = 0;

      // İlk sorgu son 28 günde değişenleri, ikincisi daha eski ama hâlâ açık siparişleri getirir.
      const queries: Array<Record<string, string>> = [
        { start_update_date: new Date(nowMs - LOOKBACK_MS).toISOString() },
        { order_state_codes: 'WAITING_ACCEPTANCE,SHIPPING' },
      ];
      for (const query of queries) {
        let finished = false;
        for (let page = 0; page < MAX_PAGES && !finished; page++) {
          const offset = page * PAGE_SIZE;
          const { orders, total } = await listPage(query, offset, PAGE_SIZE);
          for (const order of orders) {
            const parsed = parseMiraklOrder(order);
            lines.push(...parsed.lines);
            skipped += parsed.skipped;
          }
          finished = orders.length === 0 || offset + orders.length >= total;
          await pause(delayMs);
        }
        if (!finished) throw new PermanentError(`Koçtaş için ${MAX_PAGES} sayfa sınırı aşıldı, veri eksik kalırdı`);
      }
      return { lines, skipped, isSnapshot: false };
    },
  };
}
