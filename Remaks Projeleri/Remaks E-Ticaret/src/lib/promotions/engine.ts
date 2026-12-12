// Kampanya motoru: veritabanı bilmez, saf hesaplama yapar. Tüm tutarlar kuruş.

export type EngineLine = {
  key: number;
  productId: number;
  categoryIds: number[];
  quantity: number;
  unitPriceKurus: number;
  // Üründe zaten indirim etiketi var mı?
  hasListDiscount: boolean;
};

export type EnginePromotion = {
  id: number;
  name: string;
  // gift: fiyatı düşürmez, siparişe hediye eklenir (çark ödülü).
  // bundle: "Takımı tamamla" — setteki ürünlerden en az minQuantity farklı ürün (0 ise hepsi) birlikte
  // alınınca, tamamlanan set adedi kadar o ürünlere value yüzde indirim.
  discountType: "percent" | "fixed" | "free_shipping" | "buy_x_get_y" | "gift" | "bundle";
  value: number;
  maxDiscountKurus: number | null;
  minCartKurus: number;
  minQuantity: number;
  buyQuantity: number;
  getQuantity: number;
  appliesTo: "all" | "categories" | "products";
  categoryIds: number[];
  productIds: number[];
  excludeDiscounted: boolean;
  stackable: boolean;
  priority: number;
  couponId: number | null;
  code: string | null;
};

export type AppliedPromotion = {
  promotionId: number;
  couponId: number | null;
  code: string | null;
  name: string;
  discountKurus: number;
};

export type EngineResult = {
  applied: AppliedPromotion[];
  lineDiscounts: Map<number, number>;
  discountKurus: number;
  shippingDiscountKurus: number;
  couponProblem: string | null;
};

function isEligible(line: EngineLine, promo: EnginePromotion) {
  if (promo.excludeDiscounted && line.hasListDiscount) return false;
  if (promo.appliesTo === "categories") return line.categoryIds.some((id) => promo.categoryIds.includes(id));
  if (promo.appliesTo === "products") return promo.productIds.includes(line.productId);
  return true;
}

/** Tutarı satırlara ağırlıklarıyla orantılı böler, kuruş kaybetmez. */
export function allocate(amount: number, weights: { key: number; weight: number }[]) {
  const total = weights.reduce((sum, w) => sum + w.weight, 0);
  const result = new Map<number, number>();
  if (total <= 0 || amount <= 0) return result;
  const shares = weights.map((w) => {
    const exact = (amount * w.weight) / total;
    return { key: w.key, floor: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  let left = amount - shares.reduce((sum, s) => sum + s.floor, 0);
  for (const share of [...shares].sort((a, b) => b.rest - a.rest || a.key - b.key)) {
    result.set(share.key, share.floor + (left > 0 ? 1 : 0));
    if (left > 0) left--;
  }
  return result;
}

type Remaining = Map<number, number>;

function conditionProblem(lines: EngineLine[], promo: EnginePromotion): string | null {
  const eligible = lines.filter((line) => isEligible(line, promo));
  if (eligible.length === 0) return "Sepetindeki ürünler bu indirim kapsamında değil.";
  const subtotal = eligible.reduce((sum, l) => sum + l.unitPriceKurus * l.quantity, 0);
  const quantity = eligible.reduce((sum, l) => sum + l.quantity, 0);
  if (promo.discountType === "bundle") {
    const need = bundleNeed(promo);
    const present = new Set(eligible.map((line) => line.productId)).size;
    if (present < need) return `Set indirimi için setten en az ${need} farklı ürün sepette olmalı.`;
    return subtotal < promo.minCartKurus ? `Bu indirim için kapsamdaki ürünlerin toplamı en az ${Math.ceil(promo.minCartKurus / 100).toLocaleString("tr-TR")} TL olmalı.` : null;
  }
  if (subtotal < promo.minCartKurus) {
    return `Bu indirim için kapsamdaki ürünlerin toplamı en az ${Math.ceil(promo.minCartKurus / 100).toLocaleString("tr-TR")} TL olmalı.`;
  }
  if (quantity < promo.minQuantity) return `Bu indirim için kapsamda en az ${promo.minQuantity} ürün olmalı.`;
  if (promo.discountType === "buy_x_get_y" && quantity < promo.buyQuantity + promo.getQuantity) {
    return `Bu indirim için kapsamda en az ${promo.buyQuantity + promo.getQuantity} ürün olmalı.`;
  }
  return null;
}

/** Set indiriminde kaç farklı ürünün birlikte alınması gerektiği (en az 2). */
export function bundleNeed(promo: Pick<EnginePromotion, "minQuantity" | "productIds">) {
  const all = Math.max(promo.productIds.length, 2);
  return promo.minQuantity >= 2 ? Math.min(promo.minQuantity, all) : all;
}

/** Tek kampanyanın satır indirimlerini hesaplar; kalan tutarların üstüne çıkmaz. */
function lineDiscountsOf(lines: EngineLine[], promo: EnginePromotion, remaining: Remaining) {
  const eligible = lines.filter((line) => isEligible(line, promo));
  const base = eligible.reduce((sum, l) => sum + (remaining.get(l.key) ?? 0), 0);
  let result = new Map<number, number>();

  if (promo.discountType === "percent") {
    const amount = Math.round((base * promo.value) / 100);
    result = allocate(amount, eligible.map((l) => ({ key: l.key, weight: remaining.get(l.key) ?? 0 })));
  } else if (promo.discountType === "fixed") {
    result = allocate(
      Math.min(promo.value, base),
      eligible.map((l) => ({ key: l.key, weight: remaining.get(l.key) ?? 0 })),
    );
  } else if (promo.discountType === "bundle") {
    // Ürün başına adet; tamamlanan set sayısı, en çok alınan "need" ürünün en azı kadardır.
    const perProduct = new Map<number, number>();
    for (const line of eligible) perProduct.set(line.productId, (perProduct.get(line.productId) ?? 0) + line.quantity);
    const need = bundleNeed(promo);
    const sets = [...perProduct.values()].sort((a, b) => b - a)[need - 1] ?? 0;
    const used = new Map<number, number>();
    for (const line of eligible) {
      const already = used.get(line.productId) ?? 0;
      const units = Math.max(Math.min(sets - already, line.quantity), 0);
      used.set(line.productId, already + units);
      if (units <= 0) continue;
      const amount = Math.round((line.unitPriceKurus * units * promo.value) / 100);
      result.set(line.key, Math.min(amount, remaining.get(line.key) ?? 0));
    }
  } else if (promo.discountType === "buy_x_get_y") {
    const setSize = promo.buyQuantity + promo.getQuantity;
    const quantity = eligible.reduce((sum, l) => sum + l.quantity, 0);
    let freeUnits = setSize > 0 ? Math.floor(quantity / setSize) * promo.getQuantity : 0;
    // İndirim en ucuz ürünlere uygulanır, kampanya mağazayı zarara sokmasın diye.
    for (const line of [...eligible].sort((a, b) => a.unitPriceKurus - b.unitPriceKurus)) {
      if (freeUnits <= 0) break;
      const units = Math.min(freeUnits, line.quantity);
      const amount = Math.round((line.unitPriceKurus * units * promo.value) / 100);
      result.set(line.key, Math.min(amount, remaining.get(line.key) ?? 0));
      freeUnits -= units;
    }
  }

  const total = [...result.values()].reduce((sum, value) => sum + value, 0);
  if (promo.maxDiscountKurus !== null && total > promo.maxDiscountKurus) {
    result = allocate(promo.maxDiscountKurus, [...result].map(([key, weight]) => ({ key, weight })));
  }
  return result;
}

function evaluate(lines: EngineLine[], promos: EnginePromotion[], shippingKurus: number) {
  const remaining: Remaining = new Map(lines.map((l) => [l.key, l.unitPriceKurus * l.quantity]));
  const lineDiscounts = new Map<number, number>();
  const applied: AppliedPromotion[] = [];
  let shippingDiscountKurus = 0;

  for (const promo of promos) {
    if (conditionProblem(lines, promo)) continue;
    let amount = 0;
    if (promo.discountType === "free_shipping") {
      amount = shippingKurus - shippingDiscountKurus;
      shippingDiscountKurus += amount;
    } else {
      for (const [key, value] of lineDiscountsOf(lines, promo, remaining)) {
        remaining.set(key, (remaining.get(key) ?? 0) - value);
        lineDiscounts.set(key, (lineDiscounts.get(key) ?? 0) + value);
        amount += value;
      }
    }
    if (amount > 0) {
      applied.push({
        promotionId: promo.id,
        couponId: promo.couponId,
        code: promo.code,
        name: promo.name,
        discountKurus: amount,
      });
    }
  }

  const discountKurus = [...lineDiscounts.values()].reduce((sum, value) => sum + value, 0);
  return { applied, lineDiscounts, discountKurus, shippingDiscountKurus };
}

const benefit = (r: { discountKurus: number; shippingDiscountKurus: number }) =>
  r.discountKurus + r.shippingDiscountKurus;

const byPriority = (a: EnginePromotion, b: EnginePromotion) => b.priority - a.priority || a.id - b.id;

/**
 * Kurallar:
 * - Kupon yoksa: birleşebilen kampanyaların toplamı ile tek başına geçerli kampanyalardan
 *   müşteri için en avantajlısı seçilir.
 * - Birleşebilen kupon: birleşebilen kampanyaların üstüne uygulanır.
 * - Birleşemeyen kupon: tek başına uygulanır; kampanyalar daha avantajlıysa kupon kullanılmaz.
 */
export function computeDiscounts(
  lines: EngineLine[],
  automatic: EnginePromotion[],
  coupon: EnginePromotion | null,
  shippingKurus: number,
): EngineResult {
  const stackable = automatic.filter((p) => p.stackable).sort(byPriority);
  const options = [
    evaluate(lines, stackable, shippingKurus),
    ...automatic.filter((p) => !p.stackable).sort(byPriority).map((p) => evaluate(lines, [p], shippingKurus)),
  ];
  const bestAutomatic = options.reduce((best, option) => (benefit(option) > benefit(best) ? option : best));

  if (!coupon) return { ...bestAutomatic, couponProblem: null };

  const problem = conditionProblem(lines, coupon);
  if (problem) return { ...bestAutomatic, couponProblem: problem };

  // Hediye kuponu fiyatı düşürmez, kampanyalarla yarışmaz: en iyi kampanyanın yanına eklenir
  // ve siparişte "hediye var" kaydı olarak kalır.
  if (coupon.discountType === "gift") {
    const gift: AppliedPromotion = { promotionId: coupon.id, couponId: coupon.couponId, code: coupon.code, name: coupon.name, discountKurus: 0 };
    return { ...bestAutomatic, applied: [...bestAutomatic.applied, gift], couponProblem: null };
  }

  if (coupon.stackable) {
    const combined = evaluate(lines, [...stackable, coupon], shippingKurus);
    const used = combined.applied.some((a) => a.couponId === coupon.couponId);
    if (benefit(combined) >= benefit(bestAutomatic) && used) return { ...combined, couponProblem: null };
    return { ...bestAutomatic, couponProblem: "Sepetindeki kampanyalar bu kupondan daha avantajlı." };
  }

  const alone = evaluate(lines, [coupon], shippingKurus);
  if (alone.applied.length === 0) {
    return { ...bestAutomatic, couponProblem: "Bu kupon sepetine indirim sağlamıyor." };
  }
  if (benefit(alone) < benefit(bestAutomatic)) {
    return { ...bestAutomatic, couponProblem: "Sepetindeki kampanyalar bu kupondan daha avantajlı." };
  }
  return { ...alone, couponProblem: null };
}
