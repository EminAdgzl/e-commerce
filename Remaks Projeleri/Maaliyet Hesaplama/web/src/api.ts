import type { Koli, Marketplace, Material, RecipeItem, Role, Settings, Tariff, CostBreakdown } from "../../shared/types.ts";

export class ApiError extends Error {
  status: number;
  constructor(status: number, msg: string) { super(msg); this.status = status; }
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(0, "Sunucuya ulaşılamıyor. BASLAT.bat penceresi açık mı? Kapattıysanız BASLAT.bat'ı yeniden çalıştırın.");
  }
  if (!r.ok) {
    let msg = `Hata (${r.status})`;
    try { msg = (await r.json()).error ?? msg; } catch { /* yok */ }
    if (r.status === 401 && url !== "/api/login" && url !== "/api/me") window.dispatchEvent(new Event("remaks:logout"));
    throw new ApiError(r.status, msg);
  }
  return r.json() as Promise<T>;
}

/** Excel dosyasını ham olarak gönderir */
export async function upload<T>(url: string, file: File): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { method: "POST", body: file, headers: { "Content-Type": "application/octet-stream" }, credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "Sunucuya ulaşılamıyor. BASLAT.bat penceresi açık mı?");
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, j.error ?? `Hata (${r.status})`);
  return j as T;
}

export const api = {
  get: <T,>(u: string) => req<T>("GET", u),
  post: <T,>(u: string, b?: unknown) => req<T>("POST", u, b ?? {}),
  put: <T,>(u: string, b?: unknown) => req<T>("PUT", u, b ?? {}),
  del: <T,>(u: string) => req<T>("DELETE", u),
};

export interface Me { id: number; username: string; full_name: string; role: Role; must_change: boolean }

export interface Meta {
  settings: Settings;
  marketplaces: Marketplace[];
  tariffs: Record<string, Tariff>;
  materials: Material[];
  koli: Koli[];
  categories: string[];
  listing_count: number;
}

export interface MpSummary {
  code: string; commission: number; onerilen: number | null; onerilen_kar: number | null;
  mevcut_fiyat: number | null; mevcut_kar: number | null; mevcut_marj: number | null; barem: boolean; uyari: string | null;
}

export interface ModelSummary {
  id: number; code: string; name: string; category: string; kind: "uretim" | "fason"; active: boolean;
  maliyet: CostBreakdown; packages: number[]; listing_count: number; unconfirmed: number; hedef_marj: number;
  mp: Record<string, MpSummary>; uyarilar: string[]; updated_at: string; image_url: string | null;
}

export interface Listing {
  id: number; marketplace_code: string; barcode: string; stock_code: string; name: string; category: string;
  brand: string; color: string; price: number | null; commission: number | null; desi: number | null; paket: number | null;
  model_id: number | null; match_status: "onaylandi" | "onerildi" | "zayif" | "eslesmedi" | "fason";
  match_score: number | null; model_code?: string | null; model_name?: string | null;
}

export interface Variant { ad: string; renk: string; link: string; gorsel: string | null; kategori: string }

export interface ModelDetail {
  model: {
    id: number; code: string; name: string; category: string; kind: "uretim" | "fason"; alis_fiyati: number | null;
    paketleme_orani: number | null; iade_orani: number | null; hedef_marj: number | null; packages: number[];
    excel_toplam: number | null; excel_karsiz: number | null; source: string; import_notes: string[]; notes: string;
    active: number; updated_at: string; updated_by: string | null;
    prices: Record<string, number>; commissions: Record<string, number>;
    image_url: string | null; variants: Variant[];
  };
  items: RecipeItem[];
  listings: Listing[];
  history: { at: string; maliyet: number; reason: string; username: string | null }[];
}

export const ROLE_LABEL: Record<Role, string> = { superadmin: "Süper Admin", yonetici: "Yönetici", personel: "Personel" };
const LEVEL: Record<Role, number> = { personel: 1, yonetici: 2, superadmin: 3 };
export const canDo = (me: Me | null, min: Role) => !!me && LEVEL[me.role] >= LEVEL[min];

/** "1.234,5" / "1234.5" / "12,5" → sayı */
export function parseNum(v: string): number | null {
  const s = v.trim().replace(/\s|₺|%/g, "");
  if (!s) return null;
  const norm = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  const n = Number(norm);
  return isFinite(n) ? n : null;
}

export const fmtNum = (n: number | null | undefined, d = 2) =>
  n == null || !isFinite(n) ? "" : n.toLocaleString("tr-TR", { minimumFractionDigits: 0, maximumFractionDigits: d });
