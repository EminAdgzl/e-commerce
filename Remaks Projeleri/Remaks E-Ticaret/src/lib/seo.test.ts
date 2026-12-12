import assert from "node:assert/strict";
import { test } from "node:test";
import { clip, imageAlt, productDescription, productTitle, tidyName } from "./seo";

const product = {
  name: "SCALA 5 RAFLI Kitaplık | Dekoratif Raf",
  categoryName: "Ahşap Kitaplık",
  widthCm: 60,
  depthCm: 30,
  heightCm: 180,
  variants: [
    { priceKurus: 99900, colorName: "Beyaz", stock: 3 },
    { priceKurus: 109900, colorName: "Meşe", stock: 0 },
  ],
  stockShipDays: 2,
  productionDays: 9,
  ratingSum: 47,
  ratingCount: 10,
};

test("seo: büyük harf yığını sadeleşir, kısaltma kelime ortasından kesmez", () => {
  assert.equal(tidyName("SCALA 5 RAFLI Kitaplık"), "Scala 5 Raflı Kitaplık");
  const short = clip("Bir iki üç dört beş altı yedi sekiz dokuz on", 20);
  assert.ok(short.length <= 20 && short.endsWith("…") && !short.includes("dö…"));
});

test("seo: ürün başlığı ve açıklaması ürünün kendi verisinden kurulur", () => {
  assert.equal(productTitle(product), "Scala 5 Raflı Kitaplık - Ahşap Kitaplık");
  const description = productDescription(product, 100000);
  assert.match(description, /60x30x180 cm/);
  assert.match(description, /2 renk/);
  assert.match(description, /Stokta, 2 iş gününde kargoda/);
  assert.match(description, /10 değerlendirmede 4,7 puan/);
  assert.ok(description.length <= 158);
  assert.equal(imageAlt(product.name, "Meşe", "Ahşap Kitaplık", 2), "Scala 5 Raflı Kitaplık, Meşe renk, görsel 3");
});
