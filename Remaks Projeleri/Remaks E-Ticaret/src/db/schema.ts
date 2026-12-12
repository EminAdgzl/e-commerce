import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  jsonb,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

export const categories = pgTable(
  "categories",
  {
    id: serial("id").primaryKey(),
    parentId: integer("parent_id").references((): AnyPgColumn => categories.id, {
      onDelete: "restrict",
    }),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    artKind: text("art_kind").notNull().default("sofa"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("categories_parent_idx").on(t.parentId)],
);

export const products = pgTable(
  "products",
  {
    id: serial("id").primaryKey(),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    // Aynı modelin renkleri Excel dosyasında bu kodla gruplanır.
    modelCode: text("model_code"),
    slug: text("slug").notNull().unique(),
    description: text("description").notNull().default(""),
    artKind: text("art_kind").notNull().default("sofa"),
    material: text("material").notNull().default(""),
    doorCount: integer("door_count"),
    shelfCount: integer("shelf_count"),
    usageAreas: text("usage_areas").array().notNull().default(sql`'{}'::text[]`),
    // Ürün demonte gönderilir ve müşteri kutudaki şemayla kurar.
    isFlatPack: boolean("is_flat_pack").notNull().default(true),
    widthCm: integer("width_cm"),
    depthCm: integer("depth_cm"),
    heightCm: integer("height_cm"),
    stockShipDays: integer("stock_ship_days").notNull().default(2),
    productionDays: integer("production_days").notNull().default(9),
    vatRate: integer("vat_rate").notNull().default(20),
    status: text("status", { enum: ["draft", "active", "archived"] })
      .notNull()
      .default("draft"),
    searchText: text("search_text").notNull().default(""),
    ratingSum: integer("rating_sum").notNull().default(0),
    ratingCount: integer("rating_count").notNull().default(0),
    seoTitle: text("seo_title"),
    seoDescription: text("seo_description"),
    videoUrl: text("video_url"),
    assemblyDocPath: text("assembly_doc_path"),
    // Kurulum sayfası: yaklaşık süre (dakika) ve kaç kişiyle kurulduğu.
    assemblyMinutes: integer("assembly_minutes"),
    assemblyPeople: integer("assembly_people"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("products_category_idx").on(t.categoryId),
    index("products_model_code_idx").on(t.modelCode),
    index("products_status_idx").on(t.status),
    check("products_ship_days_chk", sql`${t.stockShipDays} >= 0 and ${t.productionDays} >= 0`),
    check("products_vat_chk", sql`${t.vatRate} between 0 and 100`),
  ],
);

export const variants = pgTable(
  "variants",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sku: text("sku").notNull().unique(),
    barcode: text("barcode").unique(),
    colorName: text("color_name").notNull(),
    colorHex: text("color_hex").notNull(),
    sizeLabel: text("size_label"),
    priceKurus: integer("price_kurus").notNull(),
    // Elle girilmez: fiyat geçmişinden hesaplanır (bkz. src/lib/pricing.ts).
    comparePriceKurus: integer("compare_price_kurus"),
    stock: integer("stock").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    index("variants_product_idx").on(t.productId),
    check("variants_price_chk", sql`${t.priceKurus} >= 0`),
    check("variants_stock_chk", sql`${t.stock} >= 0`),
  ],
);

export const productImages = pgTable(
  "product_images",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    // Dosya adı, örnek: 3fa9...e1.webp. Küçük hali aynı adla -k ekiyle durur.
    path: text("path").notNull(),
    // Boşsa tüm renklerde gösterilir.
    colorName: text("color_name"),
    sortOrder: integer("sort_order").notNull().default(0),
    // "Evine yerleştir" için ürünün fotoğraftaki dış çizgisi: 0-1 arası [x, y] noktaları. Boşsa müşteri kendisi çizer.
    cutout: jsonb("cutout").$type<[number, number][]>(),
  },
  (t) => [index("product_images_product_idx").on(t.productId, t.sortOrder)],
);

// Bir ürün birden fazla koliyle gönderilebilir; desi kolilerden hesaplanır.
export const packages = pgTable(
  "packages",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    widthCm: integer("width_cm").notNull(),
    depthCm: integer("depth_cm").notNull(),
    heightCm: integer("height_cm").notNull(),
    weightGrams: integer("weight_grams").notNull(),
  },
  (t) => [
    index("packages_product_idx").on(t.productId),
    check(
      "packages_dims_chk",
      sql`${t.widthCm} > 0 and ${t.depthCm} > 0 and ${t.heightCm} > 0 and ${t.weightGrams} > 0`,
    ),
  ],
);

export const priceHistory = pgTable(
  "price_history",
  {
    id: serial("id").primaryKey(),
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    priceKurus: integer("price_kurus").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("price_history_variant_idx").on(t.variantId, t.createdAt)],
);

export const stockMovements = pgTable(
  "stock_movements",
  {
    id: serial("id").primaryKey(),
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    delta: integer("delta").notNull(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("stock_movements_variant_idx").on(t.variantId, t.createdAt)],
);

// ---------- Müşteri hesapları ----------

export const customers = pgTable("customers", {
  id: serial("id").primaryKey(),
  // Küçük harfe çevrilmiş olarak saklanır.
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  phone: text("phone"),
  pointsKurus: integer("points_kurus").notNull().default(0),
  marketingConsentAt: timestamp("marketing_consent_at", { withTimezone: true }),
  // Arkadaşını davet et: müşterinin kendi davet kodu (ilk istekte üretilir) ve onu davet eden müşteri.
  referralCode: text("referral_code").unique(),
  referredBy: integer("referred_by").references((): AnyPgColumn => customers.id, { onDelete: "set null" }),
  // Doğum günü (yalnızca ay-gün kullanılır): o gün hediye RemiPara yüklenir. Yıl isteğe bağlı, 2000 yazılır.
  birthDate: text("birth_date"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const customerSessions = pgTable(
  "customer_sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("customer_sessions_customer_idx").on(t.customerId)],
);

export const passwordResetTokens = pgTable("password_reset_tokens", {
  tokenHash: text("token_hash").primaryKey(),
  customerId: integer("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

export const loginAttempts = pgTable("login_attempts", {
  key: text("key").primaryKey(),
  failures: integer("failures").notNull().default(0),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull().defaultNow(),
});

export const addresses = pgTable(
  "addresses",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    fullName: text("full_name").notNull(),
    phone: text("phone").notNull(),
    city: text("city").notNull(),
    district: text("district").notNull(),
    line: text("line").notNull(),
  },
  (t) => [index("addresses_customer_idx").on(t.customerId)],
);

// ---------- Kampanya ve kupon ----------

export const promotions = pgTable(
  "promotions",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    // Müşteriye sepette görünen açıklama.
    description: text("description").notNull().default(""),
    // Kampanyalar sayfasındaki kartın görseli. Boşsa kampanyanın kategorisinden veya ürününden gerçek fotoğraf kullanılır.
    imagePath: text("image_path"),
    // automatic: koşul sağlanınca kendiliğinden, coupon: kod girilince uygulanır.
    kind: text("kind", { enum: ["automatic", "coupon"] }).notNull(),
    discountType: text("discount_type", {
      // gift yalnızca çark ödülünde kullanılır: fiyat düşmez, siparişe hediye eklenir.
      enum: ["percent", "fixed", "free_shipping", "buy_x_get_y", "gift", "bundle"],
    }).notNull(),
    // percent: yüzde, fixed: kuruş, buy_x_get_y: bedava ürünlerdeki indirim yüzdesi.
    value: integer("value").notNull().default(0),
    maxDiscountKurus: integer("max_discount_kurus"),
    minCartKurus: integer("min_cart_kurus").notNull().default(0),
    minQuantity: integer("min_quantity").notNull().default(0),
    buyQuantity: integer("buy_quantity").notNull().default(0),
    getQuantity: integer("get_quantity").notNull().default(0),
    appliesTo: text("applies_to", { enum: ["all", "categories", "products"] }).notNull().default("all"),
    excludeDiscounted: boolean("exclude_discounted").notNull().default(false),
    stackable: boolean("stackable").notNull().default(false),
    priority: integer("priority").notNull().default(0),
    // Doluysa yalnızca bu grubun üyeleri yararlanır. Grup silinemez: kampanya herkese açılmasın.
    customerGroupId: integer("customer_group_id").references(() => customerGroups.id, { onDelete: "restrict" }),
    isActive: boolean("is_active").notNull().default(true),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("promotions_active_idx").on(t.isActive, t.kind),
    check("promotions_value_chk", sql`${t.value} >= 0`),
    check("promotions_percent_chk", sql`${t.discountType} not in ('percent', 'buy_x_get_y') or ${t.value} <= 100`),
    check("promotions_dates_chk", sql`${t.startsAt} is null or ${t.endsAt} is null or ${t.startsAt} < ${t.endsAt}`),
  ],
);

export const promotionCategories = pgTable(
  "promotion_categories",
  {
    promotionId: integer("promotion_id")
      .notNull()
      .references(() => promotions.id, { onDelete: "cascade" }),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.promotionId, t.categoryId] })],
);

export const promotionProducts = pgTable(
  "promotion_products",
  {
    promotionId: integer("promotion_id")
      .notNull()
      .references(() => promotions.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.promotionId, t.productId] })],
);

export const coupons = pgTable(
  "coupons",
  {
    id: serial("id").primaryKey(),
    promotionId: integer("promotion_id")
      .notNull()
      .references(() => promotions.id, { onDelete: "cascade" }),
    // Büyük harfe çevrilmiş olarak saklanır.
    code: text("code").notNull().unique(),
    usageLimit: integer("usage_limit"),
    perCustomerLimit: integer("per_customer_limit"),
    usedCount: integer("used_count").notNull().default(0),
    // Doluysa yalnızca bu müşteri kullanabilir.
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "cascade" }),
    influencerId: integer("influencer_id").references(() => influencers.id, { onDelete: "restrict" }),
    firstOrderOnly: boolean("first_order_only").notNull().default(false),
    // Sepette ve ürün sayfasında müşteriye önerilir. Varsayılan kapalı: influencer ve özel kodlar sızmaz.
    showToCustomers: boolean("show_to_customers").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("coupons_promotion_idx").on(t.promotionId),
    index("coupons_customer_idx").on(t.customerId),
    check("coupons_used_chk", sql`${t.usedCount} >= 0`),
    check("coupons_limit_chk", sql`${t.usageLimit} is null or ${t.usedCount} <= ${t.usageLimit}`),
  ],
);

// ---------- Sipariş ve ödeme ----------

export const ORDER_STATUSES = [
  "pending_payment", "payment_failed", "expired", "paid", "preparing", "shipped", "delivered", "cancelled",
] as const;

export const orders = pgTable(
  "orders",
  {
    id: serial("id").primaryKey(),
    number: text("number").notNull().unique(),
    // Aynı ödeme denemesi iki kez gönderilirse ikinci sipariş oluşmaz.
    checkoutKey: text("checkout_key").notNull().unique(),
    // Üyeliksiz müşterinin sipariş sayfasına erişim anahtarı.
    accessToken: text("access_token").notNull(),
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
    email: text("email").notNull(),
    fullName: text("full_name").notNull(),
    phone: text("phone").notNull(),
    city: text("city").notNull(),
    district: text("district").notNull(),
    addressLine: text("address_line").notNull(),
    billingType: text("billing_type", { enum: ["individual", "corporate"] }).notNull().default("individual"),
    billingName: text("billing_name"),
    billingTaxOffice: text("billing_tax_office"),
    billingTaxNumber: text("billing_tax_number"),
    invoiceStatus: text("invoice_status", { enum: ["pending", "issued"] }).notNull().default("pending"),
    invoiceNumber: text("invoice_number"),
    invoiceIssuedAt: timestamp("invoice_issued_at", { withTimezone: true }),
    paymentMethod: text("payment_method", { enum: ["card", "bank_transfer"] }).notNull().default("card"),
    pointsUsedKurus: integer("points_used_kurus").notNull().default(0),
    // Ev listesinden alınan hediye: ödeme alınınca listedeki ürünler "alındı" sayılır.
    registryId: integer("registry_id").references((): AnyPgColumn => registries.id, { onDelete: "set null" }),
    note: text("note").notNull().default(""),
    status: text("status", { enum: ORDER_STATUSES }).notNull().default("pending_payment"),
    subtotalKurus: integer("subtotal_kurus").notNull(),
    discountKurus: integer("discount_kurus").notNull().default(0),
    shippingKurus: integer("shipping_kurus").notNull().default(0),
    totalKurus: integer("total_kurus").notNull(),
    couponCode: text("coupon_code"),
    legalVersion: text("legal_version").notNull(),
    carrier: text("carrier"),
    trackingNumber: text("tracking_number"),
    // Stok ve kupon geri verildiyse dolar; ikinci kez geri verilmesini engeller.
    releasedAt: timestamp("released_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    // Söz verilen son kargoya verme tarihi: ödeme alınınca hesaplanır.
    shipBy: timestamp("ship_by", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("orders_ship_by_idx").on(t.status, t.shipBy),
    index("orders_paid_at_idx").on(t.paidAt),
    index("orders_customer_idx").on(t.customerId, t.createdAt),
    index("orders_status_idx").on(t.status, t.expiresAt),
    index("orders_email_idx").on(t.email),
    check("orders_amounts_chk", sql`${t.subtotalKurus} >= 0 and ${t.discountKurus} >= 0 and ${t.shippingKurus} >= 0 and ${t.totalKurus} >= 0`),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    variantId: integer("variant_id").references(() => variants.id, { onDelete: "set null" }),
    // Satın alma anının kopyası: katalog değişse de sipariş değişmez.
    productName: text("product_name").notNull(),
    sku: text("sku").notNull(),
    barcode: text("barcode"),
    imagePath: text("image_path"),
    shipDays: integer("ship_days").notNull().default(0),
    colorName: text("color_name").notNull(),
    colorHex: text("color_hex").notNull(),
    sizeLabel: text("size_label"),
    artKind: text("art_kind").notNull(),
    vatRate: integer("vat_rate").notNull(),
    unitPriceKurus: integer("unit_price_kurus").notNull(),
    discountKurus: integer("discount_kurus").notNull().default(0),
    quantity: integer("quantity").notNull(),
    fromStock: integer("from_stock").notNull(),
    toProduce: integer("to_produce").notNull(),
  },
  (t) => [
    index("order_items_order_idx").on(t.orderId),
    check("order_items_qty_chk", sql`${t.quantity} > 0 and ${t.fromStock} + ${t.toProduce} = ${t.quantity}`),
  ],
);

export const orderEvents = pgTable(
  "order_events",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    message: text("message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("order_events_order_idx").on(t.orderId, t.createdAt)],
);

export const promotionRedemptions = pgTable(
  "promotion_redemptions",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    promotionId: integer("promotion_id").references(() => promotions.id, { onDelete: "set null" }),
    couponId: integer("coupon_id").references(() => coupons.id, { onDelete: "set null" }),
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
    email: text("email").notNull(),
    promotionName: text("promotion_name").notNull(),
    code: text("code"),
    discountKurus: integer("discount_kurus").notNull(),
    // Sipariş anının kopyası: oran sonradan değişse de eski komisyon değişmez.
    influencerId: integer("influencer_id").references(() => influencers.id, { onDelete: "restrict" }),
    commissionBps: integer("commission_bps"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("redemptions_influencer_idx").on(t.influencerId),
    index("redemptions_order_idx").on(t.orderId),
    index("redemptions_coupon_email_idx").on(t.couponId, t.email),
    index("redemptions_promotion_idx").on(t.promotionId),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    // Sağlayıcıya verdiğimiz, tekrar gelen bildirimi eşleştiren referans.
    reference: text("reference").notNull(),
    // Sağlayıcının ödeme oturumu: iyzico bildirimi yalnızca bu değeri gönderir.
    providerToken: text("provider_token"),
    providerUrl: text("provider_url"),
    providerPaymentId: text("provider_payment_id"),
    // Kalem bazlı iade için: [{ itemId, paymentTransactionId, paidKurus }]
    transactions: jsonb("transactions"),
    status: text("status", { enum: ["initiated", "succeeded", "failed"] }).notNull().default("initiated"),
    amountKurus: integer("amount_kurus").notNull(),
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("payments_reference_idx").on(t.provider, t.reference),
    uniqueIndex("payments_provider_token_idx").on(t.provider, t.providerToken),
    index("payments_order_idx").on(t.orderId),
  ],
);

// E-postalar veritabanı işlemiyle birlikte kuyruğa yazılır, işlem bitince gönderilir.
export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: serial("id").primaryKey(),
    dedupeKey: text("dedupe_key").notNull().unique(),
    toAddress: text("to_address").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    attempts: integer("attempts").notNull().default(0),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("email_outbox_pending_idx").on(t.sentAt, t.attempts)],
);

// ---------- İade ----------

export const RETURN_STATUSES = ["requested", "approved", "rejected", "received", "refunded", "cancelled"] as const;
export const RETURN_REASONS = ["change_mind", "damaged", "defective", "wrong_item", "other"] as const;

export const returnRequests = pgTable(
  "return_requests",
  {
    id: serial("id").primaryKey(),
    number: text("number").notNull().unique(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
    status: text("status", { enum: RETURN_STATUSES }).notNull().default("requested"),
    reason: text("reason", { enum: RETURN_REASONS }).notNull(),
    note: text("note").notNull().default(""),
    // Müşteriye gösterilen açıklama: iade talimatı veya ret nedeni.
    adminNote: text("admin_note").notNull().default(""),
    proposedRefundKurus: integer("proposed_refund_kurus").notNull(),
    refundKurus: integer("refund_kurus"),
    // Doluysa ürünler stoğa bir kez eklenmiştir.
    restockedAt: timestamp("restocked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("return_requests_order_idx").on(t.orderId),
    index("return_requests_status_idx").on(t.status, t.createdAt),
    check("return_requests_refund_chk", sql`${t.proposedRefundKurus} >= 0 and (${t.refundKurus} is null or ${t.refundKurus} >= 0)`),
  ],
);

export const returnItems = pgTable(
  "return_items",
  {
    id: serial("id").primaryKey(),
    returnId: integer("return_id")
      .notNull()
      .references(() => returnRequests.id, { onDelete: "cascade" }),
    orderItemId: integer("order_item_id")
      .notNull()
      .references(() => orderItems.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    refundKurus: integer("refund_kurus").notNull(),
  },
  (t) => [
    uniqueIndex("return_items_unique_idx").on(t.returnId, t.orderItemId),
    index("return_items_order_item_idx").on(t.orderItemId),
    check("return_items_qty_chk", sql`${t.quantity} > 0`),
  ],
);

export const returnEvents = pgTable(
  "return_events",
  {
    id: serial("id").primaryKey(),
    returnId: integer("return_id")
      .notNull()
      .references(() => returnRequests.id, { onDelete: "cascade" }),
    message: text("message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("return_events_return_idx").on(t.returnId, t.createdAt)],
);

// ---------- Panel altyapısı ----------

export const STAFF_ROLES = ["manager", "warehouse", "marketing", "accounting"] as const;

export const staff = pgTable("staff", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: STAFF_ROLES }).notNull(),
  isActive: boolean("is_active").notNull().default(true),
  // Şifre değişince veya hesap kapanınca eski oturumlar geçersiz olur.
  sessionVersion: integer("session_version").notNull().default(1),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    kind: text("kind").notNull(),
    message: text("message").notNull(),
    link: text("link").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_unread_idx").on(t.readAt, t.createdAt)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: serial("id").primaryKey(),
    actor: text("actor").notNull(),
    entity: text("entity").notNull(),
    entityId: integer("entity_id"),
    action: text("action").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_logs_entity_idx").on(t.entity, t.entityId, t.createdAt)],
);

export const refundLines = pgTable(
  "refund_lines",
  {
    id: serial("id").primaryKey(),
    returnId: integer("return_id")
      .notNull()
      .references(() => returnRequests.id, { onDelete: "cascade" }),
    paymentTransactionId: text("payment_transaction_id").notNull(),
    amountKurus: integer("amount_kurus").notNull(),
    status: text("status", { enum: ["pending", "succeeded", "failed"] }).notNull().default("pending"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("refund_lines_return_idx").on(t.returnId), index("refund_lines_tx_idx").on(t.paymentTransactionId)],
);

// ---------- Müşteri etkileşimi ----------

export const productQuestions = pgTable(
  "product_questions",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
    authorName: text("author_name").notNull(),
    question: text("question").notNull(),
    answer: text("answer"),
    status: text("status", { enum: ["pending", "answered", "rejected"] }).notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
  },
  (t) => [index("questions_product_idx").on(t.productId, t.status), index("questions_status_idx").on(t.status, t.createdAt)],
);

export const productReviews = pgTable(
  "product_reviews",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    // Pazaryerinden aktarılan yorumda sitedeki müşteri yoktur.
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "cascade" }),
    orderItemId: integer("order_item_id").references(() => orderItems.id, { onDelete: "set null" }),
    // Yorumun yazıldığı yer: site veya Trendyol. Aktarılan yorum vitrinde kaynağıyla gösterilir.
    source: text("source", { enum: ["site", "trendyol"] }).notNull().default("site"),
    // Pazaryerindeki yorum numarası: aynı yorum ikinci kez aktarılmaz.
    externalId: text("external_id"),
    authorName: text("author_name").notNull(),
    rating: integer("rating").notNull(),
    comment: text("comment").notNull(),
    images: text("images").array().notNull().default(sql`'{}'::text[]`),
    status: text("status", { enum: ["pending", "approved", "rejected"] }).notNull().default("pending"),
    reply: text("reply"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Bir müşteri bir ürüne bir yorum yazar.
    uniqueIndex("reviews_unique_idx").on(t.productId, t.customerId),
    index("reviews_status_idx").on(t.status, t.createdAt),
    check("reviews_rating_chk", sql`${t.rating} between 1 and 5`),
    uniqueIndex("reviews_external_idx").on(t.source, t.externalId),
    check("reviews_source_chk", sql`(${t.source} = 'site' and ${t.customerId} is not null) or (${t.source} <> 'site' and ${t.externalId} is not null)`),
  ],
);

export const favorites = pgTable(
  "favorites",
  {
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    // Eklendiği andaki en düşük fiyat: alarm bunun altına inince çalışır.
    priceAtAddKurus: integer("price_at_add_kurus").notNull(),
    notifyPrice: boolean("notify_price").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.customerId, t.productId] }), index("favorites_product_idx").on(t.productId)],
);

export const savedCarts = pgTable("saved_carts", {
  customerId: integer("customer_id")
    .primaryKey()
    .references(() => customers.id, { onDelete: "cascade" }),
  items: jsonb("items").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  remindedAt: timestamp("reminded_at", { withTimezone: true }),
});

export const productDailyViews = pgTable(
  "product_daily_views",
  {
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    views: integer("views").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.productId, t.day] })],
);

export const redirects = pgTable("redirects", {
  id: serial("id").primaryKey(),
  fromPath: text("from_path").notNull().unique(),
  toPath: text("to_path").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const pointsLedger = pgTable(
  "points_ledger",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    orderId: integer("order_id").references(() => orders.id, { onDelete: "set null" }),
    deltaKurus: integer("delta_kurus").notNull(),
    reason: text("reason").notNull(),
    // Aynı olay iki kez yazılmaz.
    dedupeKey: text("dedupe_key").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("points_customer_idx").on(t.customerId, t.createdAt)],
);

// ---------- Müşteri grupları ve influencer ----------

export const customerGroups = pgTable("customer_groups", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  description: text("description").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const customerGroupMembers = pgTable(
  "customer_group_members",
  {
    groupId: integer("group_id")
      .notNull()
      .references(() => customerGroups.id, { onDelete: "cascade" }),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.customerId] }), index("group_members_customer_idx").on(t.customerId)],
);

export const influencers = pgTable(
  "influencers",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    contact: text("contact").notNull().default(""),
    // Onbinde bir: %7,5 = 750. Kuruş hesabında yuvarlama hatası olmasın.
    commissionBps: integer("commission_bps").notNull(),
    // Satış ekranının gizli bağlantısı; yalnızca toplam bilgiler görünür.
    portalToken: text("portal_token").notNull().unique(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("influencers_commission_chk", sql`${t.commissionBps} between 0 and 10000`)],
);

export const influencerPayouts = pgTable(
  "influencer_payouts",
  {
    id: serial("id").primaryKey(),
    influencerId: integer("influencer_id")
      .notNull()
      .references(() => influencers.id, { onDelete: "restrict" }),
    amountKurus: integer("amount_kurus").notNull(),
    note: text("note").notNull().default(""),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("payouts_influencer_idx").on(t.influencerId), check("payouts_amount_chk", sql`${t.amountKurus} > 0`)],
);

// ---------- Ödül çarkı ----------

// Her e-posta çarkı bir kez çevirir; kazanılan ödül kişiye özel tek kullanımlık kupondur.
export const wheelSpins = pgTable(
  "wheel_spins",
  {
    id: serial("id").primaryKey(),
    // Küçük harfe çevrilmiş olarak saklanır. Çark yalnızca üyelere açık: her üye 24 saatte bir çevirir.
    email: text("email").notNull(),
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
    // Ham IP saklanmaz: aynı adresten seri çevirmeyi sınırlamak için özeti tutulur.
    ipHash: text("ip_hash").notNull(),
    prizeId: text("prize_id").notNull(),
    prizeLabel: text("prize_label").notNull(),
    couponId: integer("coupon_id").references(() => coupons.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("wheel_spins_ip_idx").on(t.ipHash, t.createdAt), index("wheel_spins_customer_idx").on(t.customerId, t.createdAt)],
);

// ---------- Toptan satış ----------

/** Toptan talebin istenen satırı: katalogdan seçildiyse ürün kimliği, değilse yalnızca yazılan ad. */
export type WholesaleRequestLine = { productId: number | null; name: string; quantity: number; color: string };

/** Panelde hazırlanan teklif. Fiyatlar kuruş; KDV dahil yazılır. */
export type WholesaleQuote = {
  lines: { productId: number | null; name: string; color: string; quantity: number; unitPriceKurus: number; listPriceKurus: number | null }[];
  shippingKurus: number;
  validUntil: string; // YYYY-MM-DD
  message: string;
  paymentTerms: string;
  deliveryDays: number;
};

// Firmaların toptan fiyat talepleri ve onlara hazırlanan teklif. Müşteri teklifi tahmin edilemez
// bağlantıyla (token) görür; giriş yapması gerekmez.
export const wholesaleRequests = pgTable(
  "wholesale_requests",
  {
    id: serial("id").primaryKey(),
    token: text("token").notNull().unique(),
    company: text("company").notNull(),
    contactName: text("contact_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    city: text("city").notNull().default(""),
    taxInfo: text("tax_info").notNull().default(""),
    note: text("note").notNull().default(""),
    items: jsonb("items").$type<WholesaleRequestLine[]>().notNull(),
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
    // new: yeni, quoted: teklif gönderildi, accepted: müşteri kabul etti, won: satışa döndü, lost: olmadı
    status: text("status").notNull().default("new"),
    quote: jsonb("quote").$type<WholesaleQuote>(),
    quotedAt: timestamp("quoted_at", { withTimezone: true }),
    quotedBy: text("quoted_by"),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    adminNote: text("admin_note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("wholesale_status_idx").on(t.status, t.createdAt),
    check("wholesale_status_chk", sql`${t.status} in ('new', 'quoted', 'accepted', 'won', 'lost')`),
  ],
);

// ---------- Kargo (Basit Kargo) ----------

/** Kargo firmasının gönderi hareketi: Basit Kargo'dan gelen "traces" kaydı. */
export type ShipmentTrace = { status: string; time: string; location: string | null };

// Siparişin kargo gönderisi. Barkod Basit Kargo'da oluşturulur; durum webhook ve zamanlanmış
// görevle güncellenir. İptal edilen barkod kaydı silinmez (cancelledAt dolar), yeni gönderi açılabilir.
export const shipments = pgTable(
  "shipments",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    provider: text("provider").notNull().default("basitkargo"),
    // Basit Kargo sipariş kimliği (örn. 888-6AR-OUP) ve barkodu.
    providerOrderId: text("provider_order_id").notNull(),
    barcode: text("barcode"),
    handlerCode: text("handler_code"),
    handlerName: text("handler_name"),
    // Kargo firmasının takip numarası (handlerShipmentCode).
    trackingCode: text("tracking_code"),
    status: text("status").notNull().default("NEW"),
    lastState: text("last_state"),
    priceKurus: integer("price_kurus"),
    desi: integer("desi"),
    traces: jsonb("traces").$type<ShipmentTrace[]>().notNull().default(sql`'[]'::jsonb`),
    createdBy: text("created_by"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    syncedAt: timestamp("synced_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("shipments_order_idx").on(t.orderId),
    uniqueIndex("shipments_provider_order_idx").on(t.provider, t.providerOrderId),
    index("shipments_open_idx").on(t.status, t.syncedAt),
  ],
);

// ---------- Cüzdan hediyeleri (RemiPara) ----------

// Müşteriye tanımlanan hediye para: panelden personel verir ya da çarktan çıkar. Bakiye puan
// defterine (points_ledger) yazılır; bu tablo müşteriye gösterilecek "hediyen var" penceresi ve
// geçmiş içindir. seenAt boşsa müşteri ilk girişte pencereyi görür.
export const walletGifts = pgTable(
  "wallet_gifts",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    amountKurus: integer("amount_kurus").notNull(),
    message: text("message").notNull().default(""),
    source: text("source", { enum: ["admin", "wheel"] }).notNull().default("admin"),
    createdBy: text("created_by"),
    seenAt: timestamp("seen_at", { withTimezone: true }),
    // Hediye ayrı bir bakiyedir: harcandıkça kalan azalır, süresi dolunca kalan silinir.
    remainingKurus: integer("remaining_kurus").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull().default(sql`now() + interval '7 days'`),
    expiredAt: timestamp("expired_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("wallet_gifts_unseen_idx").on(t.customerId, t.seenAt),
    index("wallet_gifts_active_idx").on(t.customerId, t.expiresAt),
    check("wallet_gifts_amount_chk", sql`${t.amountKurus} > 0`),
    check("wallet_gifts_remaining_chk", sql`${t.remainingKurus} >= 0 and ${t.remainingKurus} <= ${t.amountKurus}`),
  ],
);

// Hediyenin hangi siparişte ne kadar harcandığı: sipariş iptal edilirse hediyeye geri döner.
export const walletGiftUses = pgTable(
  "wallet_gift_uses",
  {
    id: serial("id").primaryKey(),
    giftId: integer("gift_id")
      .notNull()
      .references(() => walletGifts.id, { onDelete: "cascade" }),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    amountKurus: integer("amount_kurus").notNull(),
    restoredAt: timestamp("restored_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("wallet_gift_uses_order_idx").on(t.orderId), check("wallet_gift_uses_amount_chk", sql`${t.amountKurus} > 0`)],
);

// Müşteriye gösterilen hatırlatma pencereleri (kişiye özel kampanya vb.): en son ne zaman gösterildi.
// Pencere kapatılınca yazılır; teknik bir aksilikle görünmezse bir sonraki girişte yeniden çıkar.
export const customerNotices = pgTable(
  "customer_notices",
  {
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    lastShownAt: timestamp("last_shown_at", { withTimezone: true }).notNull().defaultNow(),
    timesShown: integer("times_shown").notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.customerId, t.key] })],
);

// ---------- SMS (Netgsm) ----------

// Gönderilecek SMS'ler: işlemle birlikte kuyruğa yazılır, sonra gönderilir. Aynı olay (dedupeKey)
// için ikinci SMS açılmaz; gönderilemezse görev birkaç kez yeniden dener.
export const smsOutbox = pgTable(
  "sms_outbox",
  {
    id: serial("id").primaryKey(),
    dedupeKey: text("dedupe_key").notNull().unique(),
    phone: text("phone").notNull(),
    message: text("message").notNull(),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    providerId: text("provider_id"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sms_outbox_pending_idx").on(t.sentAt, t.attempts)],
);

// ---------- Hediye kartı ----------

// Satın alınan dijital hediye kartı. Ödeme siparişten ayrı yürür (referans "HK" ile başlar); ödeme
// alınınca kod üretilir ve alıcıya e-postayla gider. Kod kullanılınca tutar RemiPara olarak yüklenir.
export const giftCards = pgTable(
  "gift_cards",
  {
    id: serial("id").primaryKey(),
    reference: text("reference").notNull().unique(),
    provider: text("provider").notNull(),
    providerToken: text("provider_token"),
    code: text("code").unique(),
    amountKurus: integer("amount_kurus").notNull(),
    buyerCustomerId: integer("buyer_customer_id").references(() => customers.id, { onDelete: "set null" }),
    buyerName: text("buyer_name").notNull(),
    buyerEmail: text("buyer_email").notNull(),
    buyerPhone: text("buyer_phone").notNull(),
    buyerCity: text("buyer_city").notNull(),
    recipientName: text("recipient_name").notNull(),
    // Ev listesine gönderilen kartta boş kalır: tutar doğrudan liste sahibinin cüzdanına yüklenir.
    recipientEmail: text("recipient_email"),
    registryId: integer("registry_id").references((): AnyPgColumn => registries.id, { onDelete: "set null" }),
    message: text("message").notNull().default(""),
    status: text("status", { enum: ["initiated", "paid", "failed", "redeemed"] }).notNull().default("initiated"),
    providerPaymentId: text("provider_payment_id"),
    failureReason: text("failure_reason"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    redeemedBy: integer("redeemed_by").references(() => customers.id, { onDelete: "set null" }),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("gift_cards_provider_token_idx").on(t.provider, t.providerToken),
    index("gift_cards_buyer_idx").on(t.buyerCustomerId),
    check("gift_cards_amount_chk", sql`${t.amountKurus} > 0`),
  ],
);

// ---------- Ev kuruyorum listesi ----------

export const registries = pgTable("registries", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id")
    .notNull()
    .unique()
    .references(() => customers.id, { onDelete: "cascade" }),
  // Paylaşılan bağlantıdaki tahmin edilemez anahtar.
  token: text("token").notNull().unique(),
  title: text("title").notNull(),
  kind: text("kind", { enum: ["ev", "dugun", "ogrenci", "bebek", "diger"] }).notNull().default("ev"),
  eventDate: text("event_date"),
  message: text("message").notNull().default(""),
  isPublic: boolean("is_public").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const registryItems = pgTable(
  "registry_items",
  {
    id: serial("id").primaryKey(),
    registryId: integer("registry_id")
      .notNull()
      .references(() => registries.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    wantedQty: integer("wanted_qty").notNull().default(1),
    purchasedQty: integer("purchased_qty").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("registry_items_variant_idx").on(t.registryId, t.variantId),
    check("registry_items_qty_chk", sql`${t.wantedQty} between 1 and 99 and ${t.purchasedQty} >= 0`),
  ],
);

// ---------- Kombin sayfaları (Remi'nin odaları) ----------

export const rooms = pgTable("rooms", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  // Kapak: ürünlerden birinin gerçek fotoğrafı (product_images.path).
  coverPath: text("cover_path"),
  // Doluysa bu "Takımı tamamla" kampanyası odanın ürünlerine indirim uygular.
  promotionId: integer("promotion_id").references(() => promotions.id, { onDelete: "set null" }),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const roomItems = pgTable(
  "room_items",
  {
    roomId: integer("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.productId] })],
);

// ---------- Uygulama bildirimleri (Web Push) ----------

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: serial("id").primaryKey(),
    endpoint: text("endpoint").notNull().unique(),
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("push_subscriptions_customer_idx").on(t.customerId)],
);

// Gönderilecek bildirimler. İçerik şifreli gönderilmez: cihaz "yeni bildirimin var" sinyalini
// alınca içeriği buradan kendisi çeker.
export const pushMessages = pgTable(
  "push_messages",
  {
    id: serial("id").primaryKey(),
    subscriptionId: integer("subscription_id")
      .notNull()
      .references(() => pushSubscriptions.id, { onDelete: "cascade" }),
    dedupeKey: text("dedupe_key").notNull().unique(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    url: text("url").notNull().default("/"),
    attempts: integer("attempts").notNull().default(0),
    signaledAt: timestamp("signaled_at", { withTimezone: true }),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("push_messages_pending_idx").on(t.signaledAt, t.attempts), index("push_messages_sub_idx").on(t.subscriptionId, t.fetchedAt)],
);

export const pushCampaigns = pgTable("push_campaigns", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  url: text("url").notNull().default("/"),
  recipients: integer("recipients").notNull().default(0),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------- Rehber (blog) ----------

export const posts = pgTable(
  "posts",
  {
    id: serial("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    excerpt: text("excerpt").notNull().default(""),
    // Basit biçim: ## başlık, - madde, **kalın**, [yazı](adres), [urun:slug] ve [urunler:slug,slug] ürün kartları.
    body: text("body").notNull().default(""),
    coverPath: text("cover_path"),
    status: text("status", { enum: ["draft", "published"] }).notNull().default("draft"),
    seoTitle: text("seo_title"),
    seoDescription: text("seo_description"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("posts_published_idx").on(t.status, t.publishedAt)],
);

// ---------- Ana sayfa bölüm ölçümü ----------

// Ana sayfadaki her bölümün günlük görülme ve tıklanma sayısı (kişi bilgisi tutulmaz, yalnızca toplam).
export const homeSectionStats = pgTable(
  "home_section_stats",
  {
    day: text("day").notNull(),
    section: text("section").notNull(),
    views: integer("views").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.section] })],
);

// ---------- Arama ve sepete ekleme sayıları ----------

// Sonuç getiren aramalar: arama kutusunda "Popüler aramalar" buradan gelir (kişi bilgisi tutulmaz).
export const searchTerms = pgTable("search_terms", {
  term: text("term").primaryKey(),
  searches: integer("searches").notNull().default(0),
  lastAt: timestamp("last_at", { withTimezone: true }).notNull().defaultNow(),
});

// Ürünün günlük sepete eklenme sayısı: ürün sayfasındaki "son 2 günde N kez sepete eklendi" bilgisi.
export const productDailyCarts = pgTable(
  "product_daily_carts",
  {
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    adds: integer("adds").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.productId, t.day] })],
);
