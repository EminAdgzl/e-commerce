import type { DatabaseSync } from 'node:sqlite';
import { marketplaceErrorText } from './cargo.ts';
import { baseMarketplace, BASE_LABEL, SPLIT_UNSUPPORTED, splitSupportOf, type Marketplace, type SplitGroup } from './domain.ts';
import { PermanentError } from './http-client.ts';

/** Bir pakette en fazla bu kadar yeni paket istenir. */
export const SPLIT_MAX_PACKAGES = 20;
/** Kabul edilen ya da sonucu belirsiz bölme isteğinden sonra paket bu süre yeniden bölünmez (Trendyol yeni paketleri geç oluşturuyor). */
export const SPLIT_REPEAT_MS = 30 * 60_000;
export const SPLIT_HISTORY_MS = 3 * 24 * 3_600_000;

export type SplitLogResult = 'ok' | 'hata' | 'belirsiz';

export interface SplitRecord {
  marketplace: Marketplace;
  packageId: string;
  orderNumber: string;
  /** Paket başına "satır:adet" listesi; ilk grup paketin kalanıdır. */
  plan: SplitGroup[];
  at: number;
  actor: string;
  result: SplitLogResult;
  error: string | null;
}

interface SplitRow {
  marketplace: Marketplace;
  package_id: string;
  order_number: string;
  plan: string;
  at: number;
  actor: string;
  result: SplitLogResult;
  error: string | null;
}

const toRecord = (r: SplitRow): SplitRecord => ({
  marketplace: r.marketplace,
  packageId: r.package_id,
  orderNumber: r.order_number,
  plan: JSON.parse(r.plan) as SplitGroup[],
  at: r.at,
  actor: r.actor,
  result: r.result,
  error: r.error,
});

export function logSplit(db: DatabaseSync, r: SplitRecord): void {
  db.prepare(`
    INSERT INTO package_splits (marketplace, package_id, order_number, plan, at, actor, result, error)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(r.marketplace, r.packageId, r.orderNumber, JSON.stringify(r.plan), r.at, r.actor, r.result, r.error);
}

/** Son 3 günün bölme denemeleri, yeniden eskiye. */
export function splitLog(db: DatabaseSync, nowMs: number, limit = 60): SplitRecord[] {
  return (db.prepare('SELECT * FROM package_splits WHERE at > ? ORDER BY id DESC LIMIT ?').all(nowMs - SPLIT_HISTORY_MS, limit) as unknown as SplitRow[]).map(toRecord);
}

interface PackageLine {
  lineId: string;
  quantity: number;
  orderNumber: string;
  rawStatus: string;
  open: boolean;
}

function packageLines(db: DatabaseSync, marketplace: Marketplace, packageId: string): PackageLine[] {
  return (
    db
      .prepare(`
        SELECT line_id, quantity, order_number, raw_status, panel_status IN ('ONAY_BEKLIYOR', 'ISLEMDE') AS open
        FROM order_lines WHERE marketplace = ? AND package_id = ? AND package_id != ''
      `)
      .all(marketplace, packageId) as Array<{ line_id: string; quantity: number; order_number: string; raw_status: string; open: number }>
  ).map((r) => ({ lineId: r.line_id, quantity: r.quantity, orderNumber: r.order_number, rawStatus: r.raw_status, open: r.open === 1 }));
}

/**
 * Bölme planını paketin kayıtlı kalemlerine göre denetler. Plan pakette ne varsa hepsini, her adedi bir kez
 * dağıtmalı; en az iki dolu paket olmalı. Hata yoksa boş grupları atılmış planı döndürür.
 */
export function checkSplitPlan(
  db: DatabaseSync,
  marketplace: Marketplace,
  packageId: string,
  rawPlan: unknown,
): { plan: SplitGroup[]; orderNumber: string } | string {
  const support = splitSupportOf(marketplace);
  if (!support) {
    const base = baseMarketplace(marketplace);
    return SPLIT_UNSUPPORTED[base] ?? `${BASE_LABEL[base] ?? 'Bu pazaryeri'} paket bölmeyi API ile sunmuyor.`;
  }
  const lines = packageLines(db, marketplace, packageId);
  if (lines.length === 0) return 'Paket panelde bulunamadı. Liste yenilenince tekrar deneyin.';
  if (lines.some((l) => !l.open)) return 'Paket artık açık değil (kargoya verilmiş, bölünmüş ya da iptal). Bölünmedi.';
  if (support.statuses && lines.some((l) => !support.statuses!.includes(l.rawStatus))) return support.statusNote ?? 'Paket bu durumda bölünemez.';
  if (!Array.isArray(rawPlan)) return 'Geçersiz bölme planı';

  const plan: SplitGroup[] = [];
  const used = new Map<string, number>();
  for (const rawGroup of rawPlan) {
    if (!Array.isArray(rawGroup)) return 'Geçersiz bölme planı';
    const group: SplitGroup = [];
    for (const item of rawGroup as Array<Record<string, unknown>>) {
      const lineId = typeof item?.lineId === 'string' ? item.lineId : '';
      const quantity = Number(item?.quantity);
      if (!lines.some((l) => l.lineId === lineId)) return 'Planda bu pakete ait olmayan bir ürün var.';
      if (!Number.isInteger(quantity) || quantity < 0) return 'Adetler tam sayı olmalı.';
      if (quantity === 0) continue;
      group.push({ lineId, quantity });
      used.set(lineId, (used.get(lineId) ?? 0) + quantity);
    }
    if (group.length > 0) plan.push(group);
  }
  for (const line of lines) {
    if ((used.get(line.lineId) ?? 0) !== line.quantity) return 'Her ürünün bütün adetleri paketlere dağıtılmalı; eksik ya da fazla adet var.';
  }
  if (plan.length < 2) return 'En az iki dolu paket olmalı.';
  if (plan.length > SPLIT_MAX_PACKAGES) return `Bir paket en fazla ${SPLIT_MAX_PACKAGES} pakete bölünebilir.`;
  // İdefix kalem bazlı böler: bir kalemin adetleri farklı paketlere dağıtılamaz.
  if (!support.quantity && lines.some((l) => plan.filter((g) => g.some((i) => i.lineId === l.lineId)).length > 1)) {
    return `${BASE_LABEL[baseMarketplace(marketplace)]} adet bazlı bölmeyi desteklemiyor; her ürün bütün olarak tek pakete gitmeli.`;
  }
  if (support.numericLineId && lines.some((l) => !/^\d+$/.test(l.lineId))) return 'Ürün satır numarası okunamadı; bu paket panelden bölünemez.';
  return { plan, orderNumber: lines[0]!.orderNumber };
}

/** Az önce bölme isteği gönderilen paket yeni paketler oluşana kadar yeniden gönderilmez. */
export function recentSplit(db: DatabaseSync, marketplace: Marketplace, packageId: string, nowMs: number): SplitRecord | null {
  const row = db
    .prepare(`SELECT * FROM package_splits WHERE marketplace = ? AND package_id = ? AND result != 'hata' AND at > ? ORDER BY id DESC LIMIT 1`)
    .get(marketplace, packageId, nowMs - SPLIT_REPEAT_MS) as unknown as SplitRow | undefined;
  return row ? toRecord(row) : null;
}

/**
 * Trendyol'a gönderilecek gövde: ilk grup paketin kalanı olur, gönderilmez. Trendyol listede olmayan adetleri
 * kendiliğinden ayrı bir pakete koyuyor; paketin tamamını göndermek reddedilebiliyor.
 */
export function trendyolSplitBody(plan: SplitGroup[]): { splitPackages: Array<{ packageDetails: Array<{ orderLineId: number; quantities: number }> }> } {
  return {
    splitPackages: plan.slice(1).map((group) => ({
      packageDetails: group.map((item) => ({ orderLineId: Number(item.lineId), quantities: item.quantity })),
    })),
  };
}

export function describeSplitError(error: unknown, market = 'Trendyol'): { result: SplitLogResult; message: string } {
  const message = (error as Error)?.message ?? '';
  if (error instanceof PermanentError) {
    if (message.startsWith('Pazaryeri API')) {
      return { result: 'hata', message: `${market} bu işlem için yetki vermedi. API bilgilerinin sipariş yazma yetkisi olduğunu kontrol edin. Bölünmedi.` };
    }
    const status = /\((\d{3})\)/.exec(message)?.[1];
    const reason = marketplaceErrorText(error.detail);
    return { result: 'hata', message: `${market} kabul etmedi${status ? ` (hata ${status})` : ''}: ${reason || 'açıklama gelmedi'}. Bölünmedi.` };
  }
  if (message.includes('(429)')) return { result: 'hata', message: `${market} istek sınırına takıldı. Bir dakika sonra tekrar deneyin. Bölünmedi.` };
  return {
    result: 'belirsiz',
    message: `${market} yanıt vermedi; paket bölünmüş olabilir. Birkaç dakika sonra listede yeni paketlere bakın.`,
  };
}

/** n11 ile Trendyol aynı gövdeyi kullanır: ilk grup (kalan) gönderilmez, diğerleri yeni paket olur. */
export const remainderSplitBody = (plan: SplitGroup[]) => trendyolSplitBody(plan);

/** İdefix kalem bazlı böler: her yeni paket için kalem numaraları; listede olmayanlar ayrı pakette kalır. */
export function idefixSplitBody(plan: SplitGroup[]): { splitPackageDetails: Array<{ items: Array<{ id: number }> }> } {
  return { splitPackageDetails: plan.slice(1).map((group) => ({ items: group.map((item) => ({ id: Number(item.lineId) })) })) };
}

/**
 * Hepsiburada paketi bozup verilen kalemleri yeni paketlere koyar: bütün paketler (ana paket dahil) gönderilir,
 * böylece hiçbir kalem paketsiz kalmaz.
 */
export function hepsiburadaSplitBody(plan: SplitGroup[]): { packageDetails: Array<{ parcelQuantity: number; lines: Array<{ orderLineId: string; quantity: number }> }> } {
  return { packageDetails: plan.map((group) => ({ parcelQuantity: 1, lines: group.map((item) => ({ orderLineId: item.lineId, quantity: item.quantity })) })) };
}
