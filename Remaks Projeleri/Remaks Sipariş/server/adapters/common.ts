import { randomUUID } from 'node:crypto';
import type { Adapter, FetchOptions, Marketplace } from '../domain.ts';

/** Bağdaştırıcıyı başka bir mağazanın hesabıyla çalıştırır; kayıtlar o mağazaya yazılır. */
export function withStore(adapter: Adapter, store: Marketplace): Adapter {
  return {
    ...adapter,
    marketplace: store,
    async fetchLines(nowMs, options) {
      const result = await adapter.fetchLines(nowMs, options);
      return { ...result, lines: result.lines.map((line) => ({ ...line, marketplace: store })) };
    },
    ...(adapter.fetchQuestions && {
      async fetchQuestions(nowMs: number, options?: FetchOptions) {
        const result = await adapter.fetchQuestions!(nowMs, options);
        return { ...result, questions: result.questions.map((q) => ({ ...q, marketplace: store })) };
      },
    }),
    ...(adapter.fetchClaims && {
      async fetchClaims(nowMs: number, options?: FetchOptions) {
        const result = await adapter.fetchClaims!(nowMs, options);
        return { ...result, claims: result.claims.map((c) => ({ ...c, marketplace: store })) };
      },
    }),
  };
}

/** Dosya içeren multipart/form-data gövdesi (Trendyol iade reddi). Dosya adındaki tırnak ve satır sonu temizlenir. */
export function multipartFiles(field: string, files: Array<{ name: string; data: Uint8Array; contentType: string }>): {
  body: Uint8Array;
  contentType: string;
} {
  const boundary = `----remaks${randomUUID().replaceAll('-', '')}`;
  const parts: Uint8Array[] = [];
  for (const file of files) {
    const name = file.name.replace(/["\r\n\\]/g, '_');
    parts.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${name}"\r\nContent-Type: ${file.contentType}\r\n\r\n`),
      file.data,
      Buffer.from('\r\n'),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

const FILE_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  pdf: 'application/pdf',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
};

export const fileExtension = (name: string): string => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
export const fileContentType = (name: string): string => FILE_TYPES[fileExtension(name)] ?? 'application/octet-stream';

/** Dosya içermeyen multipart/form-data gövdesi. Hepsiburada ve Koçtaş cevabı bu biçimde ister. */
export function multipartForm(fields: Array<{ name: string; value: string; contentType?: string }>): { body: string; contentType: string } {
  const boundary = `----remaks${randomUUID().replaceAll('-', '')}`;
  const parts = fields.map(({ name, value, contentType }) => {
    const type = contentType ? `Content-Type: ${contentType}\r\n` : '';
    return `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n${type}\r\n${value}\r\n`;
  });
  return { body: `${parts.join('')}--${boundary}--\r\n`, contentType: `multipart/form-data; boundary=${boundary}` };
}

/** API'den gelen tipsiz veriyi güvenle okumak için yardımcılar. */
export type Json = Record<string, unknown>;

export const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  return '';
}

/**
 * Kargo kodu. Atanmamış kod bazı servislerde 0 gelir. JSON sayısı güvenli tamsayıyı aşarsa son haneleri
 * bozulur; yanlış kod göstermektense boş bırakılır.
 */
export function cargoCode(value: unknown): string {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return '';
  const code = text(value);
  return /^0*$/.test(code) ? '' : code;
}

/** Tutar alanı sayı, sayı metni ya da { amount } / { value } nesnesi olarak gelebilir. */
export function money(value: unknown): number | null {
  if (isObject(value)) return money(value.amount ?? value.value);
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
}

/** Tutar kuruş olarak saklanır; ondalık toplama hatası birikmez. Bilinmeyen tutar null kalır. */
export function kurus(amount: number | null): number | null {
  return amount === null || !Number.isFinite(amount) || amount < 0 ? null : Math.round(amount * 100);
}

/** Birim fiyat × adet; birim fiyat yoksa null. */
export const lineAmount = (unit: unknown, quantity: number): number | null => {
  const price = money(unit);
  return price === null ? null : kurus(price * quantity);
};

/** Ad ve soyadı ayrı veren servisler için. */
export const fullName = (first: unknown, last: unknown): string => `${text(first)} ${text(last)}`.trim();

export function positiveInt(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null;
}

export function epochMs(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

const ISTANBUL_OFFSET = '+03:00';

/** Saat dilimi belirtmeyen tarih metinleri İstanbul saati kabul edilir. */
export function parseDate(value: unknown): number | null {
  if (typeof value !== 'string' || value.trim() === '') return epochMs(value);
  const raw = value.trim().replace(' ', 'T');
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  const ms = Date.parse(hasZone ? raw : `${raw}${ISTANBUL_OFFSET}`);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Paket geçmişinden ("packageHistories", "histories") bir statünün zamanı. Kargoya verilme için ilk kayıt
 * (sonradan "teslim edilemedi" gibi ara kayıtlar gelebilir), teslim için son kayıt kullanılır.
 * Gelecekteki zaman yanlış saat dilimi demektir; alınmaz.
 */
export function historyTime(
  history: unknown,
  wanted: readonly string[],
  options: { statusKey: string; dateKey: string; pick: 'first' | 'last'; nowMs?: number },
): number | null {
  if (!Array.isArray(history)) return null;
  const want = new Set(wanted.map((w) => w.toLowerCase()));
  let found: number | null = null;
  for (const event of history) {
    if (!isObject(event) || !want.has(text(event[options.statusKey]).toLowerCase())) continue;
    const at = parseDate(event[options.dateKey]);
    if (at === null || (options.nowMs !== undefined && at > options.nowMs + 3_600_000)) continue;
    if (found === null || (options.pick === 'first' ? at < found : at > found)) found = at;
  }
  return found;
}

const istanbulFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** Tarihi tarih filtresi isteyen servisler için İstanbul saatiyle verir. */
export function istanbulParts(ms: number): { date: string; time: string } {
  const parts = istanbulFormat.formatToParts(ms);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}:${get('second')}`,
  };
}

/** Her istek arasında kısa bekleme: Trendyol 10 saniyede en fazla 50 isteğe izin veriyor. */
export const PAGE_DELAY_MS = 250;
export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const DAY_MS = 86_400_000;

/** Son 28 günü 14 günlük iki pencereye böler; Trendyol tek sorguda en fazla iki hafta kabul ediyor. */
export function lookbackWindows(nowMs: number): Array<{ start: number; end: number }> {
  const end = nowMs + 5 * 60_000;
  return [
    { start: end - 14 * DAY_MS, end },
    { start: end - 28 * DAY_MS, end: end - 14 * DAY_MS },
  ];
}
