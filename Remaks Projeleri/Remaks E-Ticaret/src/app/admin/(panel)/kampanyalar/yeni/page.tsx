import { asc } from "drizzle-orm";
import type { Metadata } from "next";
import { PromotionForm, type PromotionValues } from "@/components/admin/promotion-form";
import { db } from "@/db";
import { customerGroups } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { allCategoryOptions } from "../categories";

export const metadata: Metadata = { title: "Yeni kampanya" };

const EMPTY: PromotionValues = {
  id: null,
  name: "",
  description: "",
  imagePath: null,
  kind: "automatic",
  discountType: "percent",
  percent: "10",
  fixedAmount: "",
  maxDiscount: "",
  minCart: "",
  minQuantity: "0",
  buyQuantity: "2",
  getQuantity: "1",
  appliesTo: "all",
  categoryIds: [],
  productSkus: "",
  excludeDiscounted: false,
  stackable: false,
  priority: "0",
  isActive: true,
  startsAt: "",
  endsAt: "",
  couponCode: "",
  couponUsageLimit: "",
  couponPerCustomer: "",
  couponFirstOrder: false,
  couponShow: false,
  customerGroupId: "",
};

export default async function NewPromotionPage() {
  await requireAdmin("promotions");
  const groups = await db.select({ id: customerGroups.id, name: customerGroups.name }).from(customerGroups).orderBy(asc(customerGroups.name));
  return <PromotionForm values={EMPTY} categories={await allCategoryOptions()} groups={groups} saved={false} />;
}
