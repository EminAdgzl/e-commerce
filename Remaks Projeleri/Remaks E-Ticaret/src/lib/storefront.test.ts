// Ayrı test veritabanında (remaks_test) çalışır; sitenin verisine dokunmaz. Çalıştırma: npm run test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import sharp from "sharp";
import { db } from "@/db";
import { categories, coupons, customerGroups, customers, influencers, productImages, products, promotionCategories, promotions, settings, variants } from "@/db/schema";
import { listProducts } from "./catalog";
import { parseFilters } from "./listing-filters";
import { saveProductImage } from "./media";
import { cartSuggestions, categoryCovers, colorCounts, heroProducts, priceBands, promotionsForProduct, searchSuggestions, wallOptions } from "./merchandising";
import { bestInstallment } from "./pricing";
import { DEFAULT_SETTINGS } from "./settings";
import { offeredCoupons } from "./offered-coupons";
import { DEFAULT_STOREFRONT, getStorefront, liveBanners, liveExitCoupon, makeFiller, storefrontSchema } from "./storefront";
import { layoutWall, type WallOption } from "./wall";

test("vade farksız taksit: en uzun vade seçilir, ücretli vade sayılmaz, kapalıysa yok", () => {
  const rows = [{ months: 3, markupPercent: 0 }, { months: 6, markupPercent: 0 }, { months: 12, markupPercent: 20 }];
  assert.equal(bestInstallment({ enabled: true, rows })?.months, 6);
  assert.equal(bestInstallment({ enabled: false, rows }), null);
  assert.equal(bestInstallment({ enabled: true, rows: [{ months: 6, markupPercent: 8 }] }), null);
});

test("vitrin metni ayarlardan dolar, karşılığı olmayan vaat gösterilmez", () => {
  const fill = makeFiller(DEFAULT_SETTINGS);
  assert.match(fill("{kargo} üzeri ücretsiz") ?? "", /5\.000/);
  assert.match(fill("{taksit} imkanı") ?? "", /3 ay vade farksız/);

  const noPromises = makeFiller({
    ...DEFAULT_SETTINGS,
    shipping: { ...DEFAULT_SETTINGS.shipping, freeMinKurus: 0 },
    installments: { ...DEFAULT_SETTINGS.installments, enabled: false },
  });
  assert.equal(noPromises("{kargo} üzeri ücretsiz"), null);
  assert.equal(noPromises("{taksit} imkanı"), null);
  assert.equal(noPromises("Stokta yoksa üretiyoruz"), "Stokta yoksa üretiyoruz");
});

test("banner: kapalı olan ve bitiş günü geçen gösterilmez, bitiş günü boyunca görünür", () => {
  const base = DEFAULT_STOREFRONT.banners[0];
  const now = new Date("2026-11-07T12:00:00+03:00");
  const banners = [
    { ...base, id: "acik", endsOn: "" },
    { ...base, id: "bugun", endsOn: "2026-11-07" },
    { ...base, id: "gecmis", endsOn: "2026-11-06" },
    { ...base, id: "kapali", isActive: false },
    { ...base, id: "orta", placement: "orta" as const },
  ];
  assert.deepEqual(liveBanners(banners, "yan", now).map((banner) => banner.id), ["acik", "bugun"]);
});

test("vitrin ayarı: kötü bağlantı, geçersiz numara ve görsel adı reddedilir", () => {
  const withLink = (href: string) => ({ ...DEFAULT_STOREFRONT, banners: [{ ...DEFAULT_STOREFRONT.banners[0], href }] });
  assert.equal(storefrontSchema.safeParse(DEFAULT_STOREFRONT).success, true);
  assert.equal(storefrontSchema.safeParse(withLink("javascript:alert(1)")).success, false);
  assert.equal(storefrontSchema.safeParse(withLink("//baska-site.test")).success, false);
  assert.equal(storefrontSchema.safeParse(withLink("/arama?indirim=1")).success, true);
  assert.equal(storefrontSchema.safeParse({ ...DEFAULT_STOREFRONT, whatsapp: "05321234567" }).success, false);
  assert.equal(storefrontSchema.safeParse({ ...DEFAULT_STOREFRONT, hero: { ...DEFAULT_STOREFRONT.hero, imagePath: "../gizli.webp" } }).success, false);
});

test("çıkış teklifi yalnızca geçerli ve herkese açık kuponu gösterir", async () => {
  const code = `T${randomUUID().slice(0, 8).toUpperCase()}`;
  const groupCode = `T${randomUUID().slice(0, 8).toUpperCase()}`;
  const [group] = await db.insert(customerGroups).values({ name: `Grup ${randomUUID()}` }).returning();
  const [open] = await db.insert(promotions).values({ name: "Açık", kind: "coupon", discountType: "percent", value: 10 }).returning();
  const [closed] = await db.insert(promotions).values({ name: "Gruba özel", kind: "coupon", discountType: "percent", value: 10, customerGroupId: group.id }).returning();
  await db.insert(coupons).values([{ promotionId: open.id, code }, { promotionId: closed.id, code: groupCode }]);
  try {
    assert.equal(await liveExitCoupon(code), code);
    assert.equal(await liveExitCoupon(groupCode), null);
    assert.equal(await liveExitCoupon("OLMAYANKOD"), null);
    assert.equal(await liveExitCoupon(""), null);
    await db.update(promotions).set({ endsAt: new Date(Date.now() - 1000) }).where(eq(promotions.id, open.id));
    assert.equal(await liveExitCoupon(code), null);
  } finally {
    await db.delete(promotions).where(eq(promotions.id, open.id));
    await db.delete(promotions).where(eq(promotions.id, closed.id));
    await db.delete(customerGroups).where(eq(customerGroups.id, group.id));
  }
});

test("sepet önerisi: sepetteki ürün tipi tekrar önerilmez, her tipten en ucuzu gelir, stokta olur", async () => {
  // Birlikte alınma geçmişi olmayan bir ürün: öneriler yalnızca yedek listeden gelir.
  const [inCart] = await db
    .select({ id: variants.id, kind: products.artKind })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(
      and(
        eq(products.status, "active"),
        eq(variants.isActive, true),
        sql`not exists (select 1 from order_items oi join variants v on v.id = oi.variant_id where v.product_id = ${products.id})`,
      ),
    )
    .limit(1);
  const picks = await cartSuggestions([inCart.id], 0, 4);
  assert.ok(picks.length > 0);
  assert.ok(!picks.some((pick) => pick.artKind === inCart.kind));
  assert.equal(new Set(picks.map((pick) => pick.artKind)).size, picks.length);

  const { items } = await listProducts({ inStock: true, sort: "fiyat-artan", perPage: 200 });
  const cheapest = (kind: string) => Math.min(...items.filter((item) => item.artKind === kind).flatMap((item) => item.variants.map((v) => v.priceKurus)));
  for (const pick of picks) assert.equal(Math.min(...pick.variants.map((v) => v.priceKurus)), cheapest(pick.artKind));

  const need = 3000_00;
  for (const pick of await cartSuggestions([inCart.id], need, 3)) {
    assert.ok(Math.min(...pick.variants.map((v) => v.priceKurus)) >= need, "kargo barajını geçirmeyen ürün önerilmez");
  }
});

test("duvar hesabı: sığmayan ve o renkte olmayan yerleşmez, sıra korunur, duvar büyüyünce geri gelir", () => {
  const option = (artKind: string, colorName: string, widthCm: number, priceKurus: number): WallOption => ({
    variantId: widthCm + priceKurus, slug: artKind, productName: artKind, artKind, kindLabel: artKind, widthCm, heightCm: 100, colorName, colorHex: "#000000", priceKurus, imagePath: null,
  });
  const options = [option("kitaplik", "Beyaz", 80, 100_00), option("tv", "Beyaz", 160, 300_00), option("sehpa", "Çam", 60, 50_00)];

  const narrow = layoutWall(options, ["kitaplik", "tv", "kitaplik", "sehpa"], "Beyaz", 200);
  assert.deepEqual(narrow.placed.map((piece) => piece.slot), [0, 2]);
  assert.deepEqual(narrow.skipped, [{ slot: 1, kind: "tv", reason: "olcu" }, { slot: 3, kind: "sehpa", reason: "renk" }]);
  assert.equal(narrow.usedCm, 160);
  assert.equal(narrow.totalKurus, 200_00);

  const wide = layoutWall(options, ["kitaplik", "tv", "kitaplik", "sehpa"], "Beyaz", 320);
  assert.deepEqual(wide.placed.map((piece) => piece.artKind), ["kitaplik", "tv", "kitaplik"]);
  assert.equal(layoutWall(options, ["tv"], "Beyaz", 160).placed.length, 1, "tam sığan ürün yerleşir");
  assert.equal(layoutWall(options, ["sehpa"], "", 200).placed.length, 1, "renk fark etmezse her renkten yerleşir");
});

test("duvar seçenekleri: ölçülü ve fotoğraflı, ölçü seçeneksiz, her kategori ve renkte bir model", async () => {
  const options = await wallOptions();
  const keys = options.map((item) => `${item.artKind}/${item.colorName}`);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(options.every((item) => item.imagePath && item.widthCm > 0 && item.heightCm > 0 && item.kindLabel));
  const ids = options.map((item) => item.variantId);
  if (ids.length) {
    const rows = await db.select({ size: variants.sizeLabel }).from(variants).where(inArray(variants.id, ids));
    assert.ok(rows.every((row) => row.size === null), "ölçü seçenekli ürün duvara girmez");
  }
});

test("kartela sayısı arama sonucuyla aynı", async () => {
  const colors = await colorCounts();
  assert.ok(colors.length > 0);
  for (const color of colors) {
    const { total } = await listProducts({ colors: [color.name], perPage: 1 });
    assert.equal(color.count, total, color.name);
  }
});

test("canlı sayı filtresi arama sayfasıyla aynı parametreleri okur", () => {
  const filters = parseFilters({ "genislik-max": "100", "yukseklik-max": "abc", alan: ["Salon"], renk: "Beyaz", max: "3000" });
  assert.equal(filters.maxWidthCm, 100);
  assert.equal(filters.maxHeightCm, undefined);
  assert.deepEqual(filters.usageAreas, ["Salon"]);
  assert.deepEqual(filters.colors, ["Beyaz"]);
  assert.equal(filters.maxKurus, 3000_00);
});

test("eski vitrin kaydı bölüm ayarı olmadan da açılır", () => {
  const { sections: _sections, ...old } = DEFAULT_STOREFRONT;
  assert.equal(storefrontSchema.safeParse({ ...DEFAULT_STOREFRONT, ...old }).success, true);
  assert.equal(storefrontSchema.safeParse(old).success, false);
});

test("yüklenen görsel: 1200x1800 korunur, büyük dosya küçülür, farklı oran kırpılmaz, küçük hali 600x900", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "remaks-gorsel-"));
  const previous = process.env.UPLOAD_DIR;
  process.env.UPLOAD_DIR = dir;
  const make = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#c08a4e" } }).jpeg().toBuffer();
  const size = async (file: string) => {
    // Dosya yoluyla açılırsa sharp, Windows'ta dosyayı kilitli tutar ve test klasörü silinemez.
    const { width, height } = await sharp(await readFile(path.join(dir, file))).metadata();
    return [width, height];
  };
  try {
    const exact = await saveProductImage(await make(1200, 1800));
    assert.deepEqual(await size(exact), [1200, 1800]);
    assert.deepEqual(await size(exact.replace(".webp", "-k.webp")), [600, 900]);
    assert.deepEqual(await size(await saveProductImage(await make(2400, 3600))), [1200, 1800]);
    assert.deepEqual(await size(await saveProductImage(await make(3000, 1000))), [1200, 400]);
    assert.deepEqual(await size(await saveProductImage(await make(600, 900))), [600, 900], "küçük dosya büyütülmez");
  } finally {
    if (previous === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = previous;
    await rm(dir, { recursive: true, force: true });
  }
});

test("ana görsel ve kategori kapağı yalnızca fotoğraflı ürünleri alır, her tipten bir tane", async () => {
  const rows = await db.select({ id: products.id, kind: products.artKind, categoryId: products.categoryId }).from(products).where(eq(products.status, "active")).orderBy(products.id);
  const byKind = [...new Map(rows.toReversed().map((row) => [row.kind, row])).values()].slice(0, 4);
  const sameKind = rows.find((row) => row.kind === byKind[0].kind && row.id !== byKind[0].id);
  assert.ok(sameKind);
  const targets = [...byKind, sameKind];
  const inserted = await db.insert(productImages).values(targets.map((row) => ({ productId: row.id, path: `${randomUUID().replaceAll("-", "")}.webp` }))).returning();
  try {
    const hero = await heroProducts(3);
    assert.equal(hero.length, 3);
    assert.equal(new Set(hero.map((item) => item.artKind)).size, 3);
    assert.ok(hero.every((item) => item.images.length > 0));

    const covers = await categoryCovers();
    const own = inserted.find((image) => image.productId === byKind[1].id);
    assert.equal(covers[byKind[1].categoryId], own?.path);
    const withoutPhoto = rows.find((row) => !targets.some((target) => target.categoryId === row.categoryId));
    if (withoutPhoto) assert.equal(covers[withoutPhoto.categoryId], undefined);

    const wall = await wallOptions();
    const photographed = new Set(inserted.map((image) => image.path));
    assert.ok(wall.every((item) => item.imagePath === null || photographed.has(item.imagePath)));
  } finally {
    await db.delete(productImages).where(inArray(productImages.id, inserted.map((image) => image.id)));
  }
});

test("ürün kampanyası: kategorisi tutan görünür, başka kategorinin kampanyası görünmez", async () => {
  const [parent, other] = await db.select().from(categories).where(isNull(categories.parentId)).limit(2);
  const [child] = await db.select().from(categories).where(eq(categories.parentId, parent.id)).limit(1);
  const [product] = await db.select({ id: products.id }).from(products).where(eq(products.categoryId, child.id)).limit(1);
  const [own] = await db.insert(promotions).values({ name: `Kendi ${randomUUID()}`, kind: "automatic", discountType: "percent", value: 5, appliesTo: "categories" }).returning();
  const [foreign] = await db.insert(promotions).values({ name: `Yabancı ${randomUUID()}`, kind: "automatic", discountType: "percent", value: 5, appliesTo: "categories" }).returning();
  await db.insert(promotionCategories).values([{ promotionId: own.id, categoryId: parent.id }, { promotionId: foreign.id, categoryId: other.id }]);
  try {
    const ids = (await promotionsForProduct(product.id, child.id)).map((promotion) => promotion.id);
    assert.ok(ids.includes(own.id), "üst kategoriye tanımlı kampanya alt kategorideki üründe görünür");
    assert.ok(!ids.includes(foreign.id));
  } finally {
    await db.delete(promotions).where(inArray(promotions.id, [own.id, foreign.id]));
  }
});

test("önerilen kupon: işaretsiz, influencer ve başkasının kodu çıkmaz; kazanç ve eksik koşul doğru gelir", async () => {
  const unique = () => `T${randomUUID().slice(0, 8).toUpperCase()}`;
  const [owner] = await db.insert(customers).values({ email: `${randomUUID()}@test.local`, firstName: "T", lastName: "E", passwordHash: "x" }).returning();
  const [influencer] = await db.select().from(influencers).limit(1);
  const [promo] = await db.insert(promotions).values({ name: "Öneri testi", kind: "coupon", discountType: "percent", value: 10 }).returning();
  const [high] = await db.insert(promotions).values({ name: "Yüksek sepet", kind: "coupon", discountType: "percent", value: 10, minCartKurus: 999_999_00 }).returning();
  const codes = { shown: unique(), hidden: unique(), mine: unique(), high: unique(), influencer: unique() };
  await db.insert(coupons).values([
    { promotionId: promo.id, code: codes.shown, showToCustomers: true },
    { promotionId: promo.id, code: codes.hidden },
    { promotionId: promo.id, code: codes.mine, customerId: owner.id },
    { promotionId: high.id, code: codes.high, showToCustomers: true },
    ...(influencer ? [{ promotionId: promo.id, code: codes.influencer, showToCustomers: true, influencerId: influencer.id }] : []),
  ]);
  const [variant] = await db.select({ id: variants.id, price: variants.priceKurus }).from(variants).where(eq(variants.isActive, true)).limit(1);
  const items = [{ variantId: variant.id, quantity: 1 }];
  try {
    const guest = await offeredCoupons(items, { customerId: null, email: null });
    const guestCodes = guest.map((offer) => offer.code);
    assert.ok(guestCodes.includes(codes.shown));
    assert.ok(!guestCodes.includes(codes.hidden), "işaretsiz kod gösterilmez");
    assert.ok(!guestCodes.includes(codes.mine), "başkasına tanımlı kod gösterilmez");
    assert.ok(!guestCodes.includes(codes.influencer), "influencer kodu gösterilmez");
    const shown = guest.find((offer) => offer.code === codes.shown);
    assert.ok(shown && shown.savingKurus > 0 && shown.problem === null);
    const locked = guest.find((offer) => offer.code === codes.high);
    assert.ok(locked?.problem, "koşulu tutmayan kupon nedeniyle görünür");

    const own = await offeredCoupons(items, { customerId: owner.id, email: owner.email });
    assert.ok(own.some((offer) => offer.code === codes.mine), "müşteriye özel kod kendisine görünür");
    assert.deepEqual(await offeredCoupons([], { customerId: null, email: null }), []);
  } finally {
    await db.delete(promotions).where(inArray(promotions.id, [promo.id, high.id]));
    await db.delete(customers).where(eq(customers.id, owner.id));
  }
});

test("eski vitrin kaydındaki eksik bölüm ayarı kaydı bozmaz", async () => {
  const stored = { ...DEFAULT_STOREFRONT, whatsapp: "905321234567", sections: { serit: false, duvar: true, kartela: true, kutu: true, bosluk: true, bulucu: true } };
  await db.insert(settings).values({ key: "vitrin", value: stored }).onConflictDoUpdate({ target: settings.key, set: { value: stored } });
  try {
    const loaded = await getStorefront();
    assert.equal(loaded.whatsapp, "905321234567");
    assert.equal(loaded.sections.serit, false);
    assert.equal(loaded.sections.maskot, true);
  } finally {
    await db.delete(settings).where(eq(settings.key, "vitrin"));
  }
});

test("bütçe kısayolları artan, 500 TL'ye yuvarlı ve tekrarsız", async () => {
  const bands = await priceBands();
  assert.ok(bands.length > 0);
  assert.deepEqual(bands, [...bands].sort((a, b) => a - b));
  assert.ok(bands.every((band) => band % 50_000 === 0));
  assert.equal(new Set(bands).size, bands.length);
});

test("arama önerisi: Türkçe karakter ayrımı yok, kısa kelime sorgu atmaz", async () => {
  assert.deepEqual(await searchSuggestions("k"), { categories: [], products: [], total: 0 });
  const result = await searchSuggestions("KİTAP");
  assert.ok(result.products.length > 0);
  assert.ok(result.categories.some((category) => category.slug === "kitaplik"));
  assert.ok(result.total >= result.products.length);
});
