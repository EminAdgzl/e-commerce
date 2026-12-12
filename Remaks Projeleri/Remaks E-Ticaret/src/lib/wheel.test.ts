import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_WHEEL, formatChance, pickPrize, prizeChances, prizeTerms, wheelSchema, wheelTotalWeight } from "./wheel";

const prizes = DEFAULT_WHEEL.prizes;

test("çark: varsayılan ayar geçerli, oranlar toplam 100 eder", () => {
  assert.ok(wheelSchema.safeParse(DEFAULT_WHEEL).success);
  const sum = prizeChances(prizes).reduce((total, chance) => total + chance, 0);
  assert.ok(Math.abs(sum - 100) < 1e-9);
  assert.equal(formatChance(35), "%35");
  assert.equal(formatChance(2.5), "%2,5");
});

test("çark: her sayı tam bir ödüle düşer, oranlar ağırlıkla birebir", () => {
  const total = wheelTotalWeight(prizes);
  const counts = new Map<string, number>();
  for (let roll = 0; roll < total; roll++) {
    const prize = pickPrize(prizes, roll);
    counts.set(prize.id, (counts.get(prize.id) ?? 0) + 1);
  }
  for (const prize of prizes) assert.equal(counts.get(prize.id) ?? 0, prize.weight, prize.label);
});

test("çark: oranı 0 olan ödül hiç çıkmaz", () => {
  const list = [
    { ...prizes[0], weight: 0 },
    { ...prizes[1], weight: 5 },
  ];
  for (let roll = 0; roll < 5; roll++) assert.equal(pickPrize(list, roll).id, prizes[1].id);
});

test("çark: geçersiz ayarlar reddedilir, şartlar okunur yazılır", () => {
  assert.equal(wheelSchema.safeParse({ ...DEFAULT_WHEEL, prizes: prizes.map((p) => ({ ...p, weight: 0 })) }).success, false);
  assert.equal(wheelSchema.safeParse({ ...DEFAULT_WHEEL, prizes: [{ ...prizes[0], value: 80 }, prizes[1]] }).success, false);
  assert.equal(prizeTerms(prizes[1]), "Sepet şartı yok");
  assert.equal(prizeTerms(prizes[2]), "₺1.500 ve üzeri sepette, en fazla ₺500");
});
