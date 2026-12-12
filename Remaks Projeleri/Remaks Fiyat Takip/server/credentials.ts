import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { brandOf, isStore, marketplaceOf, STORES, storeLabel, type Marketplace, type Store } from './domain.ts';

/**
 * Mağaza API bilgileri. Biçim sipariş paneliyle aynıdır: { [mağaza]: { environment, values } }.
 * Böylece "Sipariş panelinden al" dosyayı olduğu gibi okuyabilir.
 */
export type Environment = 'live' | 'test';

export interface FieldDef {
  key: string;
  label: string;
  secret: boolean;
  help?: string;
}

export interface StoredEntry {
  environment: Environment;
  values: Record<string, string>;
}
export type StoredCredentials = Partial<Record<Store, StoredEntry>>;

const FIELDS: Record<Marketplace, FieldDef[]> = {
  trendyol: [
    { key: 'sellerId', label: 'Satıcı ID', secret: false },
    { key: 'apiKey', label: 'API Key', secret: true },
    { key: 'apiSecret', label: 'API Secret', secret: true },
  ],
  hepsiburada: [
    { key: 'merchantId', label: 'Merchant ID', secret: false },
    { key: 'username', label: 'API kullanıcı adı', secret: false, help: 'Merchant ID ile aynı değer.' },
    { key: 'password', label: 'Servis anahtarı', secret: true },
    { key: 'userAgent', label: 'User-Agent', secret: false, help: 'Geliştirici kullanıcı adı (ör. remaks_dev).' },
  ],
  n11: [
    { key: 'appKey', label: 'App Key', secret: true },
    { key: 'appSecret', label: 'App Secret', secret: true },
  ],
  idefix: [
    { key: 'vendorId', label: 'Satıcı ID (Vendor ID)', secret: false },
    { key: 'apiKey', label: 'API Key', secret: true },
    { key: 'apiSecret', label: 'API Secret', secret: true },
  ],
  pazarama: [
    { key: 'clientId', label: 'API Key (Client ID)', secret: false },
    { key: 'clientSecret', label: 'API Secret (Client Secret)', secret: true },
  ],
  koctas: [{ key: 'apiKey', label: 'API anahtarı', secret: true }],
  pttavm: [
    { key: 'apiKey', label: 'Api Key', secret: true },
    { key: 'accessToken', label: 'Access Token', secret: true },
  ],
};

export const fieldsOf = (store: Store): FieldDef[] => FIELDS[marketplaceOf(store)];

export function loadCredentials(path: string): StoredCredentials {
  if (!existsSync(path)) return {};
  return sanitize(JSON.parse(readFileSync(path, 'utf8')));
}

/** Dosyadan gelen veriyi yalnızca bilinen mağazalar ve alanlarla sınırlar. */
export function sanitize(raw: unknown): StoredCredentials {
  const out: StoredCredentials = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const [store, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!isStore(store) || typeof entry !== 'object' || entry === null) continue;
    const e = entry as { environment?: unknown; values?: unknown };
    if (typeof e.values !== 'object' || e.values === null) continue;
    const values: Record<string, string> = {};
    for (const field of fieldsOf(store)) {
      const v = (e.values as Record<string, unknown>)[field.key];
      if (typeof v === 'string' && v.trim()) values[field.key] = v.trim();
    }
    if (Object.keys(values).length === 0) continue;
    out[store] = { environment: e.environment === 'test' ? 'test' : 'live', values };
  }
  return out;
}

/** Yarım yazılmış dosya kalmasın diye önce geçici dosyaya yazılır, sonra yer değiştirilir. */
export function saveCredentials(path: string, data: StoredCredentials): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  writeFileSync(temp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  renameSync(temp, path);
}

export const isComplete = (store: Store, entry: StoredEntry | undefined): boolean =>
  Boolean(entry) && fieldsOf(store).every((f) => Boolean(entry!.values[f.key]));

export interface StoreView {
  store: Store;
  label: string;
  marketplace: Marketplace;
  brand: string;
  environment: Environment;
  configured: boolean;
  fields: Array<FieldDef & { value: string; hasValue: boolean }>;
}

/** Ekrana giden görünüm: gizli alanların değeri hiç gönderilmez, yalnızca dolu olduğu yazar. */
export function describeCredentials(stored: StoredCredentials): StoreView[] {
  return STORES.map((store) => {
    const entry = stored[store];
    return {
      store,
      label: storeLabel(store),
      marketplace: marketplaceOf(store),
      brand: brandOf(store),
      environment: entry?.environment ?? 'live',
      configured: isComplete(store, entry),
      fields: fieldsOf(store).map((f) => ({
        ...f,
        value: f.secret ? '' : (entry?.values[f.key] ?? ''),
        hasValue: Boolean(entry?.values[f.key]),
      })),
    };
  });
}

/**
 * Formdan gelen bilgiyi kayıtlı olanla birleştirir: boş bırakılan gizli alan eskisini korur.
 * Eksik alan varsa hata metni döner.
 */
export function mergeEntry(store: Store, previous: StoredEntry | undefined, body: unknown): StoredEntry | string {
  const b = (body ?? {}) as { environment?: unknown; values?: unknown };
  const incoming = (typeof b.values === 'object' && b.values !== null ? b.values : {}) as Record<string, unknown>;
  const values: Record<string, string> = {};
  for (const field of fieldsOf(store)) {
    const raw = incoming[field.key];
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (text.length > 500) return `${field.label} çok uzun.`;
    const value = text || (field.secret ? (previous?.values[field.key] ?? '') : '');
    if (!value) return `${field.label} zorunlu.`;
    values[field.key] = value;
  }
  return { environment: b.environment === 'test' ? 'test' : 'live', values };
}

/** Sipariş panelinin dosyasından bu panelde eksik olan mağazaları alır; var olanlara dokunmaz. */
export function importFromOrderPanel(path: string, current: StoredCredentials): { next: StoredCredentials; added: Store[] } | string {
  if (!existsSync(path)) return 'Sipariş panelinin API bilgileri dosyası bulunamadı. .env içinde SIPARIS_PANELI_API_DOSYASI ile yolunu verin.';
  let source: StoredCredentials;
  try {
    source = loadCredentials(path);
  } catch {
    return 'Sipariş panelinin API bilgileri dosyası okunamadı.';
  }
  const next: StoredCredentials = { ...current };
  const added: Store[] = [];
  for (const store of STORES) {
    const entry = source[store];
    if (!entry || !isComplete(store, entry) || isComplete(store, current[store])) continue;
    next[store] = entry;
    added.push(store);
  }
  return { next, added };
}
