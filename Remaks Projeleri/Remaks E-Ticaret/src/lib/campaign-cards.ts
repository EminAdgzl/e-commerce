// Kampanyalar sayfasının kartları: panelde tanımlanan her otomatik kampanya için başlık değeri, koşullar,
// görsel ve bağlantı. Görsel yüklenmediyse kampanyanın kapsadığı kategori veya ürünün gerçek fotoğrafı kullanılır.
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { categories, productImages, products, promotionCategories, promotionProducts } from "@/db/schema";
import { categoryCovers } from "./merchandising";
import { formatTry } from "./money";
import { listLivePromotions } from "./promotions/load";

export type CampaignCard = {
  id: number;
  name: string;
  description: string;
  headline: string; // "%10", "₺250", "Kargo bedava", "3 al 2 öde"
  conditions: string[];
  imagePath: string | null;
  href: string;
  endsAt: string | null;
};

function headlineOf(promotion: Awaited<ReturnType<typeof listLivePromotions>>[number]) {
  switch (promotion.discountType) {
    case "percent":
      return `%${promotion.value}`;
    case "fixed":
      return formatTry(promotion.value);
    case "free_shipping":
      return "Kargo bedava";
    case "bundle":
      return `Sette %${promotion.value}`;
    case "buy_x_get_y":
      return promotion.value >= 100 ? `${promotion.buyQuantity + promotion.getQuantity} al ${promotion.buyQuantity} öde` : `${promotion.getQuantity} üründe %${promotion.value}`;
    default:
      return "Hediye";
  }
}

export async function campaignCards(): Promise<CampaignCard[]> {
  const live = await listLivePromotions();
  if (live.length === 0) return [];
  const ids = live.map((promotion) => promotion.id);
  const [cats, prods, covers] = await Promise.all([
    db
      .select({ promotionId: promotionCategories.promotionId, categoryId: categories.id, slug: categories.slug, name: categories.name })
      .from(promotionCategories)
      .innerJoin(categories, eq(categories.id, promotionCategories.categoryId))
      .where(inArray(promotionCategories.promotionId, ids)),
    db
      .select({
        promotionId: promotionProducts.promotionId,
        slug: products.slug,
        image: sql<string | null>`(select ${productImages.path} from ${productImages} where ${productImages.productId} = ${products.id} order by ${productImages.sortOrder} limit 1)`,
      })
      .from(promotionProducts)
      .innerJoin(products, and(eq(products.id, promotionProducts.productId), eq(products.status, "active")))
      .where(inArray(promotionProducts.promotionId, ids))
      .orderBy(asc(products.id)),
    categoryCovers(),
  ]);
  // Herkese açık kampanyaya da bir fotoğraf: fotoğraflı kategoriler sırayla dağıtılır, kartlar birbirinin aynısı olmaz.
  const spare = Object.values(covers);

  return live.map((promotion, index) => {
    const ownCats = cats.filter((row) => row.promotionId === promotion.id);
    const ownProds = prods.filter((row) => row.promotionId === promotion.id);
    const conditions: string[] = [];
    if (promotion.minCartKurus > 0) conditions.push(`${formatTry(promotion.minCartKurus)} ve üzeri sepette`);
    if (promotion.minQuantity > 0) conditions.push(`en az ${promotion.minQuantity} ürün`);
    if (promotion.maxDiscountKurus) conditions.push(`en fazla ${formatTry(promotion.maxDiscountKurus)} indirim`);
    if (promotion.appliesTo === "categories" && ownCats.length) conditions.push(`${ownCats.map((row) => row.name).slice(0, 3).join(", ")}${ownCats.length > 3 ? " ve diğerleri" : ""} ürünlerinde`);
    if (promotion.appliesTo === "products" && ownProds.length) conditions.push(`${ownProds.length} seçili üründe`);
    if (promotion.excludeDiscounted) conditions.push("indirimli ürünler hariç");

    const imagePath =
      promotion.imagePath ??
      (promotion.appliesTo === "categories" ? ownCats.map((row) => covers[row.categoryId]).find(Boolean) : undefined) ??
      (promotion.appliesTo === "products" ? ownProds.find((row) => row.image)?.image : undefined) ??
      spare[(index * 7) % Math.max(spare.length, 1)] ??
      null;
    const href =
      promotion.appliesTo === "categories" && ownCats.length === 1
        ? `/kategori/${ownCats[0].slug}`
        : promotion.appliesTo === "products" && ownProds.length === 1
          ? `/urun/${ownProds[0].slug}`
          : "/arama";

    return {
      id: promotion.id,
      name: promotion.name,
      description: promotion.description,
      headline: headlineOf(promotion),
      conditions,
      imagePath,
      href,
      endsAt: promotion.endsAt?.toISOString() ?? null,
    };
  });
}
