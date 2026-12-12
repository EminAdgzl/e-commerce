import type { CatalogRow, CompetitionRow, ListingView } from '../../server/catalog.ts';
import type { Marketplace, PanelPage, Store } from '../../server/domain.ts';
import type { PreviewRow } from '../../server/pricing.ts';
import type { StoreStatus } from '../../server/sync.ts';
import type { PanelUser } from '../../server/users.ts';

export type { CatalogRow, CompetitionRow, ListingView, PanelUser, PreviewRow, StoreStatus, Store, Marketplace, PanelPage };

export interface MarketplaceMeta {
  label: string;
  write: { enabled: true; note?: string } | { enabled: false; reason: string };
  stock: { enabled: true; max: number; note?: string } | { enabled: false; reason: string };
  buybox: boolean;
  listPrice: boolean;
}

export interface Session {
  user: PanelUser | null;
  setupNeeded: boolean;
  demo: boolean;
  stores: Array<{ store: Store; label: string; configured: boolean }>;
  marketplaces: Record<Marketplace, MarketplaceMeta>;
}

export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(status: number, message: string, body: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/** Oturum düşünce uygulama giriş ekranına döner. */
let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (res.status === 401 && path !== '/api/login') onUnauthorized();
  if (!res.ok) {
    const message = (data as { error?: string } | null)?.error ?? `Sunucu hatası (${res.status})`;
    throw new ApiError(res.status, message, data);
  }
  return data as T;
}

/** Dosya indirme (Excel). */
export async function download(path: string, fallbackName: string): Promise<void> {
  const res = await fetch(path, { credentials: 'same-origin' });
  if (!res.ok) throw new ApiError(res.status, 'Dosya hazırlanamadı', null);
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') ?? '';
  const match = /filename\*=UTF-8''([^;]+)/.exec(disposition);
  const name = match ? decodeURIComponent(match[1]!) : fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const fileToBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** Bir ilan için gönderilecek değişiklik: fiyat, stok ya da ikisi (değişmeyen null). */
export interface PriceRequest {
  store: Store;
  key: string;
  newSale: number | null;
  newList: number | null;
  newQty?: number | null;
}
