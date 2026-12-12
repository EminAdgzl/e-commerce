import type { DatabaseSync } from 'node:sqlite';
import { marketplaceErrorText } from './cargo.ts';
import { baseMarketplace, BASE_LABEL, TRENDYOL_PICKABLE, type Marketplace } from './domain.ts';
import { PermanentError } from './http-client.ts';

/**
 * Trendyol "Toplanmaya Başlandı" (Picking) bildirimi. Ortak etiket, pakete Picking ya da Invoiced statüsü
 * beslendikten sonra istenmeli (Trendyol dokümanı ve 2026-11-21 Trendyol yanıtı: "paketleme statüsünün beslenmesi").
 * Servis: PUT .../order/sellers/{sellerId}/shipment-packages/{packageId}, gövde {lines:[{lineId,quantity}], params:{}, status:"Picking"}.
 * Statü yalnızca ileri gider; geri alınamaz. Bu yüzden her paket tek kez gönderilir.
 */

/** Tek istekte en fazla bu kadar paket; panel büyük seçimi parça parça gönderir. */
export const PICKING_BATCH_MAX = 20;
/** Kabul edilen ya da yanıtı gelmeyen bildirimden sonra aynı pakete bu süre içinde yenisi gönderilmez. */
export const PICKING_REPEAT_MS = 30 * 60_000;
/** Ekrandaki "toplamaya alındı" bilgisi bu kadar geriye bakar. */
export const PICKING_HISTORY_MS = 3 * 24 * 3_600_000;

export type PickingLogResult = 'ok' | 'hata' | 'belirsiz';
export type PickingItemStatus = PickingLogResult | 'atlandi';

export interface PickingItemResult {
  marketplace: Marketplace;
  packageId: string;
  orderNumber: string;
  status: PickingItemStatus;
  message: string;
}

export interface PickingRecord {
  marketplace: Marketplace;
  packageId: string;
  orderNumber: string;
  at: number;
  actor: string;
  result: PickingLogResult;
  error: string | null;
}

export interface PickingLine {
  lineId: string;
  quantity: number;
}

/** Trendyol paket statülerinin ekrandaki adı (satıcı paneliyle aynı sözler). */
const TRENDYOL_STATUS_TEXT: Record<string, string> = {
  Created: 'Yeni',
  ReadyToShip: 'Yeni',
  Picking: 'Toplanıyor (işleme alındı)',
  Invoiced: 'Faturalandı',
  Shipped: 'Kargoda',
  Delivered: 'Teslim edildi',
  Cancelled: 'İptal',
  UnDelivered: 'Teslim edilemedi',
  Returned: 'İade',
  UnSupplied: 'Tedarik edilemedi',
  Awaiting: 'Ödeme bekleniyor',
};

export const trendyolStatusText = (raw: string) => TRENDYOL_STATUS_TEXT[raw] ?? raw;

export function logPicking(db: DatabaseSync, r: PickingRecord): void {
  db.prepare(`
    INSERT INTO picking_updates (marketplace, package_id, order_number, at, actor, result, error)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(r.marketplace, r.packageId, r.orderNumber, r.at, r.actor, r.result, r.error);
}

interface PickingRow {
  marketplace: Marketplace;
  package_id: string;
  order_number: string;
  at: number;
  actor: string;
  result: PickingLogResult;
  error: string | null;
}

const toRecord = (r: PickingRow): PickingRecord => ({
  marketplace: r.marketplace,
  packageId: r.package_id,
  orderNumber: r.order_number,
  at: r.at,
  actor: r.actor,
  result: r.result,
  error: r.error,
});

/** Her paketin son bildirimi (son 3 gün). */
export function recentPickings(db: DatabaseSync, nowMs: number): PickingRecord[] {
  const rows = db
    .prepare(`
      SELECT p.* FROM picking_updates p
      WHERE p.at > ? AND p.id = (
        SELECT MAX(id) FROM picking_updates x WHERE x.marketplace = p.marketplace AND x.package_id = p.package_id
      )
      ORDER BY p.at DESC
    `)
    .all(nowMs - PICKING_HISTORY_MS) as unknown as PickingRow[];
  return rows.map(toRecord);
}

/**
 * İstekten önce yerel denetim. Yalnızca Trendyol'da "Yeni" (Created/ReadyToShip) statüsündeki açık kalemler gönderilir;
 * zaten toplanan, faturalanan ya da az önce gönderilen paket Trendyol'a hiç sorulmaz. skip null ise gönderilebilir.
 */
export function pickingPrecheck(
  db: DatabaseSync,
  marketplace: Marketplace,
  packageId: string,
  nowMs: number,
): { orderNumber: string; lines: PickingLine[]; skip: string | null } {
  if (baseMarketplace(marketplace) !== 'trendyol') {
    return { orderNumber: '', lines: [], skip: 'Toplamaya alma bildirimi yalnızca Trendyol mağazalarında var.' };
  }
  const rows = db
    .prepare(`
      SELECT line_id, quantity, raw_status, order_number, panel_status IN ('ONAY_BEKLIYOR', 'ISLEMDE') AS open
      FROM order_lines WHERE marketplace = ? AND package_id = ?
    `)
    .all(marketplace, packageId) as Array<{ line_id: string; quantity: number; raw_status: string; order_number: string; open: number }>;
  const orderNumber = rows[0]?.order_number ?? '';
  if (rows.length === 0) return { orderNumber, lines: [], skip: 'Paket panelde bulunamadı. Liste yenilenince tekrar deneyin.' };
  const open = rows.filter((r) => r.open === 1);
  if (open.length === 0) return { orderNumber, lines: [], skip: 'Paket artık açık değil (kargoya verilmiş, teslim edilmiş ya da iptal).' };
  const fresh = open.filter((r) => TRENDYOL_PICKABLE.has(r.raw_status));
  if (fresh.length === 0) {
    return { orderNumber, lines: [], skip: `Zaten işleme alınmış; Trendyol statüsü: ${trendyolStatusText(open[0]!.raw_status)}.` };
  }
  const last = db
    .prepare(`SELECT result, at FROM picking_updates WHERE marketplace = ? AND package_id = ? ORDER BY id DESC LIMIT 1`)
    .get(marketplace, packageId) as { result: PickingLogResult; at: number } | undefined;
  if (last && last.result !== 'hata' && nowMs - last.at < PICKING_REPEAT_MS) {
    return {
      orderNumber,
      lines: [],
      skip:
        last.result === 'ok'
          ? 'Az önce toplamaya alındı; Trendyol listesine yansıması bekleniyor.'
          : 'Az önce gönderildi ama yanıt gelmedi; ikinci kez gönderilmedi. Liste yenilenince statüsü görünür.',
    };
  }
  if (!fresh.every((r) => /^\d{1,19}$/.test(r.line_id) && Number.isInteger(r.quantity) && r.quantity > 0)) {
    return { orderNumber, lines: [], skip: 'Paketin kalem bilgisi eksik; liste yenilenince tekrar deneyin.' };
  }
  return { orderNumber, lines: fresh.map((r) => ({ lineId: r.line_id, quantity: r.quantity })), skip: null };
}

export function describePickingError(error: unknown, marketplace: Marketplace): { result: PickingLogResult; message: string } {
  const market = BASE_LABEL[baseMarketplace(marketplace)];
  const text = (error as Error)?.message ?? '';
  if (error instanceof PermanentError) {
    if (text.startsWith('Pazaryeri API')) {
      return { result: 'hata', message: `${market} bu işlem için yetki vermedi. API bilgilerinin sipariş yazma yetkisi olduğunu kontrol edin.` };
    }
    const status = /\((\d{3})\)/.exec(text)?.[1];
    const reason = marketplaceErrorText(error.detail);
    return { result: 'hata', message: `${market} kabul etmedi${status ? ` (hata ${status})` : ''}: ${reason || 'açıklama gelmedi'}. Statü değişmedi.` };
  }
  if (text.includes('(429)')) return { result: 'hata', message: `${market} istek sınırına takıldı. Bir dakika sonra tekrar deneyin.` };
  return {
    result: 'belirsiz',
    message: `${market} yanıt vermedi; bildirim iletilmiş olabilir. Panel ikinci kez göndermez; birkaç dakika sonra listede statüsüne bakın.`,
  };
}
