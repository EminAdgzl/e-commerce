import { existsSync } from 'node:fs';

export interface Config {
  host: string;
  port: number;
  dbPath: string;
  credentialsPath: string;
  /** Sipariş panelinin API bilgileri dosyası; "Sipariş panelinden al" düğmesi buradan okur. */
  orderPanelCredentialsPath: string;
  /** Ürün ve fiyatların çekilme aralığı. */
  syncIntervalMs: number;
  /** Buybox sorgusunun aralığı. */
  buyboxIntervalMs: number;
  /** Panel önündeki HTTPS ara sunucusunun adresi (ör. https://fiyat.remaks.com.tr). */
  publicOrigin: string;
  /** Panel kendi sertifikasıyla HTTPS sunacaksa. */
  tlsCertFile: string;
  tlsKeyFile: string;
  demo: boolean;
  backupDir: string;
  backupKeep: number;
}

function numberEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} sayı olmalı, gelen değer: "${raw}"`);
  return value;
}

export function loadConfig(argv: string[] = process.argv): Config {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const env = process.env;
  const demo = argv.includes('--demo');

  const syncMin = numberEnv('FIYAT_CEKIM_DAKIKA', 15);
  if (syncMin < 5) throw new Error('FIYAT_CEKIM_DAKIKA en az 5 olmalı');
  const buyboxMin = numberEnv('BUYBOX_DAKIKA', 15);
  if (buyboxMin < 15) throw new Error('BUYBOX_DAKIKA en az 15 olmalı');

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
    // Demo modu her zaman yalnızca bu bilgisayardan açılır.
    host: demo ? '127.0.0.1' : env.HOST || '127.0.0.1',
    port: numberEnv('PORT', 4330),
    dbPath: demo ? 'data/demo.db' : env.DB_PATH || 'data/fiyat.db',
    credentialsPath: demo ? 'data/demo-credentials.json' : env.CREDENTIALS_PATH || 'data/credentials.json',
    orderPanelCredentialsPath: env.SIPARIS_PANELI_API_DOSYASI || '../Remaks Sipariş/data/credentials.json',
    syncIntervalMs: syncMin * 60_000,
    buyboxIntervalMs: buyboxMin * 60_000,
    publicOrigin,
    tlsCertFile: demo ? '' : (env.TLS_CERT ?? ''),
    tlsKeyFile: demo ? '' : (env.TLS_KEY ?? ''),
    demo,
    backupDir: demo ? '' : (env.YEDEK_KLASORU ?? 'data/yedek'),
    backupKeep: numberEnv('YEDEK_GUN', 14),
  };
}
