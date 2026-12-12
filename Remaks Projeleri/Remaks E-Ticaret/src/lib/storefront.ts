import { and, eq, gte, isNull, lte, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { coupons, promotions, settings } from "@/db/schema";
import { IMAGE_NAME } from "./media-url";
import { formatTry } from "./money";
import { bestInstallment } from "./pricing";
import type { SiteSettings } from "./settings";
import { BANNER_TONES, INFO_ICONS } from "./storefront-shared";
import { DEFAULT_WHEEL, wheelSchema } from "./wheel";

const KEY = "vitrin";

const link = z.string().trim().regex(/^(\/(?![/\\])|https:\/\/)[^\s\\]*$/, "Bağlantı / veya https:// ile başlamalı.").max(300);
const optionalImage = z.string().regex(IMAGE_NAME, "Görsel adı geçersiz.").nullable();

export { BANNER_TONES, INFO_ICONS };

const bannerSchema = z.object({
  id: z.string().min(1).max(40),
  isActive: z.boolean(),
  placement: z.enum(["yan", "orta"]),
  title: z.string().trim().min(2, "Banner başlığı en az 2 karakter olmalı.").max(90),
  text: z.string().trim().max(180),
  buttonLabel: z.string().trim().max(40),
  href: link,
  tone: z.enum(["orman", "altin", "tas", "kil"]),
  imagePath: optionalImage,
  artKind: z.string().max(30),
  // Boşsa süresiz. Bu günün sonunda banner kendiliğinden kalkar.
  endsOn: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Bitiş tarihi geçersiz."),
});

export const storefrontSchema = z.object({
  announcements: z.array(z.object({ text: z.string().trim().min(2, "Duyuru boş olamaz.").max(90), href: z.union([link, z.literal("")]) })).max(5),
  hero: z.object({
    title: z.string().trim().min(2, "Ana başlık boş olamaz.").max(70),
    text: z.string().trim().max(180),
    imagePath: optionalImage,
  }),
  banners: z.array(bannerSchema).max(8),
  infoBoxes: z.array(z.object({ icon: z.enum(INFO_ICONS), title: z.string().trim().min(2, "Bilgi kutusu başlığı boş olamaz.").max(50), text: z.string().trim().max(110) })).max(4),
  whatsapp: z.string().trim().regex(/^(90\d{10})?$/, "WhatsApp numarasını 905xxxxxxxxx biçiminde yaz.").max(12),
  exitOffer: z.object({
    enabled: z.boolean(),
    title: z.string().trim().max(70),
    text: z.string().trim().max(160),
    couponCode: z.string().trim().max(40),
  }),
  // Ödül çarkı: ödüller ve açıkça gösterilen çıkma oranları.
  wheel: wheelSchema,
  // Ana sayfanın özel bölümleri panelden tek tek kapatılabilir.
  sections: z.object({
    serit: z.boolean(),
    duvar: z.boolean(),
    kartela: z.boolean(),
    kutu: z.boolean(),
    bosluk: z.boolean(),
    bulucu: z.boolean(),
    maskot: z.boolean(),
  }),
});

export type Storefront = z.infer<typeof storefrontSchema>;
export type StoreBanner = Storefront["banners"][number];

export const DEFAULT_STOREFRONT: Storefront = {
  announcements: [
    { text: "{kargo} ve üzeri siparişlerde kargo ücretsiz", href: "/arama" },
    { text: "Kartına {taksit} taksit imkanı", href: "/arama" },
    { text: "Stokta yoksa senin için üretip gönderiyoruz", href: "/arama?stok=1" },
  ],
  hero: {
    title: "Ölçüsü tutan, rengi uyan mobilya.",
    text: "Stokta olanı hızlıca kargoya veriyoruz, olmayanı senin için üretiyoruz. Türkiye'nin her yerine.",
    imagePath: null,
  },
  banners: [
    { id: "kargo", isActive: true, placement: "yan", title: "{kargo} üzeri kargo bizden", text: "Sepetinde kaç lira kaldığını her adımda görürsün.", buttonLabel: "Alışverişe başla", href: "/arama", tone: "orman", imagePath: null, artKind: "shoe", endsOn: "" },
    { id: "indirim", isActive: true, placement: "yan", title: "İndirimli modeller", text: "Fiyatı düşen ürünlerin hepsi tek sayfada.", buttonLabel: "İndirimlere bak", href: "/arama?indirim=1", tone: "kil", imagePath: null, artKind: "dresser", endsOn: "" },
    { id: "stok", isActive: true, placement: "orta", title: "Beklemek istemiyorsan stoktakilere bak", text: "Stoktaki ürünler ödeme onaylanınca kısa sürede kargoya verilir.", buttonLabel: "Stoktakileri gör", href: "/arama?stok=1", tone: "tas", imagePath: null, artKind: "wardrobe", endsOn: "" },
  ],
  infoBoxes: [
    { icon: "truck", title: "Türkiye geneli kargo", text: "{kargo} ve üzeri siparişlerde ücretsiz." },
    { icon: "factory", title: "Stokta yoksa üretiriz", text: "Teslim süresini siparişten önce görürsün." },
    { icon: "package", title: "Demonte, kurması kolay", text: "Montaj şemasıyla kutudan çıkar, kendin kur." },
    { icon: "undo", title: "14 gün cayma hakkı", text: "Teslimden sonra 14 gün içinde iade talebi açabilirsin." },
  ],
  whatsapp: "",
  exitOffer: { enabled: false, title: "Gitmeden önce", text: "Bu kuponu sepetinde kullanabilirsin.", couponCode: "" },
  wheel: DEFAULT_WHEEL,
  sections: { serit: true, duvar: true, kartela: true, kutu: true, bosluk: true, bulucu: true, maskot: true },
};

/** Bozuk kayıt vitrini durdurmaz: varsayılana düşer. */
export async function getStorefront(): Promise<Storefront> {
  const [row] = await db.select().from(settings).where(eq(settings.key, KEY)).limit(1);
  if (!row) return DEFAULT_STOREFRONT;
  // Sonradan eklenen bölüm ayarı eski kaydı bozmasın: eksik olan varsayılandan gelir.
  const stored = row.value as Partial<Storefront>;
  const parsed = storefrontSchema.safeParse({ ...DEFAULT_STOREFRONT, ...stored, sections: { ...DEFAULT_STOREFRONT.sections, ...stored.sections } });
  if (!parsed.success) {
    console.error("[vitrin] kayıt geçersiz, varsayılan kullanılıyor");
    return DEFAULT_STOREFRONT;
  }
  return parsed.data;
}

export async function saveStorefront(value: Storefront) {
  await db.insert(settings).values({ key: KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

export function liveBanners(banners: StoreBanner[], placement: StoreBanner["placement"], now = new Date()) {
  const today = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  return banners.filter((banner) => banner.isActive && banner.placement === placement && (!banner.endsOn || banner.endsOn >= today));
}

/**
 * Metinlerdeki tutarlar ayarlardan gelir: kargo barajı değişince vitrin yalan söylemez.
 * Değeri olmayan bir belirteç geçen metin gösterilmez.
 */
export function makeFiller(site: SiteSettings) {
  const months = bestInstallment(site.installments)?.months;
  const values: Record<string, string | null> = {
    "{kargo}": site.shipping.freeMinKurus > 0 ? formatTry(site.shipping.freeMinKurus) : null,
    "{taksit}": months ? `${months} ay vade farksız` : null,
  };
  return (text: string) => {
    let result: string | null = text;
    for (const [token, value] of Object.entries(values)) {
      if (result?.includes(token)) result = value ? result.replaceAll(token, value) : null;
    }
    return result;
  };
}

/** Kupon herkese açık ve şu an geçerliyse kod döner; süresi dolan teklif kendiliğinden kalkar. */
export async function liveExitCoupon(code: string) {
  if (!code) return null;
  const now = new Date();
  const [row] = await db
    .select({ code: coupons.code })
    .from(coupons)
    .innerJoin(promotions, eq(promotions.id, coupons.promotionId))
    .where(
      and(
        eq(coupons.code, code),
        eq(coupons.isActive, true),
        eq(promotions.isActive, true),
        isNull(promotions.customerGroupId),
        or(isNull(promotions.startsAt), lte(promotions.startsAt, now)),
        or(isNull(promotions.endsAt), gte(promotions.endsAt, now)),
      ),
    )
    .limit(1);
  return row?.code ?? null;
}
