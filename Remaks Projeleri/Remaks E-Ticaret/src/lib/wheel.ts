// Ödül çarkı: ödüller ve çıkma oranları. Oranlar müşteriye açıkça gösterilir; çarkın dilimleri de
// oranla orantılıdır, yani büyük görünen ödül gerçekten daha sık çıkar.
import { z } from "zod";
import { formatTry } from "./money";

// wallet: kupon yerine cüzdana RemiPara yüklenir (value kuruş).
export const WHEEL_KINDS = ["percent", "fixed", "free_shipping", "gift", "wallet"] as const;

export const wheelPrizeSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().trim().min(2, "Ödül adı en az 2 karakter olmalı.").max(40),
  kind: z.enum(WHEEL_KINDS),
  // percent: yüzde, fixed ve wallet: kuruş, diğerlerinde 0.
  value: z.number().int().min(0),
  maxDiscountKurus: z.number().int().positive().nullable(),
  minCartKurus: z.number().int().min(0),
  // Çıkma ağırlığı. Oran = ağırlık / toplam ağırlık.
  weight: z.number().int().min(0).max(10_000),
});

export const wheelSchema = z
  .object({
    enabled: z.boolean(),
    // Kazanılan kupon kaç gün geçerli.
    validityDays: z.number().int().min(1).max(90),
    prizes: z.array(wheelPrizeSchema).min(2, "Çarkta en az 2 ödül olmalı.").max(8, "Çarkta en fazla 8 ödül olabilir."),
  })
  .superRefine((wheel, ctx) => {
    if (wheel.prizes.every((prize) => prize.weight === 0)) ctx.addIssue({ code: "custom", message: "En az bir ödülün çıkma oranı 0'dan büyük olmalı." });
    for (const prize of wheel.prizes) {
      if (prize.kind === "percent" && (prize.value < 1 || prize.value > 50)) ctx.addIssue({ code: "custom", message: `${prize.label}: yüzde 1 ile 50 arasında olmalı.` });
      if (prize.kind === "fixed" && prize.value < 1_00) ctx.addIssue({ code: "custom", message: `${prize.label}: indirim tutarı yaz.` });
      if (prize.kind === "wallet" && (prize.value < 1_00 || prize.value > 5_000_00)) ctx.addIssue({ code: "custom", message: `${prize.label}: RemiPara tutarı 1 ile 5.000 arasında olmalı.` });
    }
  });

export type WheelPrize = z.infer<typeof wheelPrizeSchema>;
export type Wheel = z.infer<typeof wheelSchema>;

/**
 * Varsayılan oranlar: her çeviren bir şey kazanır. Sık çıkanlar küçük ve sepet şartsız,
 * büyük ödüller büyük sepette ve tavanlı; ortalama indirim siparişin yaklaşık %5'i kadar kalır.
 */
export const DEFAULT_WHEEL: Wheel = {
  enabled: true,
  validityDays: 7,
  prizes: [
    { id: "yuzde5", label: "%5 indirim", kind: "percent", value: 5, maxDiscountKurus: 250_00, minCartKurus: 0, weight: 35 },
    { id: "kargo", label: "Kargo bedava", kind: "free_shipping", value: 0, maxDiscountKurus: null, minCartKurus: 0, weight: 25 },
    { id: "yuzde10", label: "%10 indirim", kind: "percent", value: 10, maxDiscountKurus: 500_00, minCartKurus: 1500_00, weight: 15 },
    { id: "para25", label: "25 RemiPara", kind: "wallet", value: 25_00, maxDiscountKurus: null, minCartKurus: 0, weight: 12 },
    { id: "para50", label: "50 RemiPara", kind: "wallet", value: 50_00, maxDiscountKurus: null, minCartKurus: 0, weight: 10 },
    { id: "yuzde15", label: "%15 indirim", kind: "percent", value: 15, maxDiscountKurus: 750_00, minCartKurus: 3000_00, weight: 3 },
  ],
};

const totalWeight = (prizes: WheelPrize[]) => prizes.reduce((sum, prize) => sum + prize.weight, 0);

/** Müşteriye gösterilen yüzde: ağırlıktan hesaplanır, toplamı 100 eder. */
export function prizeChances(prizes: WheelPrize[]): number[] {
  const total = totalWeight(prizes);
  return prizes.map((prize) => (total > 0 ? (prize.weight / total) * 100 : 0));
}

/** Yüzdeyi okunur yazar: 35, 2,5, 0,4 gibi. */
export function formatChance(chance: number) {
  const rounded = chance >= 10 ? Math.round(chance) : Math.round(chance * 10) / 10;
  return `%${rounded.toLocaleString("tr-TR")}`;
}

/** roll, 0 ile toplam ağırlık arasında rastgele bir tam sayı: sunucu güvenli rastgeleyle üretir. */
export function pickPrize(prizes: WheelPrize[], roll: number): WheelPrize {
  let cursor = roll;
  for (const prize of prizes) {
    if (cursor < prize.weight) return prize;
    cursor -= prize.weight;
  }
  return prizes.findLast((prize) => prize.weight > 0) ?? prizes[0];
}

export function wheelTotalWeight(prizes: WheelPrize[]) {
  return totalWeight(prizes);
}

/** Ödülün şartları, müşteriye tek satırda. */
export function prizeTerms(prize: WheelPrize) {
  if (prize.kind === "wallet") return "Cüzdanına anında yüklenir, 7 gün içinde sepette kullanırsın";
  const parts = [
    prize.minCartKurus > 0 ? `${formatTry(prize.minCartKurus)} ve üzeri sepette` : "Sepet şartı yok",
    prize.maxDiscountKurus !== null ? `en fazla ${formatTry(prize.maxDiscountKurus)}` : "",
  ].filter(Boolean);
  return parts.join(", ");
}

/** Çarkın dilimine sığan kısa ad. */
export function prizeShortLabel(prize: WheelPrize) {
  if (prize.kind === "percent") return `%${prize.value}`;
  if (prize.kind === "fixed") return `${Math.round(prize.value / 100).toLocaleString("tr-TR")} TL`;
  if (prize.kind === "free_shipping") return "Kargo";
  if (prize.kind === "wallet") return `${Math.round(prize.value / 100).toLocaleString("tr-TR")} Para`;
  return "Hediye";
}

/** Müşteriye giden çark: oranı 0 olan ödül gösterilmez, ağırlık değil yüzde gider. */
export function wheelView(wheel: Wheel) {
  const prizes = wheel.prizes.filter((prize) => prize.weight > 0);
  const chances = prizeChances(prizes);
  return {
    validityDays: wheel.validityDays,
    prizes: prizes.map((prize, index) => ({
      id: prize.id,
      label: prize.label,
      short: prizeShortLabel(prize),
      chance: chances[index],
      chanceText: formatChance(chances[index]),
      terms: prizeTerms(prize),
      wallet: prize.kind === "wallet",
    })),
  };
}
