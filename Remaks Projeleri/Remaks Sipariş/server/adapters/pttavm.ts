import { randomUUID } from 'node:crypto';
import type { Adapter, FetchResult, LabelFile, NormalizedLine } from '../domain.ts';
import { PermanentError, type HttpGet } from '../http-client.ts';
import { cargoCode, fullName, isObject, istanbulParts, kurus, money, parseDate, pause, positiveInt, text } from './common.ts';

/** Servis tek sorguda en fazla 40 gün kabul ediyor; diğer pazaryerleriyle aynı 28 gün kullanılır. */
const LOOKBACK_MS = 28 * 86_400_000;
const DAY_MS = 86_400_000;

export interface PttavmConfig {
  apiKey: string;
  accessToken: string;
  baseUrl: string;
}

const queryDate = (ms: number) => {
  const { date, time } = istanbulParts(ms);
  return `${date}T${time}`;
};

/**
 * Doküman: kdvDahilToplamTutar = adet × KDV dahil birim fiyat; indirim ayrı alanda. Canlı veride indirimli
 * bir kalem henüz görülmedi; indirimin bu tutardan düşülmemiş olduğu varsayıldı.
 */
function pttavmAmount(line: Record<string, unknown>): number | null {
  const total = money(line.kdvDahilToplamTutar);
  if (total === null) return null;
  const discount = money(line.indirimToplam) ?? 0;
  return discount <= total ? kurus(total - discount) : kurus(total);
}

/**
 * PttAVM son kargo tarihini vermiyor: siparişte alan yok, üründeki tahminiKargoSuresi canlıda hep boş
 * (2026-11-18, 433 ürün). Kullanıcı kararı: sipariş tarihinden sonraki 3. iş gününün sonu (İstanbul).
 * Cumartesi ve pazar sayılmaz; resmî tatiller bilinmiyor.
 */
export const PTTAVM_SHIP_WORKDAYS = 3;
const ISTANBUL_OFFSET_MS = 3 * 3_600_000;

export function pttavmDeadline(orderDateMs: number | null): number | null {
  if (orderDateMs === null) return null;
  let dayStart = orderDateMs + ISTANBUL_OFFSET_MS;
  dayStart -= dayStart % DAY_MS;
  let left = PTTAVM_SHIP_WORKDAYS;
  while (left > 0) {
    dayStart += DAY_MS;
    const weekday = new Date(dayStart).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left--;
  }
  return dayStart + DAY_MS - 1 - ISTANBUL_OFFSET_MS;
}

export function parsePttavmOrder(order: unknown): { lines: NormalizedLine[]; skipped: number } {
  if (!isObject(order) || !Array.isArray(order.siparisUrunler)) return { lines: [], skipped: 1 };
  const orderNumber = text(order.siparisNo);
  const single = order.siparisUrunler.length === 1;
  const orderDate = parseDate(order.islemTarihi);

  const lines: NormalizedLine[] = [];
  let skipped = 0;
  for (const line of order.siparisUrunler) {
    const lineId = isObject(line) ? text(line.lineItemId) : '';
    const quantity = isObject(line) ? positiveInt(line.toplamIslemAdedi) : null;
    if (!isObject(line) || !orderNumber || !lineId || quantity === null) {
      skipped++;
      continue;
    }
    // Stok kodu sipariş düzeyinde geliyor; çok ürünlü siparişte hangi ürüne ait olduğu belli değil.
    const stockCode = text(line.urunKodu) || (single ? text(order.urunKodu) : '') || text(line.urunBarkod);
    lines.push({
      marketplace: 'pttavm',
      packageId: orderNumber,
      lineId,
      orderNumber,
      rawStockCode: stockCode,
      productName: text(line.urun) || (single ? text(order.urunAdi) : ''),
      customerName: fullName(order.musteriAdi, order.musteriSoyadi),
      // Dokümandaki yanıtta kargo firması adı yok.
      cargoCompany: '',
      cargoCode: cargoCode(order.kargoBarkod),
      quantity,
      amountKurus: pttavmAmount(line),
      // Doküman null statüden söz ediyor; kalem gizlenmez, "Tanınmayan" olarak görünür.
      rawStatus: text(line.siparisDurumu) || 'belirsiz',
      deadlineAt: pttavmDeadline(orderDate),
      extensionDeadlineAt: null,
      orderDate,
      sourceModifiedAt: null,
    });
  }
  return { lines, skipped };
}

/** Kargo entegrasyonu servisleri ayrı adreste (doküman: developers.pttavm.com/tr/kargo-entegrasyonu). */
export const PTTAVM_SHIPMENT_URL = 'https://shipment.pttavm.com/api/v1';
/** Barkod oluşturma sıraya alınır; sonucu bu kadar bekleriz, sonra kullanıcıya "biraz sonra tekrar" deriz. */
const BARCODE_POLL_TRIES = 10;
const BARCODE_POLL_MS = 2_000;
/** Bekleyen barkod işleminin numarası bu süre saklanır; tekrar denemede ikinci barkod açılmaz. */
const PENDING_KEEP_MS = 3_600_000;

/** Sipariş detayındaki kargo barkodları. Canlıda görüldü (2026-11-26): {"barcodes":[{"barcode":"...","type":"KARGO"}]}; barkodsuz siparişte boş dizi. */
export function pttavmOrderBarcodes(body: unknown): string[] {
  const order = Array.isArray(body) ? body[0] : body;
  if (!isObject(order) || !Array.isArray(order.barcodes)) return [];
  return order.barcodes
    .filter((b): b is Record<string, unknown> => isObject(b) && Boolean(text(b.barcode)) && (!text(b.type) || text(b.type).toUpperCase() === 'KARGO'))
    .map((b) => text(b.barcode));
}

/** Depo listesi: {"data":[{"id":12345,"name":"..."}],"status":true}. */
export function pttavmWarehouses(body: unknown): number[] {
  if (!isObject(body) || !Array.isArray(body.data)) return [];
  return body.data.map((d) => (isObject(d) ? Number(d.id) : NaN)).filter((id) => Number.isInteger(id) && id > 0);
}

export type PttavmBarcodeState = { state: 'completed'; barcodes: string[] } | { state: 'pending' } | { state: 'error'; message: string };

/** Barkod oluşturma kontrolü: {"status":"completed"|"pending"|"error","data":[{"order_id","barcodes":[...]}],"error":""}. */
export function pttavmBarcodeState(body: unknown, orderId: string): PttavmBarcodeState {
  if (!isObject(body)) return { state: 'pending' };
  const status = text(body.status).toLowerCase();
  if (status === 'error') return { state: 'error', message: text(body.error) || 'PttAVM barkodu oluşturamadı' };
  if (status !== 'completed') return { state: 'pending' };
  const barcodes = (Array.isArray(body.data) ? body.data : [])
    .filter((d): d is Record<string, unknown> => isObject(d) && text(d.order_id) === orderId && Array.isArray(d.barcodes))
    .flatMap((d) => (d.barcodes as unknown[]).map((b) => text(b)).filter(Boolean));
  return barcodes.length > 0
    ? { state: 'completed', barcodes: [...new Set(barcodes)] }
    : { state: 'error', message: text(body.error) || 'PttAVM işlemi bitirdi ama barkod vermedi' };
}

/** Etiket servisi type "zpl" ile düz ZPL metni veriyor (canlıda 2026-11-26: ^PW812 ^LL1218, 100 × 150 mm, Türkçe harfler ASCII). */
export function pttavmLabelFile(body: unknown): LabelFile {
  const value = typeof body === 'string' ? body.trim() : '';
  if (!/\^XA/i.test(value) || !/\^XZ/i.test(value)) throw new PermanentError('PttAVM etiketi beklenen biçimde (ZPL) gelmedi');
  return { kind: 'zpl', data: value };
}

export function createPttavmAdapter(config: PttavmConfig, http: HttpGet, pollMs: number = BARCODE_POLL_MS): Adapter {
  const headers = () => ({
    'Api-Key': config.apiKey,
    'access-token': config.accessToken,
    'X-Correlation-Id': randomUUID(),
    'Content-Type': 'application/json',
  });
  let warehouseId: number | null = null;
  /** Sipariş → barkod işlem numarası; sonuç beklenirken tekrar basılırsa aynı işlem izlenir. */
  const pending = new Map<string, { trackingId: string; at: number }>();

  async function warehouse(): Promise<number> {
    if (warehouseId !== null) return warehouseId;
    const ids = pttavmWarehouses(await http(`${PTTAVM_SHIPMENT_URL}/get-warehouse`, headers(), { body: '{}' }));
    if (ids.length === 0) throw new PermanentError('PttAVM mağazada depo tanımlı değil; barkod depoya göre açılıyor. PttAVM satıcı panelinden depo ekleyin');
    if (ids.length > 1) {
      throw new PermanentError(`PttAVM'de ${ids.length} depo var; panel hangisinden gönderileceğini bilmiyor. Bu siparişin barkodunu PttAVM satıcı panelinden açın`);
    }
    warehouseId = ids[0]!;
    return warehouseId;
  }

  /** Barkodu açar ve sonucunu bekler. Barkod hazır olmazsa işlem numarası saklanır; tekrar denemede yeni barkod açılmaz. */
  async function createBarcodes(orderId: string, nowMs: number): Promise<string[]> {
    let job = pending.get(orderId);
    if (!job || nowMs - job.at > PENDING_KEEP_MS) {
      const created = await http(`${PTTAVM_SHIPMENT_URL}/create-barcode`, headers(), {
        body: JSON.stringify({ orders: [{ order_id: orderId, warehouse_id: await warehouse() }] }),
        once: true,
      });
      const trackingId = isObject(created) ? text(created.tracking_id) : '';
      if (!trackingId) {
        const said = isObject(created) ? text(created.message) : '';
        throw new PermanentError(
          `PttAVM barkod isteğine işlem numarası vermedi${said ? ` ("${said}")` : ''}. Birkaç dakika sonra tekrar deneyin; panel önce açılmış barkodu arar`,
        );
      }
      job = { trackingId, at: nowMs };
      pending.set(orderId, job);
    }
    for (let i = 0; i < BARCODE_POLL_TRIES; i++) {
      if (i > 0) await pause(pollMs);
      const result = pttavmBarcodeState(
        await http(`${PTTAVM_SHIPMENT_URL}/barcode-status`, headers(), { body: JSON.stringify({ tracking_id: job.trackingId }) }),
        orderId,
      );
      if (result.state === 'completed') {
        pending.delete(orderId);
        return result.barcodes;
      }
      if (result.state === 'error') {
        pending.delete(orderId);
        throw new PermanentError(`PttAVM barkodu açmadı: ${result.message}`);
      }
    }
    throw new PermanentError('PttAVM barkodu hâlâ hazırlıyor. Bir dakika sonra yeniden yazdırın; ikinci barkod açılmaz');
  }

  async function search(startMs: number, endMs: number): Promise<unknown[]> {
    const params = new URLSearchParams({
      startDate: queryDate(startMs),
      endDate: queryDate(endMs),
      isActiveOrders: 'false',
    });
    const body = await http(`${config.baseUrl}/api/v1/orders/search?${params}`, headers());
    if (!Array.isArray(body)) {
      throw new PermanentError('PttAVM yanıtında sipariş listesi yok; API biçimi değişmiş olabilir');
    }
    return body;
  }

  return {
    marketplace: 'pttavm',
    supportsHistory: true,
    isConfigured: () => Boolean(config.apiKey && config.accessToken),

    /**
     * Kargo etiketi: önce siparişte açılmış barkod aranır (tekrar basımda yeni barkod açılmaz). Yoksa barkod açılır
     * (PttAVM'ye yazar: sipariş "Gönderime hazır"a geçer), sonra her barkodun ZPL etiketi alınır.
     */
    async fetchLabel({ packageId }) {
      const orderId = packageId;
      let barcodes = pttavmOrderBarcodes(await http(`${config.baseUrl}/api/v1/orders/${encodeURIComponent(orderId)}`, headers()));
      if (barcodes.length === 0) barcodes = await createBarcodes(orderId, Date.now());
      const files: LabelFile[] = [];
      for (const barcode of barcodes) {
        const body = await http(`${PTTAVM_SHIPMENT_URL}/get-barcode-tag`, headers(), {
          body: JSON.stringify({ barcode, order_id: orderId, type: 'zpl' }),
          text: true,
        });
        files.push(pttavmLabelFile(body));
      }
      return { files, note: null };
    },

    async testConnection(nowMs) {
      await search(nowMs - DAY_MS, nowMs);
    },

    async fetchLines(nowMs): Promise<FetchResult> {
      const lines: NormalizedLine[] = [];
      let skipped = 0;
      for (const order of await search(nowMs - LOOKBACK_MS, nowMs + 5 * 60_000)) {
        const parsed = parsePttavmOrder(order);
        lines.push(...parsed.lines);
        skipped += parsed.skipped;
      }
      return { lines, skipped, isSnapshot: false };
    },
  };
}
