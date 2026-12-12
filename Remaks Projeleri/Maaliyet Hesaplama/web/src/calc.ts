import { useMemo } from "react";
import type { Meta, Listing } from "./api.ts";
import type { Koli, Marketplace, Material } from "../../shared/types.ts";

export function useMaps(meta: Meta) {
  return useMemo(() => ({
    mats: new Map<number, Material>(meta.materials.map((m) => [m.id, m])),
    koli: new Map<string, Koli>(meta.koli.map((k) => [k.code, k])),
  }), [meta]);
}

export function commissionFor(mp: Marketplace, listings: Listing[]): number {
  const own = listings.filter((l) => l.marketplace_code === mp.code && l.commission != null).map((l) => l.commission!);
  if (!own.length) return mp.commission_default;
  const c = new Map<number, number>();
  for (const n of own) c.set(n, (c.get(n) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

export { MP_COLORS } from "./brand.tsx";
