import { existsSync } from 'node:fs';
import type { Marketplace } from './domain.ts';

export interface Config {
  host: string;
  port: number;
  dbPath: string;
  syncIntervalMs: number;
  cutoffHour: number;
  panelPassword: string;
  /** Panel kendisi HTTPS sunacaksa sertifika ve anahtar dosyaları (TLS_CERT, TLS_KEY). */
  tlsCertFile: string;
  tlsKeyFile: string;
  /**
   * Panel önünde HTTPS sağlayan bir ara sunucu (nginx, Caddy, Cloudflare Tunnel...) varsa onun adresi
   * (PANEL_ADRESI, ör. https://panel.remaks.com.tr). Tarayıcıdan gelen istekler bu adresle kabul edilir.
   */
  publicOrigin: string;
  demo: boolean;
  credentialsPath: string;
  /** Günlük yedeklerin klasörü; boşsa yedek alınmaz. Başka bir diske (OneDrive, USB) yönlendirilebilir. */
  backupDir: string;
  backupKeep: number;
  /** .env ile adres verildiyse (yerel deneme gibi) ortam seçimi bu adresi değiştirmez. */
  baseUrlOverride: Partial<Record<Marketplace, boolean>>;
  trendyol: TrendyolSection;
  trendyol_modaks: TrendyolSection;
  hepsiburada: HepsiburadaSection;
  hepsiburada_modaks: HepsiburadaSection;
  hepsiburada_violet: HepsiburadaSection;
  n11: N11Section;
  n11_modaks: N11Section;
  idefix: IdefixSection;
  idefix_modaks: IdefixSection;
  pazarama: PazaramaSection;
  pazarama_modaks: PazaramaSection;
  koctas: KoctasSection;
  koctas_modaks: KoctasSection;
  pttavm: PttavmSection;
  pttavm_modaks: PttavmSection;
}

interface TrendyolSection { sellerId: string; apiKey: string; apiSecret: string; baseUrl: string; deadlineShiftMs: number }
interface HepsiburadaSection { merchantId: string; username: string; password: string; userAgent: string; baseUrl: string }
interface N11Section { appKey: string; appSecret: string; deadlineShiftMs: number }
interface IdefixSection { vendorId: string; apiKey: string; apiSecret: string; baseUrl: string }
interface PazaramaSection { clientId: string; clientSecret: string; baseUrl: string; tokenUrl: string }
interface KoctasSection { apiKey: string; baseUrl: string }
interface PttavmSection { apiKey: string; accessToken: string; baseUrl: string }

function numberEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} sayı olmalı, gelen değer: "${raw}"`);
  return value;
}

const HOUR_MS = 3_600_000;

export function loadConfig(argv: string[] = process.argv): Config {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const env = process.env;
  const demo = argv.includes('--demo');

  const cutoffHour = numberEnv('KARGO_KESIM_SAATI', 17);
  if (!Number.isInteger(cutoffHour) || cutoffHour < 0 || cutoffHour > 23) {
    throw new Error('KARGO_KESIM_SAATI 0 ile 23 arasında tam sayı olmalı');
  }
  const intervalMin = numberEnv('SYNC_INTERVAL_MIN', 5);
  if (intervalMin < 1) throw new Error('SYNC_INTERVAL_MIN en az 1 olmalı');

  // Modaks ve Violet mağazalarının adları Remaks'ınkilerle aynı, yalnızca öneki farklı: TRENDYOL_MODAKS_API_KEY gibi.
  // Adres ve saat kaydırma ayarları pazaryerine aittir, mağazalar ortak kullanır.
  const trendyol = (prefix: string): TrendyolSection => ({
    sellerId: env[`${prefix}_SELLER_ID`] ?? '',
    apiKey: env[`${prefix}_API_KEY`] ?? '',
    apiSecret: env[`${prefix}_API_SECRET`] ?? '',
    baseUrl: 'https://apigw.trendyol.com/integration/order/sellers',
    deadlineShiftMs: numberEnv('TRENDYOL_DEADLINE_SHIFT_HOURS', 0) * HOUR_MS,
  });
  const hepsiburada = (prefix: string): HepsiburadaSection => ({
    merchantId: env[`${prefix}_MERCHANT_ID`] ?? '',
    username: env[`${prefix}_USERNAME`] ?? '',
    password: env[`${prefix}_PASSWORD`] ?? '',
    userAgent: env[`${prefix}_USER_AGENT`] ?? '',
    baseUrl: (env.HEPSIBURADA_BASE_URL || 'https://oms-external.hepsiburada.com').replace(/\/$/, ''),
  });
  const n11 = (prefix: string): N11Section => ({
    appKey: env[`${prefix}_APP_KEY`] ?? '',
    appSecret: env[`${prefix}_APP_SECRET`] ?? '',
    deadlineShiftMs: numberEnv('N11_DEADLINE_SHIFT_HOURS', 0) * HOUR_MS,
  });
  const idefix = (prefix: string): IdefixSection => ({
    vendorId: env[`${prefix}_VENDOR_ID`] ?? '',
    apiKey: env[`${prefix}_API_KEY`] ?? '',
    apiSecret: env[`${prefix}_API_SECRET`] ?? '',
    baseUrl: (env.IDEFIX_BASE_URL || 'https://merchantapi.idefix.com').replace(/\/$/, ''),
  });
  const pazarama = (prefix: string): PazaramaSection => ({
    clientId: env[`${prefix}_CLIENT_ID`] ?? '',
    clientSecret: env[`${prefix}_CLIENT_SECRET`] ?? '',
    baseUrl: (env.PAZARAMA_BASE_URL || 'https://isortagimapi.pazarama.com').replace(/\/$/, ''),
    tokenUrl: env.PAZARAMA_TOKEN_URL || 'https://isortagimgiris.pazarama.com/connect/token',
  });
  const koctas = (prefix: string): KoctasSection => ({
    apiKey: env[`${prefix}_API_KEY`] ?? '',
    baseUrl: (env.KOCTAS_BASE_URL || 'https://koctas.mirakl.net').replace(/\/$/, ''),
  });
  const pttavm = (prefix: string): PttavmSection => ({
    apiKey: env[`${prefix}_API_KEY`] ?? '',
    accessToken: env[`${prefix}_ACCESS_TOKEN`] ?? '',
    baseUrl: (env.PTTAVM_BASE_URL || 'https://integration-api.pttavm.com').replace(/\/$/, ''),
  });

  let publicOrigin = '';
  if (!demo && env.PANEL_ADRESI) {
    let url: URL;
    try {
      url = new URL(env.PANEL_ADRESI);
    } catch {
      throw new Error(`PANEL_ADRESI geçerli bir adres değil: "${env.PANEL_ADRESI}"`);
    }
    if (url.protocol !== 'https:') throw new Error('PANEL_ADRESI https:// ile başlamalı.');
    publicOrigin = url.origin;
  }

  return {
    // Demo modu her zaman yalnızca bu bilgisayardan açılır: demo veritabanında ilk kurulum açıktır
    // ve demo yöneticisi gerçek API bilgileri dosyasına yazabilir.
    host: demo ? '127.0.0.1' : env.HOST || '127.0.0.1',
    port: numberEnv('PORT', 4310),
    tlsCertFile: demo ? '' : (env.TLS_CERT ?? ''),
    tlsKeyFile: demo ? '' : (env.TLS_KEY ?? ''),
    publicOrigin,
    // Demo verisi gerçek veriyle asla aynı dosyaya yazılmaz.
    dbPath: demo ? 'data/demo.db' : env.DB_PATH || 'data/remaks.db',
    syncIntervalMs: intervalMin * 60_000,
    cutoffHour,
    panelPassword: demo ? '' : (env.PANEL_PASSWORD ?? ''),
    demo,
    credentialsPath: env.CREDENTIALS_PATH || 'data/credentials.json',
    backupDir: demo ? '' : (env.YEDEK_KLASORU ?? 'data/yedek'),
    backupKeep: numberEnv('YEDEK_GUN', 14),
    baseUrlOverride: {
      hepsiburada: Boolean(env.HEPSIBURADA_BASE_URL),
      hepsiburada_modaks: Boolean(env.HEPSIBURADA_BASE_URL),
      hepsiburada_violet: Boolean(env.HEPSIBURADA_BASE_URL),
    },
    trendyol: trendyol('TRENDYOL'),
    trendyol_modaks: trendyol('TRENDYOL_MODAKS'),
    hepsiburada: hepsiburada('HEPSIBURADA'),
    hepsiburada_modaks: hepsiburada('HEPSIBURADA_MODAKS'),
    hepsiburada_violet: hepsiburada('HEPSIBURADA_VIOLET'),
    n11: n11('N11'),
    n11_modaks: n11('N11_MODAKS'),
    idefix: idefix('IDEFIX'),
    idefix_modaks: idefix('IDEFIX_MODAKS'),
    pazarama: pazarama('PAZARAMA'),
    pazarama_modaks: pazarama('PAZARAMA_MODAKS'),
    koctas: koctas('KOCTAS'),
    koctas_modaks: koctas('KOCTAS_MODAKS'),
    pttavm: pttavm('PTTAVM'),
    pttavm_modaks: pttavm('PTTAVM_MODAKS'),
  };
}
