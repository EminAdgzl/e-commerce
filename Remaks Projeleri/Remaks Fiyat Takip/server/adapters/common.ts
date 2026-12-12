import { toKurus, type Kurus } from '../domain.ts';

export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
export const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '');
export const num = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
};
export const bool = (value: unknown): boolean => value === true || value === 'true' || value === 1;

/** 0 ya da negatif fiyat "fiyat yok" demektir (Hepsiburada satışa kapalı ilanda 0 döndürüyor). */
export const price = (value: unknown): Kurus | null => {
  const k = toKurus(value);
  return k !== null && k > 0 ? k : null;
};

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export const pause = (ms: number) => (ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve());

/** Sayfalı çekimlerde güvenlik sınırı: bozuk yanıt sonsuz döngüye sokmasın. */
export const MAX_PAGES = 400;

/** Basit XML okuyucu (n11 SOAP yanıtı için yeterli; ad alanı önekleri yok sayılır). */
export function xmlBlocks(xml: string, tag: string): string[] {
  const re = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'g');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out.push(m[1]!);
  return out;
}

export function xmlValue(xml: string, tag: string): string {
  const m = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`).exec(xml);
  return m ? decodeXml(m[1]!.trim()) : '';
}

export const decodeXml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export const xmlEscape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** Dosya yükleme gövdesi (Mirakl fiyat dosyası). */
export function multipartFile(fieldName: string, fileName: string, contentType: string, content: string): { body: Uint8Array; contentType: string } {
  const boundary = `----remaksfiyat${Math.random().toString(16).slice(2)}`;
  const head = `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\nContent-Type: ${contentType}\r\n\r\n`;
  const tail = `\r\n--${boundary}--\r\n`;
  const body = Buffer.concat([Buffer.from(head, 'utf8'), Buffer.from(content, 'utf8'), Buffer.from(tail, 'utf8')]);
  return { body: new Uint8Array(body), contentType: `multipart/form-data; boundary=${boundary}` };
}

/** Kuruşu pazaryerinin beklediği TL sayısına çevirir (1234.5 gibi, iki basamak). */
export const tlNumber = (kurus: Kurus): number => Math.round(kurus) / 100;

/** Hata mesajlarını kısaltır; pazaryeri yanıtı çok uzun olabilir. */
export const short = (s: string, max = 300) => (s.length > max ? `${s.slice(0, max)}…` : s);
