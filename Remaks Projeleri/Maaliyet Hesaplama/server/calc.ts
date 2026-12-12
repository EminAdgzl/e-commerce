// Sunucu tarafı toplu hesaplama (liste, rapor, dışa aktarma)
import { db, getKoli, getMarketplaces, getMaterials, getSettings, getTariffs } from "./db.ts";
import { computeCost, evaluate, recommend, baremHint } from "../shared/pricing.ts";
import type { CostBreakdown, Koli, Marketplace, Material, RecipeItem, Settings, Tariff } from "../shared/types.ts";

export interface Ctx {
  mats: Map<number, Material>;
  koli: Map<string, Koli>;
  s: Settings;
  mps: Marketplace[];
  tariffs: Record<string, Tariff>;
}

export function loadCtx(): Ctx {
  return { mats: getMaterials(), koli: getKoli(), s: getSettings(), mps: getMarketplaces(), tariffs: getTariffs() };
}

export interface ModelRow {
  id: number; code: string; name: string; category: string; kind: "uretim" | "fason"; alis_fiyati: number | null;
  paketleme_orani: number | null; iade_orani: number | null; hedef_marj: number | null; packages: string;
  excel_toplam: number | null; excel_karsiz: number | null; source: string; import_notes: string; notes: string;
  active: number; updated_at: string; updated_by: string | null; prices: string; commissions: string;
  image_url?: string | null; variants?: string;
}

export interface ListingRow {
  id: number; marketplace_code: string; barcode: string; stock_code: string; name: string; category: string;
  brand: string; color: string; price: number | null; commission: number | null; desi: number | null;
  paket: number | null; model_id: number | null; match_status: string; match_score: number | null;
}

export interface MpSummary {
  code: string;
  commission: number;
  onerilen: number | null;
  onerilen_kar: number | null;
  mevcut_fiyat: number | null;
  mevcut_kar: number | null;
  mevcut_marj: number | null;
  barem: boolean;
  uyari: string | null;
}

export interface ModelSummary {
  id: number; code: string; name: string; category: string; kind: string; active: boolean;
  maliyet: CostBreakdown; packages: number[]; listing_count: number; unconfirmed: number;
  hedef_marj: number; mp: Record<string, MpSummary>; uyarilar: string[]; updated_at: string; image_url: string | null;
}

function mode(nums: number[]): number | null {
  if (!nums.length) return null;
  const c = new Map<number, number>();
  for (const n of nums) c.set(n, (c.get(n) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

export function commissionFor(mp: Marketplace, listings: ListingRow[]): number {
  const own = listings.filter((l) => l.marketplace_code === mp.code && l.commission != null).map((l) => l.commission!);
  return mode(own) ?? mp.commission_default;
}

export function summarize(ctx: Ctx, m: ModelRow, items: RecipeItem[], listings: ListingRow[]): ModelSummary {
  const cost = computeCost({ kind: m.kind, alis_fiyati: m.alis_fiyati, paketleme_orani: m.paketleme_orani,
    iade_orani: m.iade_orani, items }, ctx.mats, ctx.koli, ctx.s);
  const packages = JSON.parse(m.packages) as number[];
  const uyarilar = [...cost.eksikler];
  if (!packages.length) uyarilar.push("Desi girilmedi");
  if (m.updated_by === "aktarım") {
    const notes = JSON.parse(m.import_notes) as string[];
    if (notes.some((n) => n.includes("hesaplanmamış") || n.includes("boş parça"))) uyarilar.push("Excel'de reçete tamamlanmamış — kontrol edin");
  }
  // reçete aktarım araçlarının "⚠" notları: ürün elle kaydedilince (updated_by değişince) kalkar
  if (m.updated_by === "excel reçete aktarımı" || m.updated_by === "tahmini reçete") {
    for (const n of JSON.parse(m.import_notes || "[]") as string[]) if (n.startsWith("⚠ ")) uyarilar.push(n.slice(2));
  }
  const out: Record<string, MpSummary> = {};
  const prices = JSON.parse(m.prices || "{}") as Record<string, number>;
  const comms = JSON.parse(m.commissions || "{}") as Record<string, number>;
  for (const mp of ctx.mps) {
    if (!mp.active) continue;
    const t = ctx.tariffs[mp.code];
    const commission = comms[mp.code] ?? commissionFor(mp, listings);
    const inp = { cost: cost.maliyet, commission, packages };
    const target = m.hedef_marj ?? mp.hedef_marj ?? ctx.s.hedef_marj;
    const ok = cost.maliyet > 0 && packages.length > 0;
    const rec = ok ? recommend(inp, mp, t, ctx.s, target) : null;
    const lp = listings.filter((l) => l.marketplace_code === mp.code && l.price).map((l) => l.price!);
    const cur = prices[mp.code] ?? (lp.length ? Math.min(...lp) : null);
    const ev = ok && cur ? evaluate(cur, inp, mp, t, ctx.s) : null;
    out[mp.code] = {
      code: mp.code, commission, onerilen: rec?.fiyat ?? null, onerilen_kar: rec?.sonuc?.net_kar ?? null,
      mevcut_fiyat: cur, mevcut_kar: ev?.net_kar ?? null, mevcut_marj: ev?.marj ?? null,
      barem: !!rec?.sonuc?.kargo_barem,
      uyari: (ok && cur ? baremHint(cur, inp, mp, t, ctx.s) : null) ?? rec?.barem_uyarisi ?? null,
    };
  }
  return {
    id: m.id, code: m.code, name: m.name, category: m.category, kind: m.kind, active: !!m.active, maliyet: cost,
    packages, listing_count: listings.length,
    unconfirmed: listings.filter((l) => l.match_status === "onerildi" || l.match_status === "zayif").length,
    hedef_marj: m.hedef_marj ?? ctx.s.hedef_marj, mp: out, uyarilar, updated_at: m.updated_at, image_url: m.image_url ?? null,
  };
}

export function allSummaries(ctx = loadCtx(), includeInactive = false): ModelSummary[] {
  const models = db.prepare(`SELECT * FROM models ${includeInactive ? "" : "WHERE active=1"} ORDER BY category, name`)
    .all() as unknown as ModelRow[];
  const items = new Map<number, RecipeItem[]>();
  for (const it of db.prepare("SELECT * FROM recipe_items ORDER BY sort, id").all() as unknown as (RecipeItem & { model_id: number })[]) {
    const a = items.get(it.model_id) ?? [];
    a.push({ ...it });
    items.set(it.model_id, a);
  }
  const lst = new Map<number, ListingRow[]>();
  for (const l of db.prepare("SELECT * FROM listings WHERE model_id IS NOT NULL").all() as unknown as ListingRow[]) {
    const a = lst.get(l.model_id!) ?? [];
    a.push({ ...l });
    lst.set(l.model_id!, a);
  }
  return models.map((m) => summarize(ctx, { ...m }, items.get(m.id) ?? [], lst.get(m.id) ?? []));
}

export function modelCost(ctx: Ctx, m: ModelRow, items: RecipeItem[]): number {
  return computeCost({ kind: m.kind, alis_fiyati: m.alis_fiyati, paketleme_orani: m.paketleme_orani,
    iade_orani: m.iade_orani, items }, ctx.mats, ctx.koli, ctx.s).maliyet;
}
