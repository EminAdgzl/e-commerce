import type { BoardGroup } from '../../server/board.ts';
import {
  baseMarketplace,
  cargoProviderOf,
  splitSupportOf,
  type BaseMarketplace,
  type CargoProviderCode,
  type Marketplace,
  type SplitGroup,
  type SplitSupport,
} from '../../server/domain.ts';

/** Bir paket en fazla bu kadar pakete bölünür (sunucudaki sınırla aynı). */
export const SPLIT_MAX_PACKAGES = 20;

export interface SplitLineView {
  lineId: string;
  productName: string;
  sku: string;
  quantity: number;
}

export interface SplitRow {
  key: string;
  marketplace: Marketplace;
  base: BaseMarketplace;
  support: SplitSupport;
  /** Pazaryeri bu durumdaki paketi bölmüyorsa sebebi (ör. n11 yalnızca Picking); bölünebiliyorsa null. */
  blockReason: string | null;
  packageId: string;
  orderNumber: string;
  customerName: string;
  cargoCompany: string;
  carrier: CargoProviderCode | null;
  deadlineAt: number | null;
  late: boolean;
  lines: SplitLineView[];
  units: number;
}

/** Bölme planı: plan[paket][kalem] = adet. Paket 0 ana pakettir; kalan adetler oraya düşer. */
export type Plan = number[][];

const isOpen = (status: string) => status === 'ONAY_BEKLIYOR' || status === 'ISLEMDE';

/**
 * Bölme desteklenen pazaryerlerinin açık paketleri (yeni oluşan tek adetli paketler dahil), sipariş numarasına göre.
 * Hepsiburada'da paketlenmemiş kalemin paketi yoktur, listeye girmez.
 */
export function openSplitPackages(groups: BoardGroup[]): Map<string, SplitRow[]> {
  const byKey = new Map<string, SplitRow & { statuses: Set<string> }>();
  for (const group of groups) {
    for (const line of group.lines) {
      const support = splitSupportOf(line.marketplace);
      if (!support || !line.packageId || !isOpen(line.panelStatus)) continue;
      const key = `${line.marketplace}|${line.packageId}`;
      let row = byKey.get(key);
      if (!row) {
        row = {
          key,
          marketplace: line.marketplace,
          base: baseMarketplace(line.marketplace),
          support,
          blockReason: null,
          statuses: new Set(),
          packageId: line.packageId,
          orderNumber: line.orderNumber,
          customerName: line.customerName,
          cargoCompany: line.cargoCompany,
          carrier: cargoProviderOf(line.cargoCompany),
          deadlineAt: line.deadlineAt,
          late: false,
          lines: [],
          units: 0,
        };
        byKey.set(key, row);
      }
      row.lines.push({ lineId: line.lineId, productName: line.productName, sku: line.rawStockCode || group.sku, quantity: line.quantity });
      row.statuses.add(line.rawStatus);
      row.units += line.quantity;
      if (line.urgency === 'GECIKMIS') row.late = true;
      if (line.deadlineAt !== null && (row.deadlineAt === null || line.deadlineAt < row.deadlineAt)) row.deadlineAt = line.deadlineAt;
    }
  }
  const byOrder = new Map<string, SplitRow[]>();
  for (const { statuses, ...row } of byKey.values()) {
    const allowed = row.support.statuses;
    if (allowed && [...statuses].some((s) => !allowed.includes(s))) row.blockReason = row.support.statusNote ?? 'Paket bu durumda bölünemez.';
    byOrder.set(`${row.marketplace}|${row.orderNumber}`, [...(byOrder.get(`${row.marketplace}|${row.orderNumber}`) ?? []), row]);
  }
  return byOrder;
}

/**
 * Bölünebilir paketler: en az 2 adet; kalem bazlı bölen pazaryerinde (İdefix) en az 2 ürün.
 * Durumu uygun olmayan paket sebebiyle listede kalır. Son tarihi yakın olan üstte.
 */
export function splittablePackages(groups: BoardGroup[]): SplitRow[] {
  return [...openSplitPackages(groups).values()]
    .flat()
    .filter((row) => row.units >= 2 && (row.support.quantity || row.lines.length >= 2))
    .sort((a, b) => (a.deadlineAt ?? Infinity) - (b.deadlineAt ?? Infinity) || a.orderNumber.localeCompare(b.orderNumber));
}

/** Başlangıç: her şey ana pakette, boş ikinci paket. */
export function startPlan(lines: SplitLineView[]): Plan {
  return [lines.map((l) => l.quantity), lines.map(() => 0)];
}

/** Her adet ayrı paket; adet sayısı sınırı aşarsa ya da pazaryeri adet bazlı bölmüyorsa null. */
export function planEachUnit(lines: SplitLineView[], quantity = true): Plan | null {
  const units = lines.reduce((sum, l) => sum + l.quantity, 0);
  if (units < 2 || units > SPLIT_MAX_PACKAGES) return null;
  if (!quantity && lines.some((l) => l.quantity > 1)) return null;
  const plan: Plan = [];
  lines.forEach((line, j) => {
    for (let k = 0; k < line.quantity; k++) plan.push(lines.map((_, x) => (x === j ? 1 : 0)));
  });
  return plan;
}

/** Her ürün (kalem) ayrı paket, adetleriyle; tek kalemli pakette null. */
export function planEachLine(lines: SplitLineView[]): Plan | null {
  if (lines.length < 2 || lines.length > SPLIT_MAX_PACKAGES) return null;
  return lines.map((line, j) => lines.map((_, x) => (x === j ? line.quantity : 0)));
}

/** Ana paketin adetleri: her kalemin toplamından diğer paketlere verilenler düşülür. */
export function withRemainder(plan: Plan, lines: SplitLineView[]): Plan {
  const rest = lines.map((line, j) => line.quantity - plan.slice(1).reduce((sum, pkg) => sum + (pkg[j] ?? 0), 0));
  return [rest, ...plan.slice(1)];
}

/** Planın sorunu; yoksa null. quantity false ise (İdefix) bir ürün bütün olarak tek pakette olmalı. */
export function planProblem(plan: Plan, lines: SplitLineView[], quantity = true): string | null {
  if (plan.some((pkg) => pkg.some((n) => !Number.isInteger(n) || n < 0))) return 'Bir üründe paketlere verilen adet toplamı siparişteki adedi aşıyor.';
  const filled = plan.filter((pkg) => pkg.some((n) => n > 0)).length;
  if (filled < 2) return 'En az iki pakete ürün koyun.';
  if (filled > SPLIT_MAX_PACKAGES) return `En fazla ${SPLIT_MAX_PACKAGES} paket olabilir.`;
  for (let j = 0; j < lines.length; j++) {
    if (plan.reduce((sum, pkg) => sum + (pkg[j] ?? 0), 0) !== lines[j]!.quantity) return 'Her ürünün bütün adetleri paketlere dağıtılmalı.';
    if (!quantity && plan.filter((pkg) => (pkg[j] ?? 0) > 0).length > 1) return 'Bu pazaryeri adet bazlı bölmüyor; her ürün bütün olarak tek pakete gitmeli.';
  }
  return null;
}

/** Sunucuya giden plan: boş paketler atılır, ana paket ilk sırada kalır. */
export function planToGroups(plan: Plan, lines: SplitLineView[]): SplitGroup[] {
  return plan
    .map((pkg) => pkg.map((quantity, j) => ({ lineId: lines[j]!.lineId, quantity })).filter((item) => item.quantity > 0))
    .filter((group) => group.length > 0);
}

/** Paket başına adet özeti: "2 + 1 + 1". */
export const planShape = (groups: SplitGroup[]) => groups.map((g) => g.reduce((sum, i) => sum + i.quantity, 0)).join(' + ');

export type BulkRule = 'adet' | 'urun';

/** Toplu bölmede kurala göre plan; kurala uymayan paket için sebep. */
export function bulkPlan(row: SplitRow, rule: BulkRule): { plan: Plan } | { skip: string } {
  if (row.blockReason) return { skip: row.blockReason };
  if (rule === 'adet') {
    const plan = planEachUnit(row.lines, row.support.quantity);
    if (plan) return { plan };
    return {
      skip: !row.support.quantity && row.lines.some((l) => l.quantity > 1)
        ? 'Bu pazaryeri adet bazlı bölmüyor; "her ürün ayrı" kuralını deneyin.'
        : `${row.units} adet var; en fazla ${SPLIT_MAX_PACKAGES} pakete bölünebilir.`,
    };
  }
  const plan = planEachLine(row.lines);
  return plan ? { plan } : { skip: 'Pakette tek çeşit ürün var; "her ürün ayrı" kuralı uygulanmaz.' };
}
