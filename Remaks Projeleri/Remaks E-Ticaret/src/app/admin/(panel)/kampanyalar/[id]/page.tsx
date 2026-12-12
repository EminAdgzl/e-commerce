import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CouponCreator, CouponLimitsForm, PromotionForm } from "@/components/admin/promotion-form";
import { db } from "@/db";
import { coupons, customerGroups, customers, influencers, promotionCategories, promotionProducts, promotionRedemptions, promotions, variants } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { formatTry, kurusToInput } from "@/lib/money";
import { toggleCoupon, toggleCouponVisibility } from "../../../promotion-actions";
import { allCategoryOptions } from "../categories";

export const metadata: Metadata = { title: "Kampanyayı düzenle" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ kaydedildi?: string }> };

/** Tarih Türkiye saatiyle datetime-local biçimine çevrilir. */
function toLocal(date: Date | null) {
  if (!date) return "";
  return new Date(date.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

const COUPON_LIST_LIMIT = 200;

export default async function EditPromotionPage({ params, searchParams }: Props) {
  await requireAdmin("promotions");
  const id = Number.parseInt((await params).id, 10);
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647) notFound();

  const [promotion] = await db.select().from(promotions).where(eq(promotions.id, id)).limit(1);
  if (!promotion) notFound();

  const [cats, prods, categoryOptions, couponRows, stats, couponTotals] = await Promise.all([
    db.select().from(promotionCategories).where(eq(promotionCategories.promotionId, id)),
    db.select().from(promotionProducts).where(eq(promotionProducts.promotionId, id)),
    allCategoryOptions(),
    db
      .select({ coupon: coupons, email: customers.email, influencer: influencers.name })
      .from(coupons)
      .leftJoin(customers, eq(customers.id, coupons.customerId))
      .leftJoin(influencers, eq(influencers.id, coupons.influencerId))
      .where(eq(coupons.promotionId, id))
      .orderBy(desc(coupons.createdAt), desc(coupons.id))
      .limit(COUPON_LIST_LIMIT),
    db
      .select({
        uses: sql<number>`count(*)::int`,
        total: sql<string>`coalesce(sum(${promotionRedemptions.discountKurus}), 0)`,
      })
      .from(promotionRedemptions)
      .where(eq(promotionRedemptions.promotionId, id)),
    db.select({ count: sql<number>`count(*)::int` }).from(coupons).where(eq(coupons.promotionId, id)),
  ]);

  const groups = await db.select({ id: customerGroups.id, name: customerGroups.name }).from(customerGroups).orderBy(asc(customerGroups.name));
  const productIds = prods.map((p) => p.productId);
  const skuRows = productIds.length
    ? await db.selectDistinctOn([variants.productId], { sku: variants.sku }).from(variants).where(inArray(variants.productId, productIds))
    : [];

  // Çarkın hediye ödülü bu formda düzenlenmez: oranları ve ödülleri Vitrin > Çark yönetir.
  if (promotion.discountType === "gift") {
    return (
      <div className="stage max-w-2xl p-5 text-[15px]">
        <h1 className="font-display text-3xl font-semibold">{promotion.name}</h1>
        <p className="mt-2">Bu, çarkın hediye ödülü için müşteriye özel açılmış tek kullanımlık bir kupon. Fiyattan düşmez; kullanıldığı siparişin sayfasında &quot;Hediye eklenecek&quot; olarak görünür.</p>
        <p className="mt-2 text-muted">Ödülleri ve çıkma oranlarını Vitrin sayfasındaki Çark bölümünden değiştirebilirsin.</p>
        <Link href="/admin/vitrin" className="btn btn-primary mt-4">Vitrine git</Link>
      </div>
    );
  }

  return (
    <>
      <PromotionForm
        key={`${promotion.id}-${promotion.name}-${promotion.value}-${promotion.isActive}`}
        saved={(await searchParams).kaydedildi === "1"}
        categories={categoryOptions}
        groups={groups}
        values={{
          id: promotion.id,
          name: promotion.name,
          description: promotion.description,
          imagePath: promotion.imagePath,
          kind: promotion.kind,
          discountType: promotion.discountType,
          percent: promotion.discountType === "percent" || promotion.discountType === "buy_x_get_y" || promotion.discountType === "bundle" ? String(promotion.value) : "10",
          fixedAmount: promotion.discountType === "fixed" ? kurusToInput(promotion.value) : "",
          maxDiscount: promotion.maxDiscountKurus !== null ? kurusToInput(promotion.maxDiscountKurus) : "",
          minCart: promotion.minCartKurus ? kurusToInput(promotion.minCartKurus) : "",
          minQuantity: String(promotion.minQuantity),
          buyQuantity: String(promotion.buyQuantity || 2),
          getQuantity: String(promotion.getQuantity || 1),
          appliesTo: promotion.appliesTo,
          categoryIds: cats.map((c) => c.categoryId),
          productSkus: skuRows.map((row) => row.sku).join("\n"),
          excludeDiscounted: promotion.excludeDiscounted,
          stackable: promotion.stackable,
          priority: String(promotion.priority),
          isActive: promotion.isActive,
          startsAt: toLocal(promotion.startsAt),
          endsAt: toLocal(promotion.endsAt),
          couponCode: "",
          couponUsageLimit: "",
          couponPerCustomer: "",
          couponFirstOrder: false,
          couponShow: false,
          customerGroupId: promotion.customerGroupId ? String(promotion.customerGroupId) : "",
        }}
      />

      <p className="price mb-6 text-sm text-muted">
        Bu kampanya {stats[0].uses} siparişte kullanıldı, toplam {formatTry(Number(stats[0].total))} indirim verildi.
      </p>

      {promotion.kind === "coupon" && (
        <section className="mb-20 rounded-[20px] border border-line bg-white p-5" aria-labelledby="kuponlar">
          <h2 id="kuponlar" className="mb-3 text-lg font-medium">Kuponlar ({couponTotals[0].count})</h2>
          <CouponCreator promotionId={promotion.id} />
          {couponRows.length > 0 && (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="border-b border-line text-left text-muted">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Kod</th>
                    <th className="py-2 pr-3 font-medium">Kullanılan</th>
                    <th className="py-2 pr-3 font-medium">Toplam limit, müşteri başına limit</th>
                    <th className="py-2 pr-3 font-medium">Kısıt</th>
                    <th className="py-2 pr-3 font-medium">Müşteriye göster</th>
                    <th className="py-2 text-right font-medium">Durum</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {couponRows.map(({ coupon, email, influencer }) => (
                    <tr key={coupon.id}>
                      <td className="py-2 pr-3 font-medium">{coupon.code}</td>
                      <td className="price py-2 pr-3">{coupon.usedCount}</td>
                      <td className="py-2 pr-3">
                        <CouponLimitsForm key={`${coupon.usageLimit}-${coupon.perCustomerLimit}`} id={coupon.id} usageLimit={coupon.usageLimit} perCustomerLimit={coupon.perCustomerLimit} />
                      </td>
                      <td className="py-2 pr-3">
                        {[influencer && `Influencer: ${influencer}`, email, coupon.firstOrderOnly ? "İlk sipariş" : null].filter(Boolean).join(", ") || "Yok"}
                      </td>
                      <td className="py-2 pr-3">
                        {influencer || email ? (
                          <span className="text-muted">Gösterilmez</span>
                        ) : (
                          <form action={toggleCouponVisibility}>
                            <input type="hidden" name="id" value={coupon.id} />
                            <input type="hidden" name="promotionId" value={promotion.id} />
                            <input type="hidden" name="show" value={coupon.showToCustomers ? "0" : "1"} />
                            <button type="submit" className="min-h-9 underline">{coupon.showToCustomers ? "Gösteriliyor, kapat" : "Gizli, göster"}</button>
                          </form>
                        )}
                      </td>
                      <td className="py-2 text-right">
                        <form action={toggleCoupon}>
                          <input type="hidden" name="id" value={coupon.id} />
                          <input type="hidden" name="promotionId" value={promotion.id} />
                          <input type="hidden" name="active" value={coupon.isActive ? "0" : "1"} />
                          <button type="submit" className={`min-h-9 underline ${coupon.isActive ? "text-danger" : "text-stock"}`}>
                            {coupon.isActive ? "Kapat" : "Aç"}
                          </button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {couponTotals[0].count > COUPON_LIST_LIMIT && (
                <p className="mt-2 text-sm text-muted">Son {COUPON_LIST_LIMIT} kupon gösteriliyor.</p>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}
