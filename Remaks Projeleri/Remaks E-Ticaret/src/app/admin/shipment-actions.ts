"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { packages, products, shipments } from "@/db/schema";
import { logAudit } from "@/lib/activity";
import { requireAdmin } from "@/lib/auth";
import { cancelShipment, createShipment, quoteForOrder, syncShipment } from "@/lib/shipping/service";

const validId = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647;

export async function shipmentQuotesAction(orderId: number) {
  await requireAdmin("orders");
  if (!validId(orderId)) return { error: "Geçersiz sipariş.", quotes: [], missingProducts: [] };
  return quoteForOrder(orderId);
}

export async function createShipmentAction(orderId: number, handlerCode: string): Promise<string | null> {
  const admin = await requireAdmin("orders");
  if (!validId(orderId) || typeof handlerCode !== "string") return "Geçersiz istek.";
  const error = await createShipment(orderId, handlerCode, admin.name);
  revalidatePath(`/admin/siparisler/${orderId}`);
  revalidatePath("/admin/siparisler");
  return error;
}

export async function syncShipmentAction(shipmentId: number): Promise<string | null> {
  await requireAdmin("orders");
  if (!validId(shipmentId)) return "Geçersiz istek.";
  const [row] = await db.select().from(shipments).where(eq(shipments.id, shipmentId)).limit(1);
  if (!row) return "Gönderi bulunamadı.";
  const error = await syncShipment(row);
  revalidatePath(`/admin/siparisler/${row.orderId}`);
  return error;
}

export async function cancelShipmentAction(shipmentId: number): Promise<string | null> {
  const admin = await requireAdmin("orders");
  if (!validId(shipmentId)) return "Geçersiz istek.";
  const [row] = await db.select({ orderId: shipments.orderId }).from(shipments).where(eq(shipments.id, shipmentId)).limit(1);
  const error = await cancelShipment(shipmentId, admin.name);
  if (row) revalidatePath(`/admin/siparisler/${row.orderId}`);
  return error;
}

const boxSchema = z
  .array(
    z.object({
      widthCm: z.number().int().min(1).max(400),
      depthCm: z.number().int().min(1).max(400),
      heightCm: z.number().int().min(1).max(400),
      weightGrams: z.number().int().min(50).max(500_000),
    }),
  )
  .min(1)
  .max(10);

/** Kolisi tanımlı olmayan ürüne koli ölçüsü kaydeder (kargo fiyatı ve desi bundan hesaplanır). */
export async function saveProductBoxesAction(productId: number, boxes: z.infer<typeof boxSchema>): Promise<string | null> {
  const admin = await requireAdmin("orders");
  if (!validId(productId)) return "Geçersiz ürün.";
  const parsed = boxSchema.safeParse(boxes);
  if (!parsed.success) return "Koli ölçülerini kontrol et: en, boy, yükseklik cm (1–400), ağırlık kg.";
  const [product] = await db.select({ id: products.id }).from(products).where(eq(products.id, productId)).limit(1);
  if (!product) return "Ürün bulunamadı.";
  const [existing] = await db.select({ id: packages.id }).from(packages).where(eq(packages.productId, productId)).limit(1);
  if (existing) return null;
  await db.insert(packages).values(parsed.data.map((box, index) => ({ productId, label: parsed.data.length > 1 ? `Koli ${index + 1}` : "Koli", ...box })));
  await logAudit(db, admin.name, "product", productId, `Kargo ekranından ${parsed.data.length} koli eklendi`);
  return null;
}
