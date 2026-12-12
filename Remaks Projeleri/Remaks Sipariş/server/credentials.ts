import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Config } from './config.ts';
import {
  baseMarketplace,
  MARKETPLACES,
  siblingStores,
  storeOf,
  type BaseMarketplace,
  type Marketplace,
  type Store,
} from './domain.ts';

export type Environment = 'live' | 'test';

export interface FieldDef {
  key: string;
  label: string;
  secret: boolean;
  help?: string;
}

export interface MarketplaceDef {
  code: Marketplace;
  /** Bilginin satıcı panelinde nerede olduğu. */
  whereToFind: string;
  /** Bilgiler reddedildiğinde kullanıcıya gösterilecek pazaryerine özel yönlendirme. */
  authFailureHint?: string;
  /** Pazaryerinin ayrı test ortamı varsa adresleri. Adres kullanıcıdan alınmaz. */
  baseUrls?: Record<Environment, string>;
  fields: FieldDef[];
}

const BASE_DEFS: (MarketplaceDef & { code: BaseMarketplace })[] = [
  {
    code: 'trendyol',
    whereToFind: 'Satıcı paneli, Hesap Bilgilerim, Entegrasyon Bilgileri sayfası. Bu sayfayı yalnızca ana kullanıcı görebilir.',
    baseUrls: {
      live: 'https://apigw.trendyol.com/integration/order/sellers',
      test: 'https://stageapigw.trendyol.com/integration/order/sellers',
    },
    fields: [
      { key: 'sellerId', label: 'Satıcı ID', secret: false },
      { key: 'apiKey', label: 'API Key', secret: true },
      { key: 'apiSecret', label: 'API Secret', secret: true },
    ],
  },
  {
    code: 'hepsiburada',
    whereToFind:
      'Canlı için: Hepsiburada satıcı panelinde Bilgilerim, Entegrasyon, Entegratör Bilgileri sayfasında "remaks_dev" aratıp yetki verin, sonra o satırdaki Servis Anahtarı düğmesinden anahtarı kopyalayın. Test bilgileri Hepsiburada\'nın e-postasındadır; ikisi farklıdır.',
    authFailureHint:
      'Hepsiburada için kontrol edin: Ortam seçimi bilgilerle uyuşmalı (test bilgileri canlıda çalışmaz). API kullanıcı adı, servis anahtarı ve User-Agent Hepsiburada\'nın yazısındaki değerler olmalı. Sorun sürerse API Entegratör Yetkilendirme talebi açın.',
    baseUrls: {
      live: 'https://oms-external.hepsiburada.com',
      test: 'https://oms-external-sit.hepsiburada.com',
    },
    fields: [
      {
        key: 'merchantId',
        label: 'Merchant ID',
        secret: false,
        help: 'Satıcı panelindeki Mağaza ID (Merchant ID). Test ve canlıda farklıdır.',
      },
      {
        key: 'username',
        label: 'API kullanıcı adı',
        secret: false,
        help: 'Merchant ID ile aynı değeri yazın.',
      },
      {
        key: 'password',
        label: 'Servis anahtarı',
        secret: true,
        help: 'Canlıda remaks_dev satırındaki Servis Anahtarı, testte e-postadaki Secretkey. Mağaza şifreniz değildir.',
      },
      {
        key: 'userAgent',
        label: 'User-Agent',
        secret: false,
        help: 'remaks_dev yazın.',
      },
    ],
  },
  {
    code: 'n11',
    whereToFind: 'Satıcı paneli, Hesabım, API Hesapları sayfası.',
    fields: [
      { key: 'appKey', label: 'App Key', secret: true },
      { key: 'appSecret', label: 'App Secret', secret: true },
    ],
  },
  {
    code: 'idefix',
    whereToFind: 'Satıcı paneli, Hesap Bilgilerim, Entegrasyon Bilgileri, "Yeni API Oluştur". Anahtarlar kayıtlı e-posta adresinize gönderilir.',
    fields: [
      { key: 'vendorId', label: 'Satıcı ID (Vendor ID)', secret: false },
      { key: 'apiKey', label: 'API Key', secret: true },
      { key: 'apiSecret', label: 'API Secret', secret: true },
    ],
  },
  {
    code: 'pazarama',
    whereToFind: 'İş Ortağım paneli, Hesap Bilgileri, Entegrasyon Bilgileri. API Secret ekranda yalnızca bir kez görünür; yenisini üretirseniz eskisi hemen iptal olur.',
    fields: [
      { key: 'clientId', label: 'API Key (Client ID)', secret: false },
      { key: 'clientSecret', label: 'API Secret (Client Secret)', secret: true },
    ],
  },
  {
    code: 'koctas',
    whereToFind: 'koctas.mirakl.net adresinde profil simgesi, Kişisel ayarlar, API anahtarı sekmesi, "Yeni bir anahtar oluştur".',
    fields: [{ key: 'apiKey', label: 'API anahtarı', secret: true }],
  },
  {
    code: 'pttavm',
    whereToFind: 'PttAVM mağazanız için Api Key ve Access Token bilgilerini entegrasyon@pttavm.com adresinden isteyin.',
    fields: [
      { key: 'apiKey', label: 'Api Key', secret: true },
      { key: 'accessToken', label: 'Access Token', secret: true },
    ],
  },
];

const STORE_NAME: Record<Store, string> = { remaks: 'Remaks', modaks: 'Modaks', violet: 'Violet' };

/**
 * Hepsiburada geliştirici kullanıcısını mağaza başına verir; remaks_dev yalnızca
 * Remaks'ındır. Diğer mağazaların formu kendi kullanıcısını istemeli.
 */
function forStore(def: MarketplaceDef, store: Store): MarketplaceDef {
  if (baseMarketplace(def.code) !== 'hepsiburada' || store === 'remaks') return def;
  return {
    ...def,
    whereToFind: def.whereToFind.replace(
      '"remaks_dev" aratıp',
      'Hepsiburada\'nın bu mağaza için bildirdiği geliştirici kullanıcısını aratıp',
    ),
    fields: def.fields.map((field) => ({
      ...field,
      help: field.help
        ?.replace('remaks_dev satırındaki', 'bu mağazanın geliştirici kullanıcısının satırındaki')
        .replace('remaks_dev yazın.', 'Hepsiburada\'nın bu mağaza için verdiği kullanıcı adını yazın, remaks_dev değil.'),
    })),
  };
}

/** Bir pazaryerinin mağazalarında alanlar aynı, hesap bilgileri ayrıdır. */
export const MARKETPLACE_DEFS: MarketplaceDef[] = MARKETPLACES.map((code): MarketplaceDef => {
  const def = forStore(BASE_DEFS.find((d) => d.code === baseMarketplace(code))!, storeOf(code));
  return { ...def, code, whereToFind: `${STORE_NAME[storeOf(code)]} mağazası için: ${def.whereToFind}` };
});

export interface StoredEntry {
  environment: Environment;
  values: Record<string, string>;
}
export type StoredCredentials = Partial<Record<Marketplace, StoredEntry>>;

const defOf = (marketplace: Marketplace): MarketplaceDef =>
  MARKETPLACE_DEFS.find((d) => d.code === marketplace)!;

export function loadCredentials(path: string): StoredCredentials {
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, 'utf8')) as StoredCredentials;
}

/** Yazma yarıda kesilirse eski dosya bozulmasın diye önce geçici dosyaya yazılır. */
export function saveCredentials(path: string, data: StoredCredentials): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  writeFileSync(temp, JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(temp, path);
  rmSync(temp, { force: true });
}

export const configSection = (config: Config, marketplace: Marketplace) =>
  config[marketplace] as unknown as Record<string, string>;

export function applyEntry(config: Config, marketplace: Marketplace, entry: StoredEntry): void {
  const section = configSection(config, marketplace);
  for (const field of defOf(marketplace).fields) section[field.key] = entry.values[field.key] ?? '';
  const def = defOf(marketplace);
  if (def.baseUrls && !config.baseUrlOverride[marketplace]) section.baseUrl = def.baseUrls[entry.environment];
}

export function clearEntry(config: Config, marketplace: Marketplace): void {
  applyEntry(config, marketplace, { environment: 'live', values: {} });
}

export function applyStored(config: Config, stored: StoredCredentials): void {
  for (const def of MARKETPLACE_DEFS) {
    const entry = stored[def.code];
    if (entry) applyEntry(config, def.code, entry);
  }
}

/** Bağlantı testi reddedildiyse hata mesajına pazaryerine özel yönlendirmeyi ekler. */
export function connectionFailureMessage(marketplace: Marketplace, message: string): string {
  const hint = defOf(marketplace).authFailureHint;
  return hint && message.includes('kabul etmedi') ? `${message} ${hint}` : message;
}

/** Hesabı ayırt eden alan. */
const IDENTITY_FIELD: Record<BaseMarketplace, string> = {
  trendyol: 'sellerId',
  hepsiburada: 'merchantId',
  n11: 'appKey',
  idefix: 'vendorId',
  pazarama: 'clientId',
  koctas: 'apiKey',
  pttavm: 'apiKey',
};

/** Aynı hesap iki mağaza formuna girilirse her sipariş iki kez sayılırdı. */
export function duplicateStoreError(config: Config, marketplace: Marketplace, entry: StoredEntry): string | null {
  const field = IDENTITY_FIELD[baseMarketplace(marketplace)];
  const wanted = entry.values[field];
  const taken = siblingStores(marketplace).some((store) => {
    const other = configSection(config, store)[field];
    return Boolean(other) && other === wanted;
  });
  return taken
    ? 'Bu hesap aynı pazaryerinin diğer mağazasında kayıtlı. Aynı mağaza iki kez eklenirse siparişler çift sayılır.'
    : null;
}

const MAX_VALUE_LENGTH = 500;

export interface MergeResult {
  entry?: StoredEntry;
  error?: string;
}

/**
 * Formdan gelen değerleri kayıtlılarla birleştirir. Şifre alanları tarayıcıya geri
 * gönderilmediği için boş bırakılan şifre "değişmedi" anlamına gelir.
 */
export function mergeEntry(
  marketplace: Marketplace,
  current: Record<string, string>,
  input: { environment?: unknown; values?: unknown },
): MergeResult {
  const def = defOf(marketplace);
  const values = typeof input.values === 'object' && input.values !== null ? (input.values as Record<string, unknown>) : {};
  const merged: Record<string, string> = {};
  const missing: string[] = [];

  for (const field of def.fields) {
    const raw = values[field.key];
    if (raw !== undefined && typeof raw !== 'string') return { error: `${field.label} metin olmalı` };
    const trimmed = (raw ?? '').trim();
    if (trimmed.length > MAX_VALUE_LENGTH) return { error: `${field.label} çok uzun` };
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(trimmed)) return { error: `${field.label} geçersiz karakter içeriyor` };
    // Kimlik ve anahtarlarda boşluk olmaz; e-postadan kopyalanırken araya girer ve 401 verdirir.
    const typed = trimmed.replace(/[\s​﻿]/g, '');
    const value = typed || (field.secret ? (current[field.key] ?? '') : '');
    if (!value) missing.push(field.label);
    merged[field.key] = value;
  }
  if (missing.length > 0) return { error: `Eksik alan: ${missing.join(', ')}` };

  const environment: Environment = input.environment === 'test' && def.baseUrls ? 'test' : 'live';
  return { entry: { environment, values: merged } };
}

export interface FieldView {
  key: string;
  label: string;
  secret: boolean;
  help?: string;
  /** Yalnızca şifre olmayan alanlarda dolu. Şifreler tarayıcıya hiç gönderilmez. */
  value: string;
  saved: boolean;
}

export interface MarketplaceView {
  code: Marketplace;
  whereToFind: string;
  supportsTestEnvironment: boolean;
  environment: Environment;
  configured: boolean;
  fields: FieldView[];
}

export function describeCredentials(config: Config, stored: StoredCredentials): MarketplaceView[] {
  return MARKETPLACE_DEFS.map((def) => {
    const section = configSection(config, def.code);
    const fields = def.fields.map((field): FieldView => {
      const value = section[field.key] ?? '';
      return {
        key: field.key,
        label: field.label,
        secret: field.secret,
        ...(field.help ? { help: field.help } : {}),
        value: field.secret ? '' : value,
        saved: value !== '',
      };
    });
    return {
      code: def.code,
      whereToFind: def.whereToFind,
      supportsTestEnvironment: Boolean(def.baseUrls) && !config.baseUrlOverride[def.code],
      environment: stored[def.code]?.environment ?? 'live',
      configured: fields.every((f) => f.saved),
      fields,
    };
  });
}

/** Bu değer değişirse başka hesap ya da ortam demektir; eski hesabın siparişleri ekranda kalmamalı. */
export function accountIdentity(config: Config, marketplace: Marketplace): string {
  const section = configSection(config, marketplace);
  const base = baseMarketplace(marketplace);
  const account = section[IDENTITY_FIELD[base]] ?? '';
  // Bu iki pazaryerinde test ortamı var; ortam değişince hesap değişmiş sayılır.
  return base === 'trendyol' || base === 'hepsiburada' ? `${account}|${section.baseUrl}` : account;
}
