/** Rekabet kuralının hedef fiyat hesabı (saf fonksiyon; katalog, fiyatlandırıcı ve testler ortak kullanır). */
import type { DatabaseSync } from 'node:sqlite';
import type { BuyboxCompetitor, Kurus, Store } from './domain.ts';

export interface BuyboxLike {
  rank: number | null;
  buyboxPrice: Kurus | null;
  hasMultiple: boolean | null;
  competitors: BuyboxCompetitor[];
}

export type RuleTarget = 'alti' | 'esit' | 'ustu';
/** Bu orandan büyük değişiklik otomatik gönderilmez; kullanıcı Rekabet sayfasından elle onaylar. */
export const AUTO_MAX_CHANGE = 0.5;

export interface CompetitionRule {
  store: Store;
  key: string;
  enabled: boolean;
  minPrice: Kurus;
  maxPrice: Kurus | null;
  step: Kurus;
  target: RuleTarget;
  useBuybox: boolean;
  minRating: number | null;
  excluded: string[];
  updatedAt: number;
  updatedBy: string;
  lastRunAt: number | null;
  lastResult: string;
}

export interface TargetResult {
  /** Gönderilecek fiyat; null ise değişiklik yok. */
  price: Kurus | null;
  /** Hesapta kullanılan rakip fiyatı (buybox ya da en ucuz uygun rakip). */
  reference: Kurus | null;
  /** Kısa açıklama: ne yapılacağı ya da neden yapılmadığı. */
  reason: string;
  clamped: 'taban' | 'tavan' | null;
}

const tl = (k: number) => `${(k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
const norm = (s: string) => s.trim().toLocaleLowerCase('tr');

/** Rakip listesinden kurala uyanlar: biz değil, hariç tutulmamış, puanı yeterli. */
export function eligibleCompetitors(rule: Pick<CompetitionRule, 'excluded' | 'minRating'>, competitors: BuyboxCompetitor[]): BuyboxCompetitor[] {
  const excluded = new Set(rule.excluded.map(norm).filter(Boolean));
  return competitors.filter(
    (c) => !c.isUs && c.price !== null && !excluded.has(norm(c.merchant)) && (rule.minRating === null || c.rating === null || c.rating >= rule.minRating),
  );
}

/**
 * Hedef fiyat.
 * - Buybox fiyatı kullanılırsa referans buybox satıcısının fiyatıdır (buybox bizdeyse ikinci satıcı); kullanılmazsa en ucuz uygun rakip.
 * - Hedef = referans − basamak (altı), referans (eşit), referans + basamak (üstü).
 * - Rakip yoksa tavan fiyata çıkılır (tavan yoksa değişmez).
 * - Sonuç her zaman taban ile tavan arasında kalır.
 */
export function computeTarget(rule: CompetitionRule, ourPrice: Kurus | null, buybox: BuyboxLike | null): TargetResult {
  const none = (reason: string): TargetResult => ({ price: null, reference: null, reason, clamped: null });
  if (!rule.enabled) return none('Kural kapalı');
  if (ourPrice === null) return none('İlanın fiyatı yok');
  if (!buybox || buybox.rank === null) return none('Buybox bilgisi yok (ilan satışta değil ya da henüz sorulmadı)');

  const knownList = buybox.competitors.length > 0;
  const others = eligibleCompetitors(rule, buybox.competitors);
  const weOwn = buybox.rank === 1;
  let reference: Kurus | null = null;
  if (knownList) {
    if (rule.useBuybox && !weOwn) {
      // Buybox satıcısı: sıra numarasına göre ilk uygun rakip (hariç tutulan buybox sahibi atlanır).
      reference = [...others].sort((a, b) => a.rank - b.rank)[0]?.price ?? null;
    } else {
      reference = others.reduce<Kurus | null>((min, c) => (min === null || c.price! < min ? c.price! : min), null);
    }
  } else if (!weOwn) {
    // Trendyol rakip listesi vermiyor; yalnızca buybox fiyatı biliniyor.
    reference = buybox.buyboxPrice;
  }

  let price: Kurus;
  let reason: string;
  if (reference === null) {
    const alone = buybox.hasMultiple === false || (knownList && others.length === 0);
    if (!alone) return none('Buybox sizde; ikinci satıcının fiyatı bilinmiyor (Trendyol vermiyor), fiyat korunur');
    if (rule.maxPrice === null) return none('Uygun rakip yok; tavan fiyat tanımlı olmadığı için fiyat korunur');
    price = rule.maxPrice;
    reason = 'Uygun rakip yok: tavan fiyata çıkılır';
  } else {
    const delta = rule.target === 'alti' ? -rule.step : rule.target === 'ustu' ? rule.step : 0;
    price = reference + delta;
    const where = rule.target === 'alti' ? `${tl(rule.step)} altı` : rule.target === 'ustu' ? `${tl(rule.step)} üstü` : 'eşiti';
    reason = `${rule.useBuybox ? 'Buybox' : 'En ucuz rakip'} ${tl(reference)} → ${where}`;
  }

  let clamped: TargetResult['clamped'] = null;
  if (price < rule.minPrice) {
    price = rule.minPrice;
    clamped = 'taban';
    reason += `; taban fiyatta (${tl(rule.minPrice)}) durur`;
  }
  if (rule.maxPrice !== null && price > rule.maxPrice) {
    price = rule.maxPrice;
    clamped = 'tavan';
    reason += `; tavan fiyatta (${tl(rule.maxPrice)}) durur`;
  }
  // Buybox başkasındayken ve fiyatımız zaten daha düşükken sıra fiyat dışı sebeptendir (kargo süresi, puan);
  // fiyatı yükseltmek buybox'ı kazandırmaz. "Üstünde kal" kuralı ve taban korumasıyla yükseltme bunun dışında.
  // (2026-11-24 canlıda kural 589,90 → 594,25 yükseltti, kullanıcı elle geri aldı, kural tekrar yükseltti.)
  if (!weOwn && rule.target !== 'ustu' && clamped !== 'taban' && price > ourPrice) {
    return {
      price: null,
      reference,
      reason: `Buybox ${reference !== null ? tl(reference) : ''}; fiyatınız (${tl(ourPrice)}) zaten düşük, sıra kargo süresi ya da puan nedeniyle. Buybox kaybedilirken fiyat yükseltilmez`,
      clamped: null,
    };
  }
  if (price === ourPrice) return { price: null, reference, reason: `${reason}. Fiyat zaten hedefte`, clamped };
  return { price, reference, reason, clamped };
}


// ---------------- Okuma ----------------

interface RuleRow {
  store: string;
  listing_key: string;
  enabled: number;
  min_price: number;
  max_price: number | null;
  step: number;
  target: RuleTarget;
  use_buybox: number;
  min_rating: number | null;
  excluded: string;
  updated_at: number;
  updated_by: string;
  last_run_at: number | null;
  last_result: string;
}

const toRule = (r: RuleRow): CompetitionRule => ({
  store: r.store as Store,
  key: r.listing_key,
  enabled: r.enabled === 1,
  minPrice: r.min_price,
  maxPrice: r.max_price,
  step: r.step,
  target: r.target,
  useBuybox: r.use_buybox === 1,
  minRating: r.min_rating,
  excluded: r.excluded ? r.excluded.split('\n') : [],
  updatedAt: r.updated_at,
  updatedBy: r.updated_by,
  lastRunAt: r.last_run_at,
  lastResult: r.last_result,
});

export const ruleId = (store: string, key: string) => `${store}\u0000${key}`;

export function loadRules(db: DatabaseSync, store?: Store): Map<string, CompetitionRule> {
  const rows = (store
    ? db.prepare('SELECT * FROM competition_rules WHERE store = ?').all(store)
    : db.prepare('SELECT * FROM competition_rules').all()) as unknown as RuleRow[];
  return new Map(rows.map((r) => [ruleId(r.store, r.listing_key), toRule(r)]));
}

