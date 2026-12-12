import assert from "node:assert/strict";
import { test } from "node:test";
import { rankBadges } from "./badge-rank";

const row = (id: number, group: number, sales: number, reviews: number, average: number, views = 0) => ({ id, group, category: `Grup ${group}`, sales, reviews, average, views });
const summary = (badges: ReturnType<typeof rankBadges>) =>
  [...badges].map(([id, badge]) => [id, badge.kind, badge.rank]).sort((a, b) => Number(a[0]) - Number(b[0]));

test("etiket: ana kategori içinde sırayla dağıtılır, bir ürüne tek etiket, başka ana kategori kendi listesini alır", () => {
  const rows = [
    row(1, 1, 50, 40, 4.9),
    row(2, 1, 30, 60, 4.2),
    row(3, 1, 0, 20, 4.8),
    row(4, 1, 0, 10, 4.95),
    row(5, 1, 0, 0, 0, 99),
    row(6, 2, 5, 3, 5),
  ];
  assert.deepEqual(summary(rankBadges(rows)), [
    [1, "cok-satan", 1],
    [2, "cok-satan", 2],
    // Değerlendirmede 1. olan ürün 2 zaten "en çok satan": sıra bir sonraki ürüne geçer.
    [3, "cok-degerlendirilen", 1],
    [4, "cok-degerlendirilen", 2],
    [5, "cok-ziyaret", 1],
    [6, "cok-satan", 1],
  ]);
});

test("etiket: en sevilen #1 aynı zamanda en çok satan #1 ise 'en çok sevilen' bir sonrakine gider", () => {
  // Ürün 1: en çok satan ve en yüksek puanlı. Ürün 2-11: değerlendirme listesinin ilk 10'u.
  // Kalanlardan en yüksek puanlı (ürün 13) "en çok sevilen #1" olur, ürün 1 bu listede atlanır.
  const rows = [row(1, 1, 99, 50, 5)];
  for (let id = 2; id <= 11; id++) rows.push(row(id, 1, 0, 100 - id, 4));
  rows.push(row(12, 1, 0, 6, 4.5), row(13, 1, 0, 7, 4.9), row(14, 1, 0, 2, 5));
  const badges = rankBadges(rows);
  assert.deepEqual(badges.get(1), { kind: "cok-satan", label: "En çok satan", rank: 1, category: "Grup 1" });
  assert.equal([...badges.values()].filter((badge) => badge.kind === "cok-degerlendirilen").length, 10);
  assert.equal(badges.get(13)?.kind, "cok-sevilen");
  assert.equal(badges.get(13)?.rank, 1);
  assert.equal(badges.get(12)?.rank, 2);
  // 5'ten az değerlendirmeli ürün puanı 5 olsa da "en çok sevilen" olamaz.
  assert.equal(badges.get(14), undefined);
});

test("etiket: her listede en fazla 10 ürün", () => {
  const rows = Array.from({ length: 25 }, (_, i) => row(i + 1, 1, 100 - i, 0, 0));
  const badges = rankBadges(rows);
  assert.equal([...badges.values()].filter((badge) => badge.kind === "cok-satan").length, 10);
  assert.equal(badges.get(10)?.rank, 10);
  assert.equal(badges.get(11), undefined);
});
