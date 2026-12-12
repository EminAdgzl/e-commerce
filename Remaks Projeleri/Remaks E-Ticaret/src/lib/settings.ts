import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { z } from "zod";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { settings } from "@/db/schema";

const KEY = "site";

const kurus = z.number().int().min(0).max(2_000_000_000);

export const siteSettingsSchema = z.object({
  shipping: z.object({
    freeMinKurus: kurus,
    overLimitPerDesiKurus: kurus,
    rates: z.array(z.object({ maxDesi: z.number().int().positive().max(100_000), priceKurus: kurus })).max(30),
  }),
  // Tablo bilgilendirme içindir: kesin taksit tutarını ödeme kuruluşu belirler.
  installments: z.object({
    enabled: z.boolean(),
    rows: z.array(z.object({ months: z.number().int().min(2).max(36), markupPercent: z.number().min(0).max(300) })).max(12),
    note: z.string().max(300),
  }),
  bankTransfer: z.object({
    enabled: z.boolean(),
    expiryHours: z.number().int().min(1).max(240),
    accounts: z.array(z.object({ bank: z.string().max(60), holder: z.string().max(120), iban: z.string().max(40) })).max(10),
    // Havale/EFT ile ödeyene sepet tutarından düşülen yüzde; ürün sayfasında yeşil "Havale/EFT fiyatı" olarak görünür.
    discountPercent: z.number().min(0).max(50).default(0),
  }),
  carriers: z.array(z.object({ name: z.string().min(1).max(60), trackingUrl: z.string().max(300) })).max(20),
  // 1 puan = 1 TL. Sabit puanlar tam puan olarak girilir; oran teslim edilen siparişin ürün tutarına uygulanır.
  loyalty: z.object({
    enabled: z.boolean(),
    earnPercent: z.number().min(0).max(50),
    signupPoints: z.number().int().min(0).max(100_000).default(0),
    firstOrderPoints: z.number().int().min(0).max(100_000).default(0),
    perOrderPoints: z.number().int().min(0).max(100_000).default(0),
    // Ödüller (RemiPara): onaylanan yorum (+fotoğraf eki), davet (davet eden ve gelen) ve doğum günü.
    reviewPoints: z.number().int().min(0).max(10_000).default(25),
    reviewPhotoPoints: z.number().int().min(0).max(10_000).default(25),
    referralPoints: z.number().int().min(0).max(10_000).default(50),
    referralFriendPoints: z.number().int().min(0).max(10_000).default(50),
    birthdayPoints: z.number().int().min(0).max(10_000).default(50),
    // Hediye kartı cüzdana yüklenince Remaks'tan eklenen bonus (%). 0 = kapalı.
    giftCardBonusPercent: z.number().min(0).max(20).default(1),
    // Kademeli oran: siparişin ürün tutarı hangi aralıktaysa o yüzde uygulanır (tutarın tamamına).
    // upToKurus null = üst sınır yok. Boş liste ise eski tek oran (earnPercent) kullanılır.
    earnTiers: z
      .array(z.object({ upToKurus: z.number().int().min(1).max(2_000_000_000).nullable(), percent: z.number().min(0).max(50) }))
      .max(8)
      .default([
        { upToKurus: 99_990, percent: 3 },
        { upToKurus: 299_990, percent: 2 },
        { upToKurus: null, percent: 1 },
      ]),
  }),
  seo: z.object({ siteTitle: z.string().max(120), siteDescription: z.string().max(300) }),
  // SMS bildirimleri (Netgsm): anahtar .env.local'da; buradan hangi olaylarda gideceği seçilir.
  sms: z
    .object({ enabled: z.boolean(), shipped: z.boolean(), outForDelivery: z.boolean(), delivered: z.boolean() })
    .default({ enabled: false, shipped: true, outForDelivery: true, delivered: true }),
  // Reklam ve analiz: kimlik girilmezse hiçbir takip kodu yüklenmez; girilirse yalnızca çerez izni verenlere.
  tracking: z
    .object({
      ga4Id: z.string().trim().regex(/^(G-[A-Z0-9]{4,20})?$/, "Google Analytics kimliği G-XXXXXXX biçiminde olmalı."),
      metaPixelId: z.string().trim().regex(/^(\d{6,20})?$/, "Meta Pixel kimliği yalnızca rakamlardan oluşur."),
    })
    .default({ ga4Id: "", metaPixelId: "" }),
  // Satıcı bilgileri: sözleşmelerde, iletişim sayfasında ve sayfa altında görünür. Ödeme kuruluşu başvurusundaki
  // unvanla aynı olmalı.
  company: z.object({
    legalName: z.string().trim().max(200),
    address: z.string().trim().max(400),
    phone: z.string().trim().max(40),
    email: z.string().trim().max(120),
    kep: z.string().trim().max(120),
    taxOffice: z.string().trim().max(80),
    taxNumber: z.string().trim().max(20),
    mersis: z.string().trim().max(20),
    workingHours: z.string().trim().max(120),
  }),
});

export type SiteSettings = z.infer<typeof siteSettingsSchema>;

// Değerler örnektir: gerçek tarifeler Ayarlar ekranından girilir.
export const DEFAULT_SETTINGS: SiteSettings = {
  shipping: {
    freeMinKurus: 5000_00,
    overLimitPerDesiKurus: 3_50,
    rates: [
      { maxDesi: 30, priceKurus: 149_90 },
      { maxDesi: 60, priceKurus: 249_90 },
      { maxDesi: 100, priceKurus: 399_90 },
      { maxDesi: 200, priceKurus: 649_90 },
    ],
  },
  installments: {
    enabled: true,
    rows: [
      { months: 2, markupPercent: 0 },
      { months: 3, markupPercent: 0 },
      { months: 6, markupPercent: 8 },
      { months: 9, markupPercent: 14 },
      { months: 12, markupPercent: 20 },
    ],
    note: "Kesin taksit seçenekleri kartına göre ödeme adımında gösterilir.",
  },
  bankTransfer: { enabled: false, expiryHours: 48, accounts: [], discountPercent: 0 },
  carriers: [
    { name: "Yurtiçi Kargo", trackingUrl: "" },
    { name: "Aras Kargo", trackingUrl: "" },
    { name: "MNG Kargo", trackingUrl: "" },
    { name: "Sürat Kargo", trackingUrl: "" },
    { name: "PTT Kargo", trackingUrl: "" },
    { name: "Horoz Lojistik", trackingUrl: "" },
  ],
  loyalty: {
    enabled: false,
    earnPercent: 1,
    signupPoints: 0,
    firstOrderPoints: 0,
    perOrderPoints: 0,
    reviewPoints: 25,
    reviewPhotoPoints: 25,
    referralPoints: 50,
    referralFriendPoints: 50,
    birthdayPoints: 50,
    giftCardBonusPercent: 1,
    earnTiers: [
      { upToKurus: 99_990, percent: 3 },
      { upToKurus: 299_990, percent: 2 },
      { upToKurus: null, percent: 1 },
    ],
  },
  tracking: { ga4Id: "", metaPixelId: "" },
  sms: { enabled: false, shipped: true, outForDelivery: true, delivered: true },
  seo: { siteTitle: "Remaks Mobilya", siteDescription: "Dolap, ayakkabılık, kitaplık, TV ünitesi ve çalışma masası. Türkiye geneli kargo." },
  company: { legalName: "", address: "", phone: "", email: "", kep: "", taxOffice: "", taxNumber: "", mersis: "", workingHours: "Hafta içi 09.00–18.00" },
};

type Conn = Pick<NodePgDatabase<typeof schema>, "select">;

/** Bozuk veya eksik kayıt siteyi durdurmaz: varsayılana düşer. */
export async function getSiteSettings(conn: Conn = db): Promise<SiteSettings> {
  const [row] = await conn.select().from(settings).where(eq(settings.key, KEY)).limit(1);
  if (!row) return DEFAULT_SETTINGS;
  const parsed = siteSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...(row.value as object) });
  if (!parsed.success) {
    console.error("[ayarlar] kayıt geçersiz, varsayılan kullanılıyor");
    return DEFAULT_SETTINGS;
  }
  return parsed.data;
}

export async function saveSiteSettings(value: SiteSettings) {
  await db
    .insert(settings)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

/** Havale/EFT indirimi yüzdesi; havale kapalıysa veya IBAN girilmemişse 0. */
export function transferDiscountPercent(site: SiteSettings) {
  return site.bankTransfer.enabled && site.bankTransfer.accounts.length > 0 ? site.bankTransfer.discountPercent : 0;
}

/** Müşteriye gösterilen takip bağlantısı; {kod} yerine takip numarası gelir. */
export function trackingLink(site: SiteSettings, carrier: string | null, code: string | null) {
  if (!carrier || !code) return null;
  const template = site.carriers.find((c) => c.name === carrier)?.trackingUrl;
  if (!template || !/^https:\/\//.test(template)) return null;
  return template.replace("{kod}", encodeURIComponent(code));
}
