"use client";

import { Plus, Trash2 } from "lucide-react";
import { formatChance, prizeChances, WHEEL_KINDS, type Wheel, type WheelPrize } from "@/lib/wheel";

const KIND_LABEL: Record<(typeof WHEEL_KINDS)[number], string> = {
  percent: "Yüzde indirim",
  fixed: "Tutar indirimi",
  free_shipping: "Kargo bedava",
  gift: "Hediye ürün",
  wallet: "RemiPara (cüzdana)",
};

export type WheelStat = { prizeId: string; spins: number; used: number };

// Panelde tutarlar TL olarak yazılır, kuruşa çevrilerek saklanır.
const toTl = (kurus: number | null) => (kurus === null ? "" : String(Math.round(kurus / 100)));
const fromTl = (text: string) => {
  const value = Number.parseInt(text.replace(/\D/g, ""), 10);
  return Number.isFinite(value) ? value * 100 : 0;
};

export function WheelEditor({ value, onChange, stats }: { value: Wheel; onChange: (wheel: Wheel) => void; stats: WheelStat[] }) {
  const chances = prizeChances(value.prizes);
  const totalSpins = stats.reduce((sum, row) => sum + row.spins, 0);
  const patchPrize = (index: number, next: Partial<WheelPrize>) => onChange({ ...value, prizes: value.prizes.map((prize, i) => (i === index ? { ...prize, ...next } : prize)) });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <label className="flex min-h-10 items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={value.enabled} onChange={(event) => onChange({ ...value, enabled: event.target.checked })} className="size-[18px] accent-brand" />
          Çark sitede açık
        </label>
        <label className="flex items-center gap-2 text-sm font-medium">
          Kupon geçerliliği
          <input type="number" min={1} max={90} value={value.validityDays} onChange={(event) => onChange({ ...value, validityDays: Number(event.target.value) || 1 })} className="field !w-20" />
          gün
        </label>
      </div>

      <p className="rounded-xl bg-paper p-3 text-sm">
        Çıkma oranı, ödülün ağırlığının toplam ağırlığa bölümüdür ve müşteriye aynen gösterilir. Sık çıkanları küçük ve sepet şartsız, büyük ödülleri büyük sepete ve tavana bağlamak hem müşteriyi sevindirir hem kârı korur. Hediye ödülünde hediyeyi siparişe sen eklersin; sipariş sayfasında uyarı çıkar.
      </p>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 pr-2 font-medium">Ödül adı</th>
              <th className="py-1 pr-2 font-medium">Tür</th>
              <th className="py-1 pr-2 font-medium">Değer</th>
              <th className="py-1 pr-2 font-medium">En az sepet (TL)</th>
              <th className="py-1 pr-2 font-medium">Tavan (TL)</th>
              <th className="py-1 pr-2 font-medium">Ağırlık</th>
              <th className="py-1 pr-2 font-medium">Şans</th>
              <th className="py-1 pr-2 font-medium">Çıkan / kullanılan</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {value.prizes.map((prize, index) => {
              const stat = stats.find((row) => row.prizeId === prize.id);
              return (
                <tr key={prize.id} className="border-t border-line align-middle">
                  <td className="py-1.5 pr-2"><input className="field !min-h-10" value={prize.label} maxLength={40} onChange={(event) => patchPrize(index, { label: event.target.value })} /></td>
                  <td className="py-1.5 pr-2">
                    <select className="field !min-h-10" value={prize.kind} onChange={(event) => patchPrize(index, { kind: event.target.value as WheelPrize["kind"], value: 0, maxDiscountKurus: null })}>
                      {WHEEL_KINDS.map((kind) => <option key={kind} value={kind}>{KIND_LABEL[kind]}</option>)}
                    </select>
                  </td>
                  <td className="py-1.5 pr-2">
                    {prize.kind === "percent" && (
                      <span className="flex items-center gap-1">% <input className="field !min-h-10 !w-16" inputMode="numeric" value={prize.value || ""} onChange={(event) => patchPrize(index, { value: Number.parseInt(event.target.value.replace(/\D/g, ""), 10) || 0 })} /></span>
                    )}
                    {prize.kind === "wallet" && (
                      <span className="flex items-center gap-1"><input className="field !min-h-10 !w-20" inputMode="numeric" value={toTl(prize.value)} onChange={(event) => patchPrize(index, { value: fromTl(event.target.value) })} /> RemiPara</span>
                    )}
                    {prize.kind === "fixed" && (
                      <span className="flex items-center gap-1"><input className="field !min-h-10 !w-20" inputMode="numeric" value={toTl(prize.value)} onChange={(event) => patchPrize(index, { value: fromTl(event.target.value) })} /> TL</span>
                    )}
                    {(prize.kind === "free_shipping" || prize.kind === "gift") && <span className="text-muted">-</span>}
                  </td>
                  <td className="py-1.5 pr-2"><input className="field !min-h-10 !w-24" inputMode="numeric" value={toTl(prize.minCartKurus) === "0" ? "" : toTl(prize.minCartKurus)} placeholder="Şartsız" onChange={(event) => patchPrize(index, { minCartKurus: fromTl(event.target.value) })} /></td>
                  <td className="py-1.5 pr-2">
                    {prize.kind === "percent" ? (
                      <input className="field !min-h-10 !w-24" inputMode="numeric" value={toTl(prize.maxDiscountKurus)} placeholder="Tavansız" onChange={(event) => patchPrize(index, { maxDiscountKurus: fromTl(event.target.value) || null })} />
                    ) : (
                      <span className="text-muted">-</span>
                    )}
                  </td>
                  <td className="py-1.5 pr-2"><input className="field !min-h-10 !w-20" inputMode="numeric" value={prize.weight} onChange={(event) => patchPrize(index, { weight: Number.parseInt(event.target.value.replace(/\D/g, ""), 10) || 0 })} /></td>
                  <td className="price py-1.5 pr-2 font-semibold">{formatChance(chances[index])}</td>
                  <td className="price py-1.5 pr-2 text-muted">{stat ? `${stat.spins} / ${stat.used}` : "0 / 0"}</td>
                  <td className="py-1.5">
                    <button type="button" aria-label={`${prize.label} ödülünü sil`} disabled={value.prizes.length <= 2} onClick={() => onChange({ ...value, prizes: value.prizes.filter((_, i) => i !== index) })} className="flex size-10 items-center justify-center rounded-full text-danger hover:bg-paper disabled:opacity-30">
                      <Trash2 aria-hidden className="size-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {value.prizes.length < 8 ? (
          <button
            type="button"
            onClick={() => onChange({ ...value, prizes: [...value.prizes, { id: crypto.randomUUID().slice(0, 12), label: "Yeni ödül", kind: "percent", value: 5, maxDiscountKurus: null, minCartKurus: 0, weight: 5 }] })}
            className="btn btn-ghost"
          >
            <Plus aria-hidden className="size-4" /> Ödül ekle
          </button>
        ) : (
          <span />
        )}
        <p className="price text-sm text-muted">Şimdiye kadar {totalSpins} kez çevrildi.</p>
      </div>
    </div>
  );
}
