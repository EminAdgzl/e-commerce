import type { StoredCredentials } from '../credentials.ts';
import { marketplaceOf, STORES, type Adapter, type Store } from '../domain.ts';
import type { HttpGet } from '../http-client.ts';
import { createDemoAdapter } from './demo.ts';
import { createHepsiburadaAdapter, HEPSIBURADA_PRICE_BATCH } from './hepsiburada.ts';
import { createIdefixAdapter, IDEFIX_PRICE_BATCH } from './idefix.ts';
import { createKoctasAdapter, KOCTAS_PRICE_BATCH } from './koctas.ts';
import { createPttavmAdapter, PTTAVM_PRICE_BATCH } from './pttavm.ts';
import { createN11Adapter, createPazaramaAdapter, N11_PRICE_BATCH, PAZARAMA_PRICE_BATCH } from './n11-pazarama.ts';
import { createTrendyolAdapter, TRENDYOL_PRICE_BATCH } from './trendyol.ts';

/** Bir istekte gönderilecek en fazla kalem; büyük işler bu boyutta parçalara bölünür. */
export const PRICE_BATCH: Record<string, number> = {
  trendyol: TRENDYOL_PRICE_BATCH,
  hepsiburada: HEPSIBURADA_PRICE_BATCH,
  idefix: IDEFIX_PRICE_BATCH,
  koctas: KOCTAS_PRICE_BATCH,
  pttavm: PTTAVM_PRICE_BATCH,
  n11: N11_PRICE_BATCH,
  pazarama: PAZARAMA_PRICE_BATCH,
};
export const priceBatchOf = (store: Store) => PRICE_BATCH[marketplaceOf(store)] ?? 500;

export function makeAdapter(store: Store, stored: StoredCredentials, http: HttpGet, demo: boolean): Adapter {
  if (demo) return createDemoAdapter(store);
  const entry = stored[store];
  const v = entry?.values ?? {};
  const environment = entry?.environment ?? 'live';
  const s = (k: string) => v[k] ?? '';
  switch (marketplaceOf(store)) {
    case 'trendyol':
      return createTrendyolAdapter(store, { sellerId: s('sellerId'), apiKey: s('apiKey'), apiSecret: s('apiSecret'), environment }, http);
    case 'hepsiburada':
      return createHepsiburadaAdapter(store, { merchantId: s('merchantId'), username: s('username'), password: s('password'), userAgent: s('userAgent'), environment }, http);
    case 'n11':
      return createN11Adapter(store, { appKey: s('appKey'), appSecret: s('appSecret') }, http);
    case 'idefix':
      return createIdefixAdapter(store, { vendorId: s('vendorId'), apiKey: s('apiKey'), apiSecret: s('apiSecret') }, http);
    case 'pazarama':
      return createPazaramaAdapter(store, { clientId: s('clientId'), clientSecret: s('clientSecret') }, http);
    case 'koctas':
      return createKoctasAdapter(store, { apiKey: s('apiKey') }, http);
    case 'pttavm':
      return createPttavmAdapter(store, { apiKey: s('apiKey'), accessToken: s('accessToken') }, http);
  }
}

export const makeAdapters = (stored: StoredCredentials, http: HttpGet, demo: boolean): Map<Store, Adapter> =>
  new Map(STORES.map((s) => [s, makeAdapter(s, stored, http, demo)]));
