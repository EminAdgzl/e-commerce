// Ayrı test veritabanında (remaks_test) çalışır; sitenin verisine dokunmaz. Çalıştırma: npm run test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { categories, productImages, productReviews, products, redirects, variants } from "@/db/schema";
import { mergeProductsAsVariants } from "./merge";
import { suggestedMergeName } from "./merge-name";

async function makeProduct(categoryId: number, name: string, color: string, extra: Partial<typeof products.$inferInsert> = {}) {
  const tag = randomUUID().slice(0, 8);
  const [product] = await db.insert(products).values({ categoryId, name, slug: `birlestir-${tag}`, status: "active", ...extra }).returning();
  await db.insert(variants).values({ productId: product.id, sku: `BRL-${tag}`, colorName: color, colorHex: "#ffffff", priceKurus: 100000, stock: 3 });
  await db.insert(productImages).values({ productId: product.id, path: `${tag.padEnd(32, "0")}.webp` });
  return product;
}

test("varyant birleştirme: renkler tek ürüne geçer, görseller rengine bağlanır, eski sayfa yönlenir", async () => {
  const [category] = await db.select().from(categories).limit(1);
  const white = await makeProduct(category.id, "Deneme Dolap - Beyaz", "Beyaz", { widthCm: 60 });
  const oak = await makeProduct(category.id, "Deneme Dolap - Meşe", "Meşe", { heightCm: 180, usageAreas: ["Banyo"] });
  await db.insert(productReviews).values({ productId: oak.id, source: "trendyol", externalId: randomUUID(), authorName: "Trendyol müşterisi", rating: 4, comment: "İyi", status: "approved" });
  try {
    const result = await mergeProductsAsVariants(white.id, [oak.id], "Deneme Dolap");
    assert.ok(!("error" in result));
    assert.equal(result.movedVariants, 1);

    const [merged] = await db.select().from(products).where(eq(products.id, white.id));
    assert.equal(merged.name, "Deneme Dolap");
    assert.equal(merged.widthCm, 60);
    assert.equal(merged.heightCm, 180);
    assert.deepEqual(merged.usageAreas, ["Banyo"]);
    assert.equal(merged.ratingCount, 1);
    assert.equal(merged.ratingSum, 4);

    const colors = (await db.select().from(variants).where(eq(variants.productId, white.id))).map((v) => v.colorName).sort();
    assert.deepEqual(colors, ["Beyaz", "Meşe"]);
    const images = await db.select().from(productImages).where(eq(productImages.productId, white.id));
    assert.deepEqual(images.map((image) => image.colorName).sort(), ["Beyaz", "Meşe"]);

    assert.equal((await db.select().from(products).where(eq(products.id, oak.id))).length, 0);
    const [redirect] = await db.select().from(redirects).where(eq(redirects.fromPath, `/urun/${oak.slug}`));
    assert.equal(redirect.toPath, `/urun/${white.slug}`);
  } finally {
    await db.delete(redirects).where(eq(redirects.fromPath, `/urun/${oak.slug}`));
    await db.delete(products).where(inArray(products.id, [white.id, oak.id]));
  }
});

test("varyant birleştirme: aynı renk iki üründe varsa hiçbir şey değişmez", async () => {
  const [category] = await db.select().from(categories).limit(1);
  const a = await makeProduct(category.id, "Deneme Raf A", "Beyaz");
  const b = await makeProduct(category.id, "Deneme Raf B", "beyaz");
  try {
    const result = await mergeProductsAsVariants(a.id, [b.id]);
    assert.ok("error" in result);
    assert.match(result.error, /iki üründe de var/);
    assert.equal((await db.select().from(variants).where(eq(variants.productId, b.id))).length, 1);
  } finally {
    await db.delete(products).where(inArray(products.id, [a.id, b.id]));
  }
});

test("birleşen ürünün önerilen adı sondaki rengi atar", () => {
  assert.equal(suggestedMergeName("Lyon Banyo Dolabı - Beyaz", ["Beyaz"]), "Lyon Banyo Dolabı");
  assert.equal(suggestedMergeName("Zer 5 Raflı Metal Kitaplık Atlantik Çam", ["Atlantik Çam"]), "Zer 5 Raflı Metal Kitaplık");
  assert.equal(suggestedMergeName("Beyaz", ["Beyaz"]), "Beyaz");
});
