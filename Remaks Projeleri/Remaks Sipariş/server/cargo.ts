import type { DatabaseSync } from 'node:sqlite';
import {
  baseMarketplace,
  CARGO_CHANGE_MARKETPLACES,
  cargoProviderName,
  cargoRepeatMs,
  LINE_PACKAGE_PREFIX,
  sameCarrier,
  type CargoOption,
  type Marketplace,
} from './domain.ts';
import { PermanentError } from './http-client.ts';

/** Trendyol aynı pakete 5 dakikada bir kargo değişikliği kabul ediyor (pazaryerine göre süre: cargoRepeatMs). */
export const CARGO_REPEAT_MS = 5 * 60_000;
/** Tek istekte en fazla bu kadar paket; panel büyük seçimleri parça parça gönderir ve ilerlemeyi gösterir. */
export const CARGO_BATCH_MAX = 20;
/** Ekrandaki "son deneme" bilgisi bu kadar geriye bakar. */
export const CARGO_HISTORY_MS = 3 * 24 * 3_600_000;

export type CargoLogResult = 'ok' | 'hata' | 'belirsiz';
export type CargoItemStatus = CargoLogResult | 'atlandi';

export interface CargoChangeRecord {
  marketplace: Marketplace;
  packageId: string;
  orderNumber: string;
  fromCompany: string;
  /** Pazaryerine giden kod (Trendyol "ARASMP", Hepsiburada kısa ad). */
  toProvider: string;
  /** Seçilen firmanın ekrandaki adı. */
  toName: string | null;
  at: number;
  actor: string;
  result: CargoLogResult;
  error: string | null;
}

export interface CargoItemResult {
  marketplace: Marketplace;
  packageId: string;
  orderNumber: string;
  status: CargoItemStatus;
  message: string;
}

export interface CargoPackage {
  orderNumber: string;
  cargoCompany: string;
  open: boolean;
}

interface ChangeRow {
  marketplace: Marketplace;
  package_id: string;
  order_number: string;
  from_company: string;
  to_provider: string;
  to_name: string | null;
  at: number;
  actor: string;
  result: CargoLogResult;
  error: string | null;
}

const toRecord = (r: ChangeRow): CargoChangeRecord => ({
  marketplace: r.marketplace,
  packageId: r.package_id,
  orderNumber: r.order_number,
  fromCompany: r.from_company,
  toProvider: r.to_provider,
  toName: r.to_name ?? cargoProviderName(r.to_provider),
  at: r.at,
  actor: r.actor,
  result: r.result,
  error: r.error,
});

export function logCargoChange(db: DatabaseSync, r: CargoChangeRecord): void {
  db.prepare(`
    INSERT INTO cargo_changes (marketplace, package_id, order_number, from_company, to_provider, to_name, at, actor, result, error)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(r.marketplace, r.packageId, r.orderNumber, r.fromCompany, r.toProvider, r.toName, r.at, r.actor, r.result, r.error);
}

/** Her paketin son kargo değiştirme denemesi (son 3 gün). */
export function recentCargoChanges(db: DatabaseSync, nowMs: number): CargoChangeRecord[] {
  const rows = db
    .prepare(`
      SELECT c.* FROM cargo_changes c
      WHERE c.at > ? AND c.id = (
        SELECT MAX(id) FROM cargo_changes x WHERE x.marketplace = c.marketplace AND x.package_id = c.package_id
      )
      ORDER BY c.at DESC
    `)
    .all(nowMs - CARGO_HISTORY_MS) as unknown as ChangeRow[];
  return rows.map(toRecord);
}

/** Son kargo değiştirme denemeleri, yeniden eskiye (ekrandaki "Son işlemler" listesi). */
export function cargoLog(db: DatabaseSync, nowMs: number, limit = 60): CargoChangeRecord[] {
  const rows = db
    .prepare('SELECT * FROM cargo_changes WHERE at > ? ORDER BY id DESC LIMIT ?')
    .all(nowMs - CARGO_HISTORY_MS, limit) as unknown as ChangeRow[];
  return rows.map(toRecord);
}

function lastChange(db: DatabaseSync, marketplace: Marketplace, packageId: string): CargoChangeRecord | null {
  const row = db
    .prepare('SELECT * FROM cargo_changes WHERE marketplace = ? AND package_id = ? ORDER BY id DESC LIMIT 1')
    .get(marketplace, packageId) as unknown as ChangeRow | undefined;
  return row ? toRecord(row) : null;
}

/**
 * Paketin sipariş numarası, şu anki kargo firması ve hâlâ açık (toplanacak) olup olmadığı.
 * Hepsiburada'da paketlenmemiş kalem "kalem:{satır no}" ile gelir; paket numarası boştur.
 */
export function cargoPackage(db: DatabaseSync, marketplace: Marketplace, packageId: string): CargoPackage | null {
  const byLine = packageId.startsWith(LINE_PACKAGE_PREFIX);
  const row = db
    .prepare(`
      SELECT MAX(order_number) AS order_number, MAX(cargo_company) AS cargo_company,
        MAX(panel_status IN ('ONAY_BEKLIYOR', 'ISLEMDE', 'ODEME_BEKLIYOR', 'BILINMIYOR')) AS open
      FROM order_lines WHERE marketplace = ? AND ${byLine ? "package_id = '' AND line_id = ?" : 'package_id = ?'}
    `)
    .get(marketplace, byLine ? packageId.slice(LINE_PACKAGE_PREFIX.length) : packageId) as
    | { order_number: string | null; cargo_company: string | null; open: number | null }
    | undefined;
  if (!row?.order_number) return null;
  return { orderNumber: row.order_number, cargoCompany: row.cargo_company ?? '', open: row.open === 1 };
}

/** Pazaryerinin hata gövdesinden okunur açıklama çıkarır: Trendyol {"errors":[{"message":...}]} döndürür. */
export function marketplaceErrorText(detail: string | undefined): string {
  if (!detail?.trim()) return '';
  // Sondaki nokta atılır; mesaj panelde ". Değiştirilmedi." ile devam ediyor.
  const clean = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 300).replace(/[.\s]+$/, '');
  try {
    const parsed = JSON.parse(detail) as Record<string, unknown>;
    // Trendyol etiket servisi hatayı bir kat içeride veriyor: {"error":{"status":400,"errors":[{"type","title"}]}}.
    const body = parsed.error && typeof parsed.error === 'object' && !Array.isArray(parsed.error) ? (parsed.error as Record<string, unknown>) : parsed;
    const fromList = Array.isArray(body.errors)
      ? body.errors
          .map((e) =>
            typeof e === 'string'
              ? e
              : typeof e?.message === 'string'
                ? e.message
                : typeof e?.title === 'string'
                  ? e.title
                  : typeof e?.key === 'string'
                    ? e.key
                    : '',
          )
          .filter(Boolean)
      : [];
    const single = [body.message, body.error, body.detail, body.title, body.Message].find((v) => typeof v === 'string' && v.trim()) as string | undefined;
    const text = fromList.length ? fromList.join('; ') : (single ?? '');
    return text ? clean(text) : clean(detail);
  } catch {
    // HTML hata sayfası gibi okunamayan gövdeler gösterilmez.
    return /^\s*</.test(detail) ? '' : clean(detail);
  }
}

/** Pazaryerinin kargo adı ile seçilen firma aynı mı (ekran da kullandığı için domain'de). */
export { sameCarrier };

/**
 * Gönderimden önce yerel denetim: değiştirilemeyecek paket pazaryerine hiç gönderilmez.
 * skip null ise gönderilebilir.
 */
export function cargoPrecheck(
  db: DatabaseSync,
  marketplace: Marketplace,
  packageId: string,
  provider: string,
  nowMs: number,
  providerName: string = cargoProviderName(provider),
): { pkg: CargoPackage | null; skip: string | null } {
  if (!CARGO_CHANGE_MARKETPLACES.includes(marketplace)) {
    return { pkg: null, skip: 'Kargo değiştirme yalnızca Trendyol ve Hepsiburada mağazalarında var.' };
  }
  const pkg = cargoPackage(db, marketplace, packageId);
  if (!pkg) return { pkg, skip: 'Paket panelde bulunamadı. Liste yenilenince tekrar deneyin.' };
  if (!pkg.open) return { pkg, skip: 'Paket artık açık değil (kargoya verilmiş, teslim edilmiş ya da iptal). Değiştirilmedi.' };
  if (sameCarrier(pkg.cargoCompany, provider, providerName)) return { pkg, skip: `Paket zaten ${providerName} ile gidiyor.` };
  const last = lastChange(db, marketplace, packageId);
  const repeatMs = cargoRepeatMs(marketplace);
  const trendyol = baseMarketplace(marketplace) === 'trendyol';
  // Canlıda görüldü (2026-11-14): Trendyol reddettiği denemeden sonra da aynı pakete 5 dakika yeni istek kabul etmiyor.
  if (last && nowMs - last.at < repeatMs) {
    const minutes = Math.max(1, Math.ceil((repeatMs - (nowMs - last.at)) / 60_000));
    let skip: string;
    if (last.result === 'ok') {
      skip = trendyol
        ? `Bu paketin kargosu az önce değiştirildi. Trendyol aynı pakete 5 dakikada bir değişiklik kabul ediyor; ${minutes} dakika sonra tekrar deneyin.`
        : `Bu paketin kargosu az önce değiştirildi; ${minutes} dakika sonra tekrar deneyin.`;
    } else if (last.result === 'hata') {
      skip = trendyol
        ? `Bu paket için az önce deneme yapıldı ve Trendyol reddetti. Trendyol reddettiği denemeden sonra da 5 dakika bekletiyor; ${minutes} dakika sonra başka firmayla deneyin.`
        : `Bu paket için az önce deneme yapıldı ve reddedildi; ${minutes} dakika sonra başka firmayla deneyin.`;
    } else {
      skip = `Önceki denemenin sonucu belli değil. ${minutes} dakika sonra listedeki kargo firmasına bakıp gerekirse tekrar deneyin.`;
    }
    return { pkg, skip };
  }
  return { pkg, skip: null };
}

/** Pazaryeri çağrısının hatasını kayıt sonucuna ve kullanıcı mesajına çevirir. */
export function describeCargoError(error: unknown, market = 'Trendyol'): { result: CargoLogResult; message: string } {
  const message = (error as Error)?.message ?? '';
  if (error instanceof PermanentError) {
    if (message.startsWith('Pazaryeri API')) {
      return { result: 'hata', message: `${market} bu işlem için yetki vermedi. API bilgilerinin sipariş yazma yetkisi olduğunu kontrol edin. Değiştirilmedi.` };
    }
    const status = /\((\d{3})\)/.exec(message)?.[1];
    const reason = marketplaceErrorText(error.detail);
    return {
      result: 'hata',
      message: `${market} kabul etmedi${status ? ` (hata ${status})` : ''}: ${reason || 'açıklama gelmedi'}. Değiştirilmedi.`,
    };
  }
  if (message.includes('(429)')) {
    return { result: 'hata', message: `${market} istek sınırına takıldı. Bir dakika sonra tekrar deneyin. Değiştirilmedi.` };
  }
  return {
    result: 'belirsiz',
    message: `${market} yanıt vermedi; değişiklik yapılmış olabilir. Birkaç dakika sonra listedeki kargo firmasına bakın.`,
  };
}

/**
 * Pazaryerinin "değiştirilebilir kargo firmaları" yanıtından seçenekler. Hepsiburada dokümanı yanıt örneği vermiyor;
 * dizi ya da items/data içinde, nesne ya da düz metin olarak gelebilir.
 */
export function parseCargoOptions(body: unknown): CargoOption[] {
  const holder = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  const list: unknown[] = Array.isArray(body)
    ? body
    : ((['items', 'data', 'cargoCompanies', 'result'].map((k) => holder?.[k]).find(Array.isArray) as unknown[] | undefined) ?? []);
  const pick = (o: Record<string, unknown>, keys: string[]) =>
    keys.map((k) => o[k]).find((v) => typeof v === 'string' && v.trim()) as string | undefined;
  const out = new Map<string, string>();
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      out.set(item.trim(), item.trim());
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    // Canlı yanıtta görüldü (Hepsiburada): {Id, Name, ShortName, LogoUrl, IsActive, MinDeci, MaxDeci}.
    if (o.IsActive === false || o.isActive === false) continue;
    const code = pick(o, ['shortName', 'ShortName', 'cargoCompanyShortName', 'CargoCompanyShortName', 'code', 'Code', 'name', 'Name']);
    const name = pick(o, ['name', 'Name', 'cargoCompanyName', 'CargoCompanyName', 'displayName', 'title', 'shortName', 'ShortName']);
    if (code) out.set(code.trim(), (name ?? code).trim());
  }
  return [...out].map(([code, name]) => ({ code, name }));
}
