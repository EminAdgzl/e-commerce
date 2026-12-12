// Ayrı test veritabanında (remaks_test) çalışır; sitenin verisine dokunmaz. Çalıştırma: npm run test:db
import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { priceHistory, products, stockMovements, variants } from "@/db/schema";
import { applyImport, ExcelRejected, parseWorkbook, previewImport, workbookFromRows, type ImportCells, type ImportRow } from "./excel";
import { applyBulk, bulkPrice, updateVariantInline } from "./service";

const uid = () => Math.random().toString(36).slice(2, 9).toUpperCase();
const rowsOf = (cells: ImportCells[]): ImportRow[] => cells.map((c, i) => ({ rowNumber: i + 2, cells: c }));
const variantBySku = async (sku: string) => (await db.select().from(variants).where(eq(variants.sku, sku)))[0];
const anyVariant = async () => (await db.select().from(variants).limit(1).offset(Math.floor(Math.random() * 100)))[0];

test("toplu fiyat hesabı", () => {
  assert.equal(bulkPrice(1000_00, { mode: "percent", direction: "up", value: 10, round90: false }), 1100_00);
  assert.equal(bulkPrice(1000_00, { mode: "percent", direction: "down", value: 10, round90: false }), 900_00);
  assert.equal(bulkPrice(1000_00, { mode: "amount", direction: "down", value: 50_00, round90: false }), 950_00);
  assert.equal(bulkPrice(1000_00, { mode: "set", direction: "up", value: 500_00, round90: false }), 500_00);
  assert.equal(bulkPrice(2773_25, { mode: "percent", direction: "up", value: 0.0001, round90: true }), 2772_90);
  assert.equal(bulkPrice(100_00, { mode: "amount", direction: "down", value: 200_00, round90: false }), null);
});

test("dosya yazılıp okunur, başlıklar Türkçe ve farklı yazımla eşleşir", async () => {
  const buffer = await workbookFromRows([{ sku: "A-1", price: "2.769,90", stock: "5", name: "Çam Dolap" }]);
  const { rows, recognized } = await parseWorkbook(buffer);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cells.sku, "A-1");
  assert.equal(rows[0].cells.name, "Çam Dolap");
  assert.ok(recognized.includes("Stok kodu"));
});

test("bozuk dosya reddedilir", async () => {
  await assert.rejects(parseWorkbook(Buffer.from("excel degil")), ExcelRejected);
});

test("var olan stok kodu güncellenir, geçmiş ve hareket kaydı düşer, ikinci yükleme değişiklik yapmaz", async () => {
  const variant = await anyVariant();
  const newPrice = variant.priceKurus + 100_00;
  const rows = rowsOf([{ sku: variant.sku, price: (newPrice / 100).toFixed(2).replace(".", ","), stock: String(variant.stock + 7) }]);

  const preview = await previewImport(rows);
  assert.equal(preview[0].kind, "update");
  assert.equal((await variantBySku(variant.sku)).priceKurus, variant.priceKurus, "önizleme hiçbir şeyi değiştirmez");

  const first = await applyImport(rows);
  assert.equal(first.updated, 1);
  const after1 = await variantBySku(variant.sku);
  assert.equal(after1.priceKurus, newPrice);
  assert.equal(after1.stock, variant.stock + 7);

  const movements = await db.select().from(stockMovements).where(eq(stockMovements.variantId, variant.id));
  const history = await db.select().from(priceHistory).where(eq(priceHistory.variantId, variant.id));

  const second = await applyImport(rows);
  assert.equal(second.updated, 0);
  assert.equal(second.unchanged, 1);
  assert.equal((await db.select().from(stockMovements).where(eq(stockMovements.variantId, variant.id))).length, movements.length);
  assert.equal((await db.select().from(priceHistory).where(eq(priceHistory.variantId, variant.id))).length, history.length);
});

test("boş hücre mevcut değeri değiştirmez", async () => {
  const variant = await anyVariant();
  await applyImport(rowsOf([{ sku: variant.sku, stock: String(variant.stock + 1) }]));
  const after1 = await variantBySku(variant.sku);
  assert.equal(after1.priceKurus, variant.priceKurus);
  assert.equal(after1.stock, variant.stock + 1);
});

test("yeni satırlar model koduyla tek üründe toplanır, taslak olarak eklenir", async () => {
  const code = `T${uid()}`;
  const result = await applyImport(rowsOf([
    { sku: `${code}-B`, name: `Deneme ${code}`, modelCode: code, category: "Ayakkabılık", colorName: "Beyaz", price: "1.500", stock: "3" },
    { sku: `${code}-C`, name: `Deneme ${code}`, modelCode: code, category: "ayakkabilik", colorName: "Çam", price: "1.600,50" },
  ]));
  assert.equal(result.created, 2);
  const a = await variantBySku(`${code}-B`);
  const b = await variantBySku(`${code}-C`);
  assert.equal(a.productId, b.productId);
  assert.equal(b.priceKurus, 1600_50);
  const [product] = await db.select().from(products).where(eq(products.id, a.productId));
  assert.equal(product.status, "draft");
});

test("hatalı satır atlanır, hata nedeni söylenir, diğerleri uygulanır", async () => {
  const variant = await anyVariant();
  const result = await applyImport(rowsOf([
    { sku: variant.sku, stock: "abc" },
    { sku: `${uid()}`, name: "Kategorisiz", price: "100" },
    { sku: `${uid()}`, name: "Bilinmeyen", category: "Yok Böyle", price: "100" },
    { price: "100" },
  ]));
  assert.equal(result.errors.length, 4);
  assert.match(result.errors[0].message, /Stok geçersiz/);
  assert.match(result.errors[1].message, /kategori/i);
  assert.match(result.errors[2].message, /Kategori bulunamadı/);
  assert.match(result.errors[3].message, /Stok kodu boş/);
});

test("dosyada tekrar eden stok kodu ve başkasının barkodu reddedilir", async () => {
  const [a, b] = await db.select().from(variants).limit(2);
  const lines = await previewImport(rowsOf([
    { sku: a.sku, stock: "1" },
    { sku: a.sku, stock: "2" },
    { sku: b.sku, barcode: a.barcode ?? "" },
  ]));
  assert.equal(lines[1].kind, "error");
  assert.equal(lines[2].kind, "error");
});

test("satırdan stok: gördüğü değer eskiyse üzerine yazmaz", async () => {
  const variant = await anyVariant();
  const error = await updateVariantInline(variant.id, { stock: 99, expectedStock: variant.stock + 1 });
  assert.match(error ?? "", /değişti/);
  assert.equal((await variantBySku(variant.sku)).stock, variant.stock);
  assert.equal(await updateVariantInline(variant.id, { stock: 99, expectedStock: variant.stock }), null);
  assert.equal((await variantBySku(variant.sku)).stock, 99);
});

test("toplu işlem: biri geçersizse hiçbiri değişmez", async () => {
  const rows = await db.select().from(variants).limit(3).offset(10);
  await db.update(variants).set({ stock: 1 }).where(eq(variants.id, rows[0].id));
  await db.update(variants).set({ stock: 10 }).where(eq(variants.id, rows[1].id));
  const result = await applyBulk([rows[0].id, rows[1].id], { type: "stock", mode: "add", value: -5 });
  assert.ok("error" in result);
  assert.equal((await variantBySku(rows[1].sku)).stock, 10);
});

test("toplu fiyat düşüşünde indirim etiketi geçmişten hesaplanır", async () => {
  const variant = await anyVariant();
  await db.update(variants).set({ comparePriceKurus: null }).where(eq(variants.id, variant.id));
  const result = await applyBulk([variant.id], { type: "price", op: { mode: "percent", direction: "down", value: 20, round90: false } });
  assert.ok("changed" in result && result.changed === 1);
  const after1 = await variantBySku(variant.sku);
  assert.equal(after1.priceKurus, Math.round(variant.priceKurus * 0.8));
  assert.ok(after1.comparePriceKurus && after1.comparePriceKurus > after1.priceKurus);
});

