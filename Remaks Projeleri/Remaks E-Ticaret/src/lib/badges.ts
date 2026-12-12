// Popülerlik: sıralama ve ürün görselindeki etiketler aynı ölçülerden gelir.
// Satış: sitede son 90 günde satılan adet + Remaks mağazasından son bir yılda Trendyol'da yazılan değerlendirme
// (her değerlendirme bir satıştır). Değerlendirme: onaylı değerlendirme sayısı. Ziyaret: son 30 günün görüntülenmesi.
import { cache } from "react";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";

import { rankBadges, type ProductBadge } from "./badge-rank";

export type { ProductBadge };

/** Ürün kimliğine göre ölçüleri hesaplayan SQL parçaları: sıralamada ve etikette aynısı kullanılır. */
export function salesScore(productId: SQL | unknown) {
  return sql`(
    coalesce((select sum(oi.quantity) from order_items oi join variants v on v.id = oi.variant_id join orders o on o.id = oi.order_id
      where v.product_id = ${productId} and o.created_at > now() - interval '90 days'
        and o.status not in ('pending_payment', 'payment_failed', 'expired', 'cancelled')), 0)
    + (select count(*) from product_reviews r where r.product_id = ${productId} and r.source = 'trendyol' and r.created_at > now() - interval '365 days')
  )`;
}
export function viewScore(productId: SQL | unknown) {
  return sql`coalesce((select sum(d.views) from product_daily_views d where d.product_id = ${productId} and d.day >= to_char(now() - interval '30 days', 'YYYY-MM-DD')), 0)`;
}

/** Ana kategori (Kitaplık, Dolaplar...) bazında etiketler. İstek başına bir kez hesaplanır. */
export const productBadges = cache(async (): Promise<Map<number, ProductBadge[]>> => {
  const { rows } = await db.execute<{ id: number; grp: number; category: string; sales: number; reviews: number; average: number; views: number }>(sql`
    select p.id, coalesce(parent.id, c.id) as grp, coalesce(parent.name, c.name) as category,
      ${salesScore(sql`p.id`)}::int as sales, p.rating_count as reviews,
      case when p.rating_count > 0 then p.rating_sum::float / p.rating_count else 0 end as average,
      ${viewScore(sql`p.id`)}::int as views
    from products p
    join categories c on c.id = p.category_id
    left join categories parent on parent.id = c.parent_id
    where p.status = 'active'
  `);
  const ranked = rankBadges(rows.map((row) => ({ id: row.id, group: Number(row.grp), category: row.category, sales: Number(row.sales), reviews: Number(row.reviews), average: Number(row.average), views: Number(row.views) })));
  return new Map([...ranked].map(([id, badge]) => [id, [badge]]));
});
