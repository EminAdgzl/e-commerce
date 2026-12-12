// Ayrı ürün olarak açılmış renkleri tek ürünün varyantları yapar.
// Ana ürün kalır; diğer ürünlerin varyantları, görselleri, yorumları, soruları, favorileri ve görüntülenmeleri
// ana ürüne taşınır, eski sayfaları ana ürüne yönlenir, kendileri silinir. Hepsi tek işlemde olur.
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { productImages, productQuestions, productReviews, products, redirects, variants } from "@/db/schema";

export type MergeResult = { error: string } | { productId: number; slug: string; merged: number; movedVariants: number };

const sameOption = (a: { colorName: string; sizeLabel: string | null }, b: { colorName: string; sizeLabel: string | null }) =>
  a.colorName.toLocaleLowerCase("tr") === b.colorName.toLocaleLowerCase("tr") && (a.sizeLabel ?? "") === (b.sizeLabel ?? "");

export async function mergeProductsAsVariants(mainId: number, productIds: number[], name?: string): Promise<MergeResult> {
  const ids = [...new Set([mainId, ...productIds])];
  if (ids.length < 2) return { error: "Birleştirmek için en az iki farklı ürün seç." };

  return db.transaction(async (tx) => {
    const rows = await tx.select().from(products).where(inArray(products.id, ids)).orderBy(products.id).for("update");
    const main = rows.find((row) => row.id === mainId);
    if (!main || rows.length !== ids.length) return { error: "Seçilen ürünlerden biri bulunamadı. Sayfayı yenileyip tekrar dene." };
    const others = rows.filter((row) => row.id !== mainId);

    const allVariants = await tx.select().from(variants).where(inArray(variants.productId, ids)).orderBy(variants.productId, variants.sortOrder, variants.id);
    const kept = allVariants.filter((v) => v.productId === mainId);
    // Aynı renk (ve ölçü) iki üründe varsa birleştirme durur: hangisinin kalacağına satıcı karar verir.
    for (const variant of allVariants.filter((v) => v.productId !== mainId)) {
      const clash = kept.find((k) => sameOption(k, variant));
      if (clash) {
        const owner = rows.find((row) => row.id === variant.productId)?.name ?? "";
        return { error: `"${variant.colorName}${variant.sizeLabel ? `, ${variant.sizeLabel}` : ""}" seçeneği iki üründe de var (${owner}). Önce birinin rengini değiştir veya o ürünü seçimden çıkar.` };
      }
      kept.push(variant);
    }

    // Tek renkli ürünün renge bağlı olmayan görselleri o renge bağlanır: birleşince her renk kendi fotoğrafını gösterir.
    // Çok renkli ürünün ortak görselleri ortak kalır.
    const colorsOf = (productId: number) => [...new Set(allVariants.filter((v) => v.productId === productId).map((v) => v.colorName))];
    for (const row of rows) {
      const colors = colorsOf(row.id);
      if (colors.length === 1) {
        await tx.update(productImages).set({ colorName: colors[0] }).where(and(eq(productImages.productId, row.id), sql`${productImages.colorName} is null`));
      }
    }

    // Sıralar: ana ürünün varyant ve görselleri önde, diğerleri seçim sırasıyla arkada.
    const [{ maxVariant }] = await tx.select({ maxVariant: sql<number>`coalesce(max(${variants.sortOrder}), 0)::int` }).from(variants).where(eq(variants.productId, mainId));
    const [{ maxImage }] = await tx.select({ maxImage: sql<number>`coalesce(max(${productImages.sortOrder}), 0)::int` }).from(productImages).where(eq(productImages.productId, mainId));
    const otherIds = others.map((row) => row.id);
    let moved = 0;
    for (const [index, other] of others.entries()) {
      const shift = (index + 1) * 1000;
      const result = await tx.update(variants).set({ productId: mainId, sortOrder: sql`${maxVariant + shift}::int + ${variants.sortOrder}` }).where(eq(variants.productId, other.id));
      moved += result.rowCount ?? 0;
      await tx.update(productImages).set({ productId: mainId, sortOrder: sql`${maxImage + shift}::int + ${productImages.sortOrder}` }).where(eq(productImages.productId, other.id));
    }

    // Aynı müşteri iki ürüne de yorum yazdıysa ana üründeki kalır (bir müşteri bir ürüne bir yorum).
    await tx.execute(sql`
      delete from product_reviews r using product_reviews m
      where r.product_id in (${sql.join(otherIds.map((id) => sql`${id}`), sql`, `)}) and m.product_id = ${mainId}
        and r.customer_id is not null and r.customer_id = m.customer_id`);
    await tx.execute(sql`
      delete from product_reviews r using product_reviews o
      where r.product_id in (${sql.join(otherIds.map((id) => sql`${id}`), sql`, `)}) and o.product_id in (${sql.join(otherIds.map((id) => sql`${id}`), sql`, `)})
        and r.customer_id is not null and r.customer_id = o.customer_id and r.id > o.id`);
    await tx.update(productReviews).set({ productId: mainId }).where(inArray(productReviews.productId, otherIds));
    await tx.update(productQuestions).set({ productId: mainId }).where(inArray(productQuestions.productId, otherIds));
    await tx.execute(sql`
      insert into favorites (customer_id, product_id, price_at_add_kurus, created_at)
      select customer_id, ${mainId}::int, min(price_at_add_kurus), min(created_at) from favorites
      where product_id in (${sql.join(otherIds.map((id) => sql`${id}`), sql`, `)}) group by customer_id
      on conflict do nothing`);
    await tx.execute(sql`
      insert into promotion_products (promotion_id, product_id)
      select distinct promotion_id, ${mainId}::int from promotion_products where product_id in (${sql.join(otherIds.map((id) => sql`${id}`), sql`, `)})
      on conflict do nothing`);
    await tx.execute(sql`
      insert into product_daily_views (product_id, day, views)
      select ${mainId}::int, day, sum(views)::int from product_daily_views where product_id in (${sql.join(otherIds.map((id) => sql`${id}`), sql`, `)}) group by day
      on conflict (product_id, day) do update set views = product_daily_views.views + excluded.views`);

    // Eski ürün sayfaları ana ürüne yönlenir; eski adrese gelen müşteri boş sayfa görmez.
    for (const other of others) {
      await tx.insert(redirects).values({ fromPath: `/urun/${other.slug}`, toPath: `/urun/${main.slug}` }).onConflictDoUpdate({ target: redirects.fromPath, set: { toPath: `/urun/${main.slug}` } });
    }
    await tx.update(redirects).set({ toPath: `/urun/${main.slug}` }).where(inArray(redirects.toPath, others.map((o) => `/urun/${o.slug}`)));

    await tx.delete(products).where(inArray(products.id, otherIds));

    // Puan yorumlardan yeniden hesaplanır; boş ölçü ve kullanım alanı diğer ürünlerden tamamlanır.
    const [rating] = await tx
      .select({ sum: sql<number>`coalesce(sum(${productReviews.rating}), 0)::int`, count: sql<number>`count(*)::int` })
      .from(productReviews)
      .where(and(eq(productReviews.productId, mainId), eq(productReviews.status, "approved")));
    const firstOf = <K extends "widthCm" | "depthCm" | "heightCm">(key: K) => main[key] ?? others.find((o) => o[key] !== null)?.[key] ?? null;
    const cleanName = name?.trim();
    await tx
      .update(products)
      .set({
        ...(cleanName ? { name: cleanName } : {}),
        ratingSum: rating.sum,
        ratingCount: rating.count,
        widthCm: firstOf("widthCm"),
        depthCm: firstOf("depthCm"),
        heightCm: firstOf("heightCm"),
        usageAreas: [...new Set(rows.flatMap((row) => row.usageAreas))],
        status: rows.some((row) => row.status === "active") ? "active" : main.status,
        updatedAt: new Date(),
      })
      .where(eq(products.id, mainId));

    return { productId: mainId, slug: main.slug, merged: others.length, movedVariants: moved };
  });
}
