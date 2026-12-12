// Yalnızca veritabanı testleri için ÖRNEK veri. Sitenin veritabanına yazılmaz: `npm run test:db` bunu ayrı
// bir test veritabanında (remaks_test) çalıştırır. Ürünler, fiyatlar ve stoklar gerçek değildir.
import { asc, eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "../src/db";
import {
  categories, coupons, customerGroupMembers, customerGroups, customers, influencers, orderEvents, orderItems, orders, packages, priceHistory, productDailyViews, productQuestions, productReviews,
  products, promotionCategories, promotionRedemptions, promotions, stockMovements, variants,
} from "../src/db/schema";
import { normalizeTr, slugify } from "../src/lib/text";

type Color = [string, string];
const BEYAZ: Color = ["Beyaz", "#F1EFEA"];
const CAM: Color = ["Çam", "#C08A4E"];
const ANTRASIT: Color = ["Antrasit", "#3D4347"];
const MESE: Color = ["Meşe", "#B59A6E"];
const CEVIZ: Color = ["Ceviz", "#6F4A2E"];
const FINISHES = [BEYAZ, CAM, ANTRASIT, MESE, CEVIZ];

type Leaf = {
  name: string;
  art: string;
  item: string;
  price: [number, number];
  dims: [number, number, number];
  doors?: [number, number];
  shelves?: [number, number];
  usage: string[];
  sizes?: string[];
};

const TREE: { name: string; art: string; children: Leaf[] }[] = [
  { name: "Dolaplar", art: "cabinet", children: [
    { name: "Çok Amaçlı Dolap", art: "cabinet", item: "Çok Amaçlı Dolap", price: [2300, 6500], dims: [60, 32, 150], doors: [2, 4], shelves: [3, 6], usage: ["Mutfak", "Banyo", "Antre", "Ofis"] },
    { name: "Banyo Dolabı", art: "bath", item: "Banyo Dolabı", price: [2800, 7500], dims: [66, 60, 180], doors: [2, 4], shelves: [1, 4], usage: ["Banyo"] },
    { name: "Hazır Mutfak Dolabı", art: "kitchen", item: "Mutfak Dolabı", price: [5500, 14500], dims: [160, 45, 190], doors: [6, 10], shelves: [4, 8], usage: ["Mutfak"] },
    { name: "Gardırop", art: "wardrobe", item: "Gardırop", price: [6000, 13500], dims: [120, 50, 190], doors: [2, 4], shelves: [2, 5], usage: ["Yatak odası", "Çocuk odası"] },
    { name: "Oyuncak Dolabı", art: "toy", item: "Oyuncak Dolabı", price: [2100, 4800], dims: [90, 32, 80], shelves: [2, 6], usage: ["Çocuk odası"] },
  ]},
  { name: "Antre", art: "shoe", children: [
    { name: "Ayakkabılık", art: "shoe", item: "Ayakkabılık", price: [1900, 5200], dims: [80, 30, 85], doors: [2, 3], shelves: [2, 4], usage: ["Antre"] },
    { name: "Askılık ve Portmanto", art: "coat", item: "Portmanto", price: [2400, 6800], dims: [90, 35, 180], doors: [1, 2], shelves: [1, 2], usage: ["Antre", "Yatak odası"] },
    { name: "Dresuar ve Konsol", art: "console", item: "Dresuar", price: [1800, 4600], dims: [100, 35, 80], usage: ["Antre", "Salon"] },
  ]},
  { name: "Salon", art: "tvunit", children: [
    { name: "TV Ünitesi", art: "tvunit", item: "TV Ünitesi", price: [2600, 7800], dims: [160, 38, 50], doors: [2, 3], shelves: [1, 2], usage: ["Salon", "Yatak odası"] },
    { name: "Kitaplık", art: "bookcase", item: "Kitaplık", price: [1700, 5400], dims: [80, 28, 180], shelves: [3, 6], usage: ["Salon", "Ofis", "Çocuk odası"] },
    { name: "Sehpa", art: "coffee", item: "Orta Sehpa", price: [1100, 3400], dims: [90, 55, 42], shelves: [1, 2], usage: ["Salon"] },
    { name: "Raf", art: "shelf", item: "Raf Ünitesi", price: [900, 3200], dims: [70, 28, 140], shelves: [3, 5], usage: ["Salon", "Mutfak", "Banyo", "Ofis"] },
  ]},
  { name: "Mutfak", art: "stand", children: [
    { name: "Mutfak Masası", art: "table", item: "Mutfak Masası", price: [2200, 6400], dims: [120, 70, 75], usage: ["Mutfak"], sizes: ["90x60", "120x70", "140x80"] },
    { name: "Mutfak Standı", art: "stand", item: "Kahve Köşesi", price: [2400, 6200], dims: [90, 40, 170], doors: [2, 2], shelves: [2, 3], usage: ["Mutfak", "Salon"] },
  ]},
  { name: "Yatak Odası", art: "dresser", children: [
    { name: "Şifonyer ve Komodin", art: "dresser", item: "Şifonyer", price: [1900, 5800], dims: [80, 38, 80], usage: ["Yatak odası"] },
  ]},
  { name: "Çalışma", art: "desk", children: [
    { name: "Çalışma Masası", art: "desk", item: "Çalışma Masası", price: [1800, 6200], dims: [120, 60, 75], shelves: [0, 2], usage: ["Ofis", "Çocuk odası"], sizes: ["100x50", "120x60", "140x70"] },
  ]},
];

const MODELS = ["Lina", "Ada", "Mira", "Truva", "Efes", "Selin", "Kuzey", "Vera", "Asos", "Sera", "Bade", "Mila"];

// Her çalıştırmada aynı örnek veri oluşsun diye sabit tohumlu üreteç.
let seed = 20261106;
function random() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
}
const between = (min: number, max: number) => Math.floor(min + random() * (max - min + 1));
const DAY = 24 * 60 * 60 * 1000;
// Fiyatlar 2.769,90 TL biçiminde.
const nineties = (lira: number) => Math.round(lira / 10) * 10 * 100 - 10;

async function seedPromotions() {
  const categoryRows = await db.select().from(categories);
  const idOf = (slug: string) => categoryRows.find((c) => c.slug === slug)!.id;
  const inDays = (days: number) => new Date(Date.now() + days * DAY);

  await db.insert(promotions).values({
    name: "5.000 TL üzerine %5 indirim",
    description: "Sepetin 5.000 TL ve üzerindeyse otomatik %5 indirim.",
    kind: "automatic", discountType: "percent", value: 5, minCartKurus: 5000_00, stackable: true, priority: 1,
  });
  const [threeForTwo] = await db.insert(promotions).values({
    name: "Sehpa ve raflarda 3 al 2 öde",
    description: "Sehpa ve raf kategorilerinde 3 ürün alana en ucuzu bedava.",
    kind: "automatic", discountType: "buy_x_get_y", value: 100, buyQuantity: 2, getQuantity: 1, appliesTo: "categories",
    endsAt: inDays(30),
  }).returning();
  await db.insert(promotionCategories).values([
    { promotionId: threeForTwo.id, categoryId: idOf("sehpa") },
    { promotionId: threeForTwo.id, categoryId: idOf("raf") },
  ]);

  const [welcome] = await db.insert(promotions).values({
    name: "Hoş geldin indirimi",
    description: "İlk siparişine %10 indirim, en fazla 750 TL.",
    kind: "coupon", discountType: "percent", value: 10, maxDiscountKurus: 750_00,
  }).returning();
  await db.insert(coupons).values({ promotionId: welcome.id, code: "HOSGELDIN", firstOrderOnly: true, perCustomerLimit: 1, showToCustomers: true });

  const [shipping] = await db.insert(promotions).values({
    name: "Kargo bizden",
    description: "1.500 TL üzeri siparişte ücretsiz kargo.",
    kind: "coupon", discountType: "free_shipping", minCartKurus: 1500_00, stackable: true,
  }).returning();
  await db.insert(coupons).values({ promotionId: shipping.id, code: "KARGOBEDAVA", usageLimit: 100, perCustomerLimit: 1, showToCustomers: true });

  const [entry] = await db.insert(promotions).values({
    name: "Antre ürünlerinde 500 TL indirim",
    description: "Antre kategorisinde 3.000 TL üzerine 500 TL indirim.",
    kind: "coupon", discountType: "fixed", value: 500_00, minCartKurus: 3000_00, appliesTo: "categories", excludeDiscounted: true,
    endsAt: inDays(60),
  }).returning();
  await db.insert(promotionCategories).values({ promotionId: entry.id, categoryId: idOf("antre") });
  await db.insert(coupons).values({ promotionId: entry.id, code: "ANTRE500", showToCustomers: true });
}

/** Göstergeyi ve sipariş ekranını denemek için son 30 güne yayılmış sahte siparişler. */
async function seedOrders() {
  const rows = await db
    .select({ variant: variants, product: products })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId));
  const cities: [string, string][] = [["İstanbul", "Kadıköy"], ["Ankara", "Çankaya"], ["İzmir", "Bornova"], ["Bursa", "Nilüfer"], ["Antalya", "Muratpaşa"]];

  for (let n = 1; n <= 120; n++) {
    const daysAgo = Math.floor(random() ** 1.4 * 30);
    const createdAt = new Date(Date.now() - daysAgo * DAY - between(0, 8) * 60 * 60 * 1000);
    const lineCount = between(1, 3);
    const lines = Array.from({ length: lineCount }, () => rows[between(0, rows.length - 1)]);
    const unique = [...new Map(lines.map((line) => [line.variant.id, line])).values()];
    const quantities = unique.map(() => (random() < 0.8 ? 1 : 2));
    const subtotal = unique.reduce((sum, line, i) => sum + line.variant.priceKurus * quantities[i], 0);
    const discount = random() < 0.25 ? Math.round(subtotal * 0.05) : 0;
    const shipping = subtotal - discount >= 5000_00 ? 0 : 249_90;
    const status = daysAgo > 7 ? (random() < 0.06 ? "cancelled" : "delivered") : daysAgo > 3 ? "shipped" : daysAgo > 1 ? "preparing" : "paid";
    const [city, district] = cities[n % cities.length];
    const shipped = status === "shipped" || status === "delivered";

    const [order] = await db
      .insert(orders)
      .values({
        number: `RMK-ORNEK-${String(n).padStart(4, "0")}`,
        checkoutKey: randomUUID(),
        accessToken: randomUUID(),
        email: `ornek${n}@ornek.test`,
        fullName: `Örnek Müşteri ${n}`,
        phone: `0500 000 ${String(n).padStart(4, "0")}`,
        city,
        district,
        addressLine: `Örnek Mahallesi ${n}. Sokak No ${between(1, 60)}`,
        status,
        subtotalKurus: subtotal,
        discountKurus: discount,
        shippingKurus: shipping,
        totalKurus: subtotal - discount + shipping,
        legalVersion: "ornek",
        carrier: shipped ? "Yurtiçi Kargo" : null,
        trackingNumber: shipped ? `ORNEK${100000 + n}` : null,
        expiresAt: createdAt,
        paidAt: createdAt,
        // Bir kısmı gecikmiş görünsün.
        shipBy: new Date(createdAt.getTime() + (random() < 0.2 ? 1 : 4) * DAY),
        releasedAt: status === "cancelled" ? createdAt : null,
        deliveredAt: status === "delivered" ? new Date(createdAt.getTime() + 3 * DAY) : null,
        createdAt,
      })
      .returning();

    let remainingDiscount = discount;
    for (const [i, { variant, product }] of unique.entries()) {
      const lineTotal = variant.priceKurus * quantities[i];
      const lineDiscount = i === unique.length - 1 ? remainingDiscount : Math.min(remainingDiscount, Math.round((lineTotal / subtotal) * discount));
      remainingDiscount -= lineDiscount;
      const fromStock = random() < 0.6 ? quantities[i] : 0;
      await db.insert(orderItems).values({
        orderId: order.id,
        variantId: variant.id,
        productName: product.name,
        sku: variant.sku,
        barcode: variant.barcode,
        colorName: variant.colorName,
        colorHex: variant.colorHex,
        sizeLabel: variant.sizeLabel,
        artKind: product.artKind,
        vatRate: product.vatRate,
        unitPriceKurus: variant.priceKurus,
        discountKurus: lineDiscount,
        quantity: quantities[i],
        fromStock,
        toProduce: quantities[i] - fromStock,
        shipDays: fromStock ? product.stockShipDays : product.productionDays,
      });
    }
    if (discount > 0) {
      await db.insert(promotionRedemptions).values({
        orderId: order.id,
        email: order.email,
        promotionName: "5.000 TL üzerine %5 indirim",
        discountKurus: discount,
        createdAt,
      });
    }
    await db.insert(orderEvents).values({ orderId: order.id, message: "Örnek sipariş", createdAt });
  }
}

const SAMPLE_QUESTIONS = [
  ["Sırt panosu ve vidalar kutudan çıkıyor mu?", "Evet, tüm vida ve bağlantı parçaları kutudadır. Tornavida yeterlidir."],
  ["Duvara sabitleme aparatı var mı?", "Evet, devrilmeye karşı duvar bağlantı aparatı kutudadır."],
  ["Kapakların yönü değiştirilebiliyor mu?", null],
] as const;

const SAMPLE_REVIEWS = [
  [5, "Kurulumu kolaydı, şema anlaşılır. Rengi fotoğraftaki gibi."],
  [4, "Kaliteli duruyor, kargo biraz gecikti ama sağlam geldi."],
  [5, "Fiyatına göre çok iyi, ikincisini de alacağım."],
  [3, "Ürün güzel ama kapak ayarını yapmak zaman aldı."],
] as const;

/** Örnek soru, yorum ve görüntülenme: panel ekranları boş görünmesin. */
async function seedEngagement() {
  const list = await db.select({ id: products.id }).from(products).orderBy(asc(products.id)).limit(40);
  // Giriş yapılamayan örnek hesaplar: şifre özeti geçerli bir değer değil.
  const owners = await db
    .insert(customers)
    .values(
      [["Ayşe", "Yılmaz"], ["Mehmet", "Demir"], ["Zeynep", "Kaya"], ["Can", "Şahin"]].map(([firstName, lastName], index) => ({
        email: `ornek${index + 1}@ornek.test`,
        passwordHash: "giris-yok",
        firstName,
        lastName,
      })),
    )
    .returning();

  for (const [index, { id }] of list.slice(0, 12).entries()) {
    const owner = owners[index % owners.length];
    const authorName = `${owner.firstName} ${owner.lastName.charAt(0)}.`;
    const [question, answer] = SAMPLE_QUESTIONS[index % SAMPLE_QUESTIONS.length];
    await db.insert(productQuestions).values({
      productId: id,
      customerId: owner.id,
      authorName,
      question,
      answer,
      status: answer ? "answered" : "pending",
      answeredAt: answer ? new Date() : null,
    });

    const [rating, comment] = SAMPLE_REVIEWS[index % SAMPLE_REVIEWS.length];
    const approved = index % 4 !== 3;
    await db.insert(productReviews).values({ productId: id, customerId: owner.id, authorName, rating, comment, status: approved ? "approved" : "pending" });
    if (approved) await db.update(products).set({ ratingSum: rating, ratingCount: 1 }).where(eq(products.id, id));
  }

  // Örnek bayi grubu: üyelerine %10.
  const [dealers] = await db.insert(customerGroups).values({ name: "Bayiler", description: "Örnek grup" }).returning();
  await db.insert(customerGroupMembers).values(owners.slice(0, 2).map((owner) => ({ groupId: dealers.id, customerId: owner.id })));
  await db.insert(promotions).values({ name: "Bayi indirimi", kind: "automatic", discountType: "percent", value: 10, stackable: false, customerGroupId: dealers.id });

  // Örnek influencer: kupon ve teslim edilmiş birkaç sipariş.
  const [partner] = await db.insert(influencers).values({ name: "Örnek Influencer", contact: "ornek@ornek.test", commissionBps: 750, portalToken: randomUUID().replaceAll("-", "") }).returning();
  const [campaign] = await db.insert(promotions).values({ name: "Influencer indirimi", kind: "coupon", discountType: "percent", value: 10 }).returning();
  const [code] = await db.insert(coupons).values({ promotionId: campaign.id, code: "ORNEK10", influencerId: partner.id, usedCount: 6 }).returning();
  const delivered = await db.select({ id: orders.id, email: orders.email }).from(orders).where(eq(orders.status, "delivered")).limit(6);
  await db.insert(promotionRedemptions).values(
    delivered.map((order) => ({ orderId: order.id, promotionId: campaign.id, couponId: code.id, email: order.email, promotionName: campaign.name, code: code.code, discountKurus: 100_00, influencerId: partner.id, commissionBps: partner.commissionBps })),
  );

  const dayText = (daysAgo: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(Date.now() - daysAgo * DAY));
  for (const { id } of list) {
    for (let daysAgo = 0; daysAgo < 7; daysAgo++) {
      await db.insert(productDailyViews).values({ productId: id, day: dayText(daysAgo), views: between(2, 25) });
    }
  }
}

async function main() {
  // Tüm tabloları boşaltır: sitenin gerçek veritabanında asla çalışmamalı.
  const database = new URL(process.env.DATABASE_URL ?? "postgres://x/").pathname.slice(1);
  if (process.env.NODE_ENV === "production" || !database.endsWith("_test")) {
    throw new Error(`Örnek veri yalnızca test veritabanına yüklenir (şu an: ${database || "tanımsız"}). npm run test:db kullan.`);
  }
  await db.execute(
    sql`truncate influencer_payouts, influencers, customer_group_members, customer_groups, settings, staff, notifications, audit_logs, refund_lines, product_questions, product_reviews, favorites, saved_carts, product_daily_views, redirects, points_ledger, return_events, return_items, return_requests, product_images, customers, login_attempts, email_outbox, payments, promotion_redemptions, order_events, order_items, orders, coupons, promotion_products, promotion_categories, promotions, stock_movements, price_history, packages, variants, products, categories restart identity cascade`,
  );

  let productCount = 0;
  let parentOrder = 0;
  for (const parent of TREE) {
    const [parentRow] = await db
      .insert(categories)
      .values({ name: parent.name, slug: slugify(parent.name), artKind: parent.art, sortOrder: parentOrder++ })
      .returning();

    let childOrder = 0;
    for (const child of parent.children) {
      const [childRow] = await db
        .insert(categories)
        .values({ name: child.name, slug: slugify(child.name), artKind: child.art, parentId: parentRow.id, sortOrder: childOrder++ })
        .returning();

      for (const model of MODELS.slice(0, 9)) {
        const doorCount = child.doors ? between(...child.doors) : null;
        const shelfCount = child.shelves ? between(...child.shelves) : null;
        const feature = [doorCount ? `${doorCount} Kapaklı` : "", shelfCount ? `${shelfCount} Raflı` : ""].filter(Boolean).join(" ");
        const name = [model, feature, child.item].filter(Boolean).join(" ");
        const description = `${name}, ${child.usage.join(", ").toLocaleLowerCase("tr")} için düzenli bir depolama çözümü. Demonte gönderilir, kutudaki şemayla kurulur. Örnek ürün: gerçek açıklama ürün listesi aktarılınca gelecek.`;
        const [w, d, h] = child.dims;

        const [product] = await db
          .insert(products)
          .values({
            categoryId: childRow.id,
            name,
            slug: slugify(name),
            description,
            artKind: child.art,
            material: "18 mm MDF lam, metal kulp",
            doorCount,
            shelfCount,
            usageAreas: child.usage,
            isFlatPack: true,
            widthCm: w,
            depthCm: d,
            heightCm: h,
            stockShipDays: between(1, 3),
            productionDays: between(7, 18),
            status: "active",
            searchText: normalizeTr(`${name} ${child.name} ${parent.name} ${child.usage.join(" ")}`),
          })
          .returning();

        const colorCount = between(2, 4);
        const offset = between(0, FINISHES.length - 1);
        const colors = Array.from({ length: colorCount }, (_, i) => FINISHES[(offset + i) % FINISHES.length]);
        const sizes: (string | null)[] = child.sizes ?? [null];
        const basePrice = between(child.price[0], child.price[1]);
        const onSale = random() < 0.3;

        let sort = 0;
        for (const [colorName, colorHex] of colors) {
          for (let s = 0; s < sizes.length; s++) {
            const price = nineties(basePrice * (1 + s * 0.15));
            const oldPrice = nineties(basePrice * (1 + s * 0.15) * 1.2);
            const stock = random() < 0.6 ? between(1, 30) : 0;
            const [variant] = await db
              .insert(variants)
              .values({
                productId: product.id,
                sku: `RMK-${String(product.id).padStart(4, "0")}-${slugify(colorName).slice(0, 3).toUpperCase()}${sizes[s] ? `-${sizes[s]}` : ""}`,
                barcode: `2000${String(product.id).padStart(5, "0")}${String(sort).padStart(4, "0")}`,
                colorName,
                colorHex,
                sizeLabel: sizes[s],
                priceKurus: price,
                comparePriceKurus: onSale ? oldPrice : null,
                stock,
                sortOrder: sort++,
              })
              .returning();
            if (onSale) {
              await db.insert(priceHistory).values({ variantId: variant.id, priceKurus: oldPrice, createdAt: new Date(Date.now() - 20 * DAY) });
            }
            await db.insert(priceHistory).values({ variantId: variant.id, priceKurus: price });
            if (stock > 0) {
              await db.insert(stockMovements).values({ variantId: variant.id, delta: stock, reason: "Örnek veri" });
            }
          }
        }

        // Demonte ürün: uzun ve yassı koliler.
        const parts = h > 150 || w > 130 ? 2 : 1;
        for (let p = 1; p <= parts; p++) {
          await db.insert(packages).values({
            productId: product.id,
            label: `Koli ${p}`,
            widthCm: Math.max(w, h) + 4,
            depthCm: Math.max(d, 30) + 4,
            heightCm: between(8, 16),
            weightGrams: between(8, 32) * 1000,
          });
        }
        productCount++;
      }
    }
  }
  await seedPromotions();
  await seedOrders();
  await seedEngagement();
  console.log(`${productCount} örnek ürün, örnek kampanyalar ve 120 örnek sipariş eklendi.`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
