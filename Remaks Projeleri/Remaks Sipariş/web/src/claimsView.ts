import type { ClaimRow, ClaimStatus } from '../../server/claims.ts';
import { baseMarketplace, type BaseMarketplace, type Marketplace } from '../../server/domain.ts';

/** Sunucu, onay/ret panelden yapılamıyorsa sebebini ekler. */
export type PanelClaim = ClaimRow & { block: string | null };

export type ClaimTab = 'bekleyen' | 'yolda' | 'itiraz' | 'sonuc';

export const CLAIM_TABS: { key: ClaimTab; label: string }[] = [
  { key: 'bekleyen', label: 'Onay bekleyen' },
  { key: 'yolda', label: 'Yolda' },
  { key: 'itiraz', label: 'İtirazda' },
  { key: 'sonuc', label: 'Sonuçlanan' },
];

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  BEKLIYOR: 'Onay bekliyor',
  YOLDA: 'Ürün yolda',
  ITIRAZ: 'İtirazda',
  KABUL: 'Kabul edildi',
  RED: 'Reddedildi',
  IPTAL: 'İptal edildi',
  KAPANDI: 'Sonuçlandı',
  DIGER: 'Diğer',
};

/** Hepsiburada talep tipleri; Trendyol'da tip yok. */
export const CLAIM_TYPE_LABEL: Record<string, string> = {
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

/** Bir iade talebi; Trendyol'da birden çok adet (kalem) içerebilir. */
export interface ClaimGroup {
  key: string;
  marketplace: Marketplace;
  claimId: string;
  items: PanelClaim[];
  /** Talebin öne çıkan durumu: işlem bekleyen kalem varsa "bekliyor". */
  status: ClaimStatus;
  deadlineAt: number | null;
  quantity: number;
  first: PanelClaim;
}

const STATUS_ORDER: ClaimStatus[] = ['BEKLIYOR', 'YOLDA', 'ITIRAZ', 'KABUL', 'RED', 'IPTAL', 'KAPANDI', 'DIGER'];

export const claimKey = (c: { marketplace: Marketplace; claimId: string }) => `${c.marketplace}|${c.claimId}`;

/** Sunucunun sırası (bekleyen önce, süresi yakın önce) korunur. */
export function groupClaims(claims: PanelClaim[]): ClaimGroup[] {
  const groups = new Map<string, PanelClaim[]>();
  for (const c of claims) {
    const key = claimKey(c);
    const list = groups.get(key);
    if (list) list.push(c);
    else groups.set(key, [c]);
  }
  return [...groups.entries()].map(([key, items]) => {
    const status = STATUS_ORDER.find((s) => items.some((i) => i.status === s)) ?? items[0]!.status;
    const deadlines = items.filter((i) => i.status === 'BEKLIYOR' && i.deadlineAt !== null).map((i) => i.deadlineAt!);
    return {
      key,
      marketplace: items[0]!.marketplace,
      claimId: items[0]!.claimId,
      items,
      status,
      deadlineAt: deadlines.length ? Math.min(...deadlines) : null,
      quantity: items.reduce((sum, i) => sum + i.quantity, 0),
      first: items[0]!,
    };
  });
}

export function tabOfStatus(status: ClaimStatus): ClaimTab {
  if (status === 'BEKLIYOR') return 'bekleyen';
  if (status === 'YOLDA') return 'yolda';
  if (status === 'ITIRAZ') return 'itiraz';
  return 'sonuc';
}

/** Türkçe karakterler aramada düz harfle eşleşir: "calisma" "Çalışma"yı bulur. */
const fold = (s: string) =>
  s
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** Stok kodu, ürün, sipariş numarası, müşteri ya da sebep içinde arar. */
export function searchClaimGroups(groups: ClaimGroup[], query: string): ClaimGroup[] {
  const q = fold(query.trim());
  if (!q) return groups;
  return groups.filter((g) =>
    g.items.some((i) =>
      [i.stockCode, i.productName, i.orderNumber, i.customerName, i.reason, i.customerNote].some((v) => fold(v).includes(q)),
    ),
  );
}

export function claimMarketCounts(groups: ClaimGroup[]): { base: BaseMarketplace; count: number }[] {
  const counts = new Map<BaseMarketplace, number>();
  for (const g of groups) {
    const base = baseMarketplace(g.marketplace);
    counts.set(base, (counts.get(base) ?? 0) + 1);
  }
  return [...counts.entries()].map(([base, count]) => ({ base, count }));
}

export const CLAIM_URGENT_MS = 12 * 3_600_000;

/** Otomatik sonuçlanmaya kalan süre. */
export function formatRemaining(deadline: number, now: number): { text: string; tone: 'danger' | 'warn' | 'muted' } {
  const minutes = Math.floor((deadline - now) / 60_000);
  if (minutes <= 0) return { text: 'Süre doldu', tone: 'danger' };
  const tone = deadline - now < CLAIM_URGENT_MS ? 'danger' : deadline - now < 24 * 3_600_000 ? 'warn' : 'muted';
  if (minutes < 60) return { text: `${minutes} dk kaldı`, tone };
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return { text: `${hours} sa kaldı`, tone };
  return { text: `${Math.floor(hours / 24)} gün kaldı`, tone };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`;
}

export interface FileRules {
  maxCount: number;
  maxBytes: number;
  extensions: string[];
}

/** Dosya göndermeden önce pazaryeri kurallarına göre denetlenir; sorun yoksa null. */
export function fileProblem(file: { name: string; size: number }, rules: FileRules): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? '';
  if (!rules.extensions.includes(ext)) return `${file.name}: bu tür kabul edilmiyor. Kabul edilenler: ${rules.extensions.join(', ')}.`;
  if (file.size === 0) return `${file.name}: dosya boş.`;
  if (file.size > rules.maxBytes) {
    const video = ext === 'mp4' || ext === 'mov';
    return `${file.name}: ${formatBytes(file.size)}, sınır dosya başına ${formatBytes(rules.maxBytes)}.${video ? ' Videoyu kısaltın ya da daha düşük çözünürlükte kaydedin.' : ''}`;
  }
  return null;
}
