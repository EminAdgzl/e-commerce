import assert from "node:assert/strict";
import { test } from "node:test";
import { earnPercentFor, orderEarnKurus, tierText } from "./points";

const loyalty = {
  earnPercent: 5,
  perOrderPoints: 0,
  earnTiers: [
    { upToKurus: 99_990, percent: 3 },
    { upToKurus: 299_990, percent: 2 },
    { upToKurus: null, percent: 1 },
  ],
};

test("kademe: tutarın düştüğü aralığın yüzdesi tutarın tamamına uygulanır", () => {
  assert.equal(earnPercentFor(99_990, loyalty), 3);
  assert.equal(earnPercentFor(100_000, loyalty), 2);
  assert.equal(earnPercentFor(299_990, loyalty), 2);
  assert.equal(earnPercentFor(300_000, loyalty), 1);
  assert.equal(earnPercentFor(50_000_000, loyalty), 1);
  assert.equal(orderEarnKurus(50_000, loyalty), 1_500); // 500 TL -> 15 puan
  assert.equal(orderEarnKurus(200_000, loyalty), 4_000); // 2.000 TL -> 40 puan
  assert.equal(orderEarnKurus(500_000, loyalty), 5_000); // 5.000 TL -> 50 puan
});

test("kademe yoksa tek oran", () => {
  assert.equal(earnPercentFor(100_000, { ...loyalty, earnTiers: [] }), 5);
});

test("kademe metni", () => {
  assert.equal(tierText(loyalty.earnTiers), "999,90 TL'ye kadar %3, 1.000–2.999,90 TL %2, 3.000 TL ve üzeri %1");
});
