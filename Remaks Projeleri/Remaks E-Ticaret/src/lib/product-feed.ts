// Google Merchant Center ve Meta (Facebook/Instagram) ürün kataloğu: RSS 2.0 + g: alanları.
// Her renk/ölçü ayrı ürün satırıdır, aynı ürünün satırları item_group_id ile gruplanır.
import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { categories, productImages, products, variants } from "@/db/schema";
import { imageUrl, pickImages } from "@/lib/media-url";
import { siteUrl } from "@/lib/site-url";

const xml = (value: string) => value.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c] as string).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const money = (kurus: number) => `${(kurus / 100).toFixed(2)} TRY`;

/** EAN/GTIN kontrol hanesi doğruysa barkod GTIN olarak verilir; değilse marka + kod ile tanımlanır. */
export function validGtin(code: string | null) {
  if (!code || !/^\d{8}$|^\d{12,14}$/.test(code)) return false;
  const digits = code.split("").map(Number);
  const check = digits.pop() as number;
  const sum = digits.reverse().reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** format "meta": görseller JPEG adresiyle verilir (Meta kataloğu WebP kabul etmez). */
export async function buildProductFeed(format: "google" | "meta" = "google") {
  const base = siteUrl();
  const img = (path: string) => (format === "meta" ? `${base}/medya-jpg/${path.replace(/\.webp$/, ".jpg")}` : base + imageUrl(path));
  const rows = await db.select().from(products).where(eq(products.status, "active")).orderBy(asc(products.id));
  if (!rows.length) return wrap(base, "");
  const ids = rows.map((row) => row.id);
  const [allVariants, images, cats] = await Promise.all([
    db.select().from(variants).where(inArray(variants.productId, ids)).orderBy(asc(variants.sortOrder), asc(variants.id)),
    db.select().from(productImages).where(inArray(productImages.productId, ids)).orderBy(asc(productImages.sortOrder), asc(productImages.id)),
    db.select().from(categories),
  ]);
  const catPath = (id: number | null) => {
    const names: string[] = [];
    let current = cats.find((cat) => cat.id === id);
    while (current && names.length < 4) {
      names.unshift(current.name);
      current = current.parentId ? cats.find((cat) => cat.id === current!.parentId) : undefined;
    }
    return names.join(" > ");
  };

  const items: string[] = [];
  for (const product of rows) {
    const own = images.filter((image) => image.productId === product.id).map((image) => ({ path: image.path, colorName: image.colorName }));
    const list = allVariants.filter((variant) => variant.productId === product.id && variant.isActive);
    const description = (product.seoDescription || product.description || product.name).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 4900);
    for (const variant of list) {
      const pics = pickImages(own, variant.colorName);
      if (!pics.length) continue; // Görselsiz ürün reklamda reddedilir.
      const onSale = variant.comparePriceKurus !== null && variant.comparePriceKurus > variant.priceKurus;
      const title = [product.name, variant.colorName, variant.sizeLabel ? `${variant.sizeLabel} cm` : null].filter(Boolean).join(" - ").slice(0, 150);
      const link = `${base}/urun/${product.slug}?renk=${encodeURIComponent(variant.colorName)}`;
      const fields = [
        `<g:id>${xml(variant.sku)}</g:id>`,
        `<g:item_group_id>${product.id}</g:item_group_id>`,
        `<g:title>${xml(title)}</g:title>`,
        `<g:description>${xml(description)}</g:description>`,
        `<g:link>${xml(link)}</g:link>`,
        `<g:image_link>${xml(img(pics[0].path))}</g:image_link>`,
        ...pics.slice(1, 11).map((pic) => `<g:additional_image_link>${xml(img(pic.path))}</g:additional_image_link>`),
        // Stokta yoksa üretilip gönderilir: Google'da "ön sipariş/sonradan teslim" olarak görünür.
        `<g:availability>${variant.stock > 0 ? "in_stock" : "backorder"}</g:availability>`,
        ...(variant.stock > 0 ? [] : [`<g:availability_date>${new Date(Date.now() + (product.productionDays + 2) * 86_400_000).toISOString().slice(0, 10)}</g:availability_date>`]),
        `<g:price>${money(onSale ? (variant.comparePriceKurus as number) : variant.priceKurus)}</g:price>`,
        ...(onSale ? [`<g:sale_price>${money(variant.priceKurus)}</g:sale_price>`] : []),
        `<g:condition>new</g:condition>`,
        `<g:brand>Remaks</g:brand>`,
        validGtin(variant.barcode) ? `<g:gtin>${variant.barcode}</g:gtin>` : `<g:mpn>${xml(variant.sku)}</g:mpn>`,
        `<g:color>${xml(variant.colorName)}</g:color>`,
        ...(variant.sizeLabel ? [`<g:size>${xml(variant.sizeLabel)}</g:size>`] : []),
        `<g:product_type>${xml(catPath(product.categoryId))}</g:product_type>`,
        // Google ürün kategorisi: Mobilya (436).
        `<g:google_product_category>436</g:google_product_category>`,
        ...(product.widthCm && product.depthCm && product.heightCm
          ? [`<g:product_length>${product.depthCm} cm</g:product_length>`, `<g:product_width>${product.widthCm} cm</g:product_width>`, `<g:product_height>${product.heightCm} cm</g:product_height>`]
          : []),
      ];
      items.push(`<item>${fields.join("")}</item>`);
    }
  }
  return wrap(base, items.join("\n"));
}

function wrap(base: string, items: string) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>Remaks Mobilya</title>
<link>${xml(base)}</link>
<description>Remaks Mobilya ürün kataloğu</description>
${items}
</channel>
</rss>`;
}
