import type { DatabaseSync } from 'node:sqlite';
import { describeCargoError, marketplaceErrorText } from './cargo.ts';
import { baseMarketplace, BASE_LABEL, LABEL_MARKETPLACES, LINE_PACKAGE_PREFIX, type LabelFile, type Marketplace } from './domain.ts';
import { PermanentError } from './http-client.ts';

/** Tek istekte en fazla bu kadar paket; panel büyük seçimi parça parça ister ve ilerlemeyi gösterir. */
export const LABEL_BATCH_MAX = 10;
/** Bir paket için istenebilecek en çok koli (Trendyol her koliye ayrı etiket verir). */
export const LABEL_MAX_BOXES = 30;
/** Ekrandaki "etiket alındı" bilgisi bu kadar geriye bakar. */
export const LABEL_HISTORY_MS = 3 * 24 * 3_600_000;
/** Pazaryerinin adres olarak verdiği etiket dosyası için üst sınır. */
const LABEL_URL_MAX_BYTES = 3 * 1024 * 1024;
/** Etiket adresi yalnızca pazaryerlerinin kendi alan adlarından indirilir. */
const LABEL_URL_HOSTS = /(^|\.)(trendyol\.com|dsmcdn\.com|hepsiburada\.com|hepsiburada\.net|hepsijet\.com)$/i;

export type LabelLogResult = 'ok' | 'hata' | 'belirsiz';
export type LabelItemStatus = LabelLogResult | 'atlandi';

export interface LabelItemResult {
  marketplace: Marketplace;
  packageId: string;
  orderNumber: string;
  status: LabelItemStatus;
  message: string;
  labels: LabelFile[];
  /** Etiket geldi ama eksik (Hepsiburada ortak kargo barkodu kapalı). */
  note?: string | null;
}

export interface LabelFetchRecord {
  marketplace: Marketplace;
  packageId: string;
  orderNumber: string;
  at: number;
  actor: string;
  result: LabelLogResult;
  error: string | null;
  /** Gelen etiket (koli) sayısı. */
  count: number;
}

interface LabelRow {
  marketplace: Marketplace;
  package_id: string;
  order_number: string;
  at: number;
  actor: string;
  result: LabelLogResult;
  error: string | null;
  label_count: number;
}

const toRecord = (r: LabelRow): LabelFetchRecord => ({
  marketplace: r.marketplace,
  packageId: r.package_id,
  orderNumber: r.order_number,
  at: r.at,
  actor: r.actor,
  result: r.result,
  error: r.error,
  count: r.label_count,
});

export function logLabelFetch(db: DatabaseSync, r: LabelFetchRecord): void {
  db.prepare(`
    INSERT INTO label_fetches (marketplace, package_id, order_number, at, actor, result, error, label_count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(r.marketplace, r.packageId, r.orderNumber, r.at, r.actor, r.result, r.error, r.count);
}

/** Her paketin son etiket isteği (son 3 gün): satırda "Etiket alındı 14:32, Ayşe" yazar. */
export function recentLabelFetches(db: DatabaseSync, nowMs: number): LabelFetchRecord[] {
  const rows = db
    .prepare(`
      SELECT l.* FROM label_fetches l
      WHERE l.at > ? AND l.id = (
        SELECT MAX(id) FROM label_fetches x WHERE x.marketplace = l.marketplace AND x.package_id = l.package_id
      )
      ORDER BY l.at DESC
    `)
    .all(nowMs - LABEL_HISTORY_MS) as unknown as LabelRow[];
  return rows.map(toRecord);
}

export interface LabelPackage {
  orderNumber: string;
  cargoCode: string;
  cargoCompany: string;
  open: boolean;
}

function labelPackage(db: DatabaseSync, marketplace: Marketplace, packageId: string): LabelPackage | null {
  const row = db
    .prepare(`
      SELECT MAX(order_number) AS order_number, MAX(cargo_code) AS cargo_code, MAX(cargo_company) AS cargo_company,
        MAX(panel_status IN ('ONAY_BEKLIYOR', 'ISLEMDE')) AS open
      FROM order_lines WHERE marketplace = ? AND package_id = ?
    `)
    .get(marketplace, packageId) as
    | { order_number: string | null; cargo_code: string | null; cargo_company: string | null; open: number | null }
    | undefined;
  if (!row?.order_number) return null;
  return { orderNumber: row.order_number, cargoCode: row.cargo_code ?? '', cargoCompany: row.cargo_company ?? '', open: row.open === 1 };
}

/** İstekten önce yerel denetim: etiketi alınamayacak paket pazaryerine hiç sorulmaz. skip null ise istenebilir. */
export function labelPrecheck(db: DatabaseSync, marketplace: Marketplace, packageId: string): { pkg: LabelPackage | null; skip: string | null } {
  if (!LABEL_MARKETPLACES.includes(marketplace)) {
    return { pkg: null, skip: 'Kargo etiketi yalnızca Trendyol, Hepsiburada ve PttAVM mağazalarında alınabiliyor.' };
  }
  if (packageId.startsWith(LINE_PACKAGE_PREFIX)) {
    return { pkg: null, skip: 'Ürün henüz paketlenmemiş. Hepsiburada etiketi paket için verir; önce siparişi paketleyin.' };
  }
  const pkg = labelPackage(db, marketplace, packageId);
  if (!pkg) return { pkg, skip: 'Paket panelde bulunamadı. Liste yenilenince tekrar deneyin.' };
  if (!pkg.open) return { pkg, skip: 'Paket artık açık değil (kargoya verilmiş, teslim edilmiş ya da iptal).' };
  if (baseMarketplace(marketplace) === 'trendyol' && !pkg.cargoCode) {
    return { pkg, skip: 'Trendyol bu pakete henüz kargo kodu vermemiş; etiket kargo koduyla istenir. Birkaç dakika sonra tekrar deneyin.' };
  }
  return { pkg, skip: null };
}

const looksLikeZpl = (text: string) => /\^XA/i.test(text) && /\^XZ/i.test(text);

/** Base64 ile gelen içeriğin türü dosyanın ilk baytlarından anlaşılır; pazaryerinin "format" alanına güvenilmez. */
function classifyBase64(value: string): LabelFile | null {
  const clean = value.replace(/^data:[^;,]+;base64,/i, '').replace(/\s+/g, '');
  if (clean.length < 16 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) return null;
  const bytes = Buffer.from(clean, 'base64');
  if (bytes.subarray(0, 4).toString('latin1') === '%PDF') return { kind: 'pdf', base64: clean };
  if (bytes[0] === 0x89 && bytes.subarray(1, 4).toString('latin1') === 'PNG') return { kind: 'png', base64: clean };
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { kind: 'jpg', base64: clean };
  const text = bytes.toString('utf8');
  return looksLikeZpl(text) ? { kind: 'zpl', data: text } : null;
}

export interface ParsedLabels {
  files: LabelFile[];
  /** Pazaryeri dosya yerine adres verdiyse (Trendyol yeni sürümde PDF adresi gösteriyor) indirilecek adresler. */
  urls: string[];
}

/**
 * Etiket yanıtını okur. Trendyol: {"data":[{"label":"^XA...^XZ","format":"ZPL"}]} (adres de olabilir).
 * Hepsiburada: {"data":["..."],"format":"...","hasMerchantMutualBarcode":true}; içerik düz ya da base64 olabilir.
 */
export function parseLabelPayload(body: unknown): ParsedLabels {
  const out: ParsedLabels = { files: [], urls: [] };
  const holder = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  const list: unknown[] = Array.isArray(body)
    ? body
    : ((['data', 'labels', 'items', 'Data'].map((k) => holder?.[k]).find(Array.isArray) as unknown[] | undefined) ??
      (typeof holder?.label === 'string' ? [holder.label] : typeof holder?.data === 'string' ? [holder.data] : []));
  for (const item of list) {
    const value =
      typeof item === 'string'
        ? item
        : item && typeof item === 'object'
          ? (['label', 'data', 'content', 'barcode', 'url'].map((k) => (item as Record<string, unknown>)[k]).find((v) => typeof v === 'string') as string | undefined)
          : undefined;
    const text = value?.trim();
    if (!text) continue;
    if (/^https:\/\//i.test(text)) {
      out.urls.push(text);
      continue;
    }
    if (looksLikeZpl(text)) {
      out.files.push({ kind: 'zpl', data: text });
      continue;
    }
    const file = classifyBase64(text);
    if (file) out.files.push(file);
  }
  return out;
}

/**
 * Hepsiburada ortak kargo barkodu kapalıysa yalnızca irsaliye bölümünü verir (canlıda görüldü, 2026-11-17:
 * {"description":"Merchant kargo barkod aktif değil.","code":"102","hasMerchantMutualBarcode":false}).
 * Etikette kargo firması logosu, alıcı adresi ve büyük kargo barkodu olmaz; kullanıcı uyarılır.
 */
export function mutualBarcodeNote(body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const o = body as Record<string, unknown>;
  if (o.hasMerchantMutualBarcode !== false) return null;
  const said = typeof o.description === 'string' && o.description.trim() ? o.description.trim().replace(/[.\s]+$/, '') : 'Ortak kargo barkodu aktif değil';
  return `Hepsiburada: "${said}". Bu yüzden etiketin yalnızca irsaliye kısmı geliyor; kargo firması logosu, alıcı adresi ve büyük kargo barkodu yok. Tam etiket için Hepsiburada'dan ortak kargo barkodunu (merchant kargo barkod) açtırın.`;
}

/** Etiket adresini indirir: yalnızca https ve pazaryerinin alan adı, boyutu sınırlı. */
export async function downloadLabel(url: string, fetchImpl: typeof fetch = fetch): Promise<LabelFile> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new PermanentError('Etiket adresi okunamadı');
  }
  if (parsed.protocol !== 'https:' || !LABEL_URL_HOSTS.test(parsed.hostname)) {
    throw new PermanentError(`Etiket beklenmeyen bir adresten geldi (${parsed.hostname}); indirilmedi`);
  }
  const response = await fetchImpl(parsed, { signal: AbortSignal.timeout(20_000), redirect: 'error' });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Etiket dosyası indirilemedi (${response.status})`);
  }
  const declared = Number(response.headers.get('content-length'));
  if (declared > LABEL_URL_MAX_BYTES) {
    await response.body?.cancel();
    throw new PermanentError('Etiket dosyası çok büyük');
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > LABEL_URL_MAX_BYTES) throw new PermanentError('Etiket dosyası çok büyük');
  const file = classifyBase64(bytes.toString('base64'));
  if (!file) throw new PermanentError('Etiket dosyasının türü tanınmadı');
  return file;
}

/** Ayrıştırılan yanıttaki adresleri de indirip etiket listesini tamamlar. */
export async function resolveLabels(parsed: ParsedLabels, fetchImpl: typeof fetch = fetch): Promise<LabelFile[]> {
  const files = [...parsed.files];
  for (const url of parsed.urls.slice(0, LABEL_MAX_BOXES)) files.push(await downloadLabel(url, fetchImpl));
  return files;
}

/** Pazaryeri çağrısının hatasını kayıt sonucuna ve kullanıcı mesajına çevirir. */
export function describeLabelError(error: unknown, marketplace: Marketplace): { result: LabelLogResult; message: string } {
  const market = BASE_LABEL[baseMarketplace(marketplace)];
  const text = (error as Error)?.message ?? '';
  if (error instanceof PermanentError) {
    if (text.startsWith('Pazaryeri API')) {
      return { result: 'hata', message: `${market} etiket için yetki vermedi. API bilgilerinin sipariş yetkisi olduğunu kontrol edin.` };
    }
    const status = /\((\d{3})\)/.exec(text)?.[1];
    const reason = marketplaceErrorText(error.detail);
    // Canlıda görüldü (2026-11-17, Trendyol Express ve Kolay Gelsin paketlerinde): hesap düzeyinde kapalı servis.
    if (error.detail?.includes('COMMON_LABEL_NOT_ALLOWED')) {
      return {
        result: 'hata',
        message: `${market} bu mağazada ortak etiket servisini açmamış ("${reason || 'Bu servisi kullanmak için yetkiniz bulunmamaktadır'}"). Trendyol kategori sorumlunuzdan ortak etiket (common label) API yetkisi isteyin; açılana kadar Trendyol etiketlerini satıcı panelinden yazdırın.`,
      };
    }
    if (status) {
      return {
        result: 'hata',
        message: `${market} etiketi vermedi (hata ${status}): ${reason || 'açıklama gelmedi'}. Ortak etiket yalnızca pazaryerinin anlaştığı bazı kargo firmalarında veriliyor; bu paketin etiketini satıcı panelinden yazdırın.`,
      };
    }
    return { result: 'hata', message: `${text}.` };
  }
  if (text.includes('(429)')) return { result: 'hata', message: `${market} istek sınırına takıldı. Bir dakika sonra tekrar deneyin.` };
  const serverStatus = /sunucu hatası \((\d{3})\)/.exec(text)?.[1];
  if (serverStatus) {
    return { result: 'hata', message: `${market} etiket servisi hata verdi (hata ${serverStatus}). Birkaç dakika sonra tekrar deneyin; sürerse etiketi satıcı panelinden yazdırın.` };
  }
  // Etiket okuması tekrar istenebilir; sonuç belirsiz olsa da yeniden denemek güvenli.
  const generic = describeCargoError(error, market);
  return generic.result === 'belirsiz'
    ? { result: 'belirsiz', message: `${market} yanıt vermedi. Birkaç saniye sonra tekrar deneyin.` }
    : { result: generic.result, message: generic.message.replace(/ Değiştirilmedi\.$/, '') };
}
