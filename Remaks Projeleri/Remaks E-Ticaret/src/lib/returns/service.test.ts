// Ayrı test veritabanında (remaks_test) çalışır; sitenin verisine dokunmaz. Çalıştırma: npm run test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { orderItems, orders, returnRequests, variants } from "@/db/schema";
import { changeOrderStatus } from "@/lib/orders/service";
import { changeReturn, createReturn, reasonProblem, returnableQuantities } from "./service";

async function deliveredOrder(quantity = 2, unit = 1000_00, discount = 0, total?: number) {
  const [variant] = await db.select().from(variants).limit(1).offset(Math.floor(Math.random() * 100));
  const key = randomUUID();
  const [order] = await db
    .insert(orders)
    .values({
      number: `TEST-${key.slice(0, 10)}`,
      checkoutKey: key,
      accessToken: key,
      email: "test@ornek.test",
      fullName: "Test",
      phone: "0500",
      city: "İzmir",
      district: "Bornova",
      addressLine: "Adres",
      status: "delivered",
      subtotalKurus: unit * quantity,
      discountKurus: discount,
      totalKurus: total ?? unit * quantity - discount,
      legalVersion: "test",
      expiresAt: new Date(),
      deliveredAt: new Date(),
    })
    .returning();
  const [item] = await db
    .insert(orderItems)
    .values({
      orderId: order.id,
      variantId: variant.id,
      productName: "Dolap",
      sku: variant.sku,
      colorName: "Beyaz",
      colorHex: "#fff",
      artKind: "cabinet",
      vatRate: 20,
      unitPriceKurus: unit,
      discountKurus: discount,
      quantity,
      fromStock: quantity,
      toProduce: 0,
    })
    .returning();
  return { order, item, variant };
}

const request = (orderId: number, orderItemId: number, quantity: number, reason: "change_mind" | "damaged" = "change_mind") =>
  createReturn({ orderId, customerId: null, reason, note: "", items: [{ orderItemId, quantity }] });

const idOf = async (number: string) => (await db.select().from(returnRequests).where(eq(returnRequests.number, number)))[0];
const stockOf = async (id: number) => (await db.select().from(variants).where(eq(variants.id, id)))[0].stock;

test("vazgeçme süresi: 14 gün içinde açık, sonra kapalı; kusur bildirimi açık kalır", () => {
  const now = Date.now();
  const delivered = (days: number) => ({ status: "delivered", deliveredAt: new Date(now - days * 86_400_000) });
  assert.equal(reasonProblem("change_mind", delivered(13), now), null);
  assert.match(reasonProblem("change_mind", delivered(15), now) ?? "", /dolmuş/);
  assert.equal(reasonProblem("defective", delivered(90), now), null);
  assert.match(reasonProblem("damaged", { status: "shipped", deliveredAt: null }, now) ?? "", /teslim/);
  assert.equal(reasonProblem("change_mind", { status: "shipped", deliveredAt: null }, now), null);
  assert.ok(reasonProblem("change_mind", { status: "paid", deliveredAt: null }, now));
});

test("indirimli üründe müşteriye ödediği kadar önerilir", async () => {
  const { order, item } = await deliveredOrder(2, 1000_00, 200_00);
  const result = await request(order.id, item.id, 1);
  assert.ok("number" in result);
  assert.equal((await idOf(result.number)).proposedRefundKurus, 900_00);
});

test("satın alınandan fazlası iade edilemez, açık talep adedi düşülür", async () => {
  const { order, item } = await deliveredOrder(2);
  assert.ok("error" in (await request(order.id, item.id, 3)));
  assert.ok("number" in (await request(order.id, item.id, 1)));
  assert.equal((await returnableQuantities(order.id))[0].returnable, 1);
  assert.ok("number" in (await request(order.id, item.id, 1)));
  assert.ok("error" in (await request(order.id, item.id, 1)));
});

test("aynı anda gelen talepler toplam adedi aşamaz", async () => {
  const { order, item } = await deliveredOrder(1);
  const results = await Promise.all([request(order.id, item.id, 1), request(order.id, item.id, 1), request(order.id, item.id, 1)]);
  assert.equal(results.filter((r) => "number" in r).length, 1);
});

test("reddedilen talebin adedi yeniden iade edilebilir olur", async () => {
  const { order, item } = await deliveredOrder(1);
  const created = await request(order.id, item.id, 1);
  assert.ok("number" in created);
  const row = await idOf(created.number);
  assert.match((await changeReturn(row.id, { next: "rejected", note: "" })) ?? "", /nedeni/);
  assert.equal(await changeReturn(row.id, { next: "rejected", note: "Kullanılmış" }), null);
  assert.equal((await returnableQuantities(order.id))[0].returnable, 1);
});

test("akış: onay, teslim, stok bir kez eklenir, para iadesi kaydedilir", async () => {
  const { order, item, variant } = await deliveredOrder(2);
  const before = await stockOf(variant.id);
  const created = await request(order.id, item.id, 2);
  assert.ok("number" in created);
  const row = await idOf(created.number);

  assert.ok(await changeReturn(row.id, { next: "received", restock: true }), "onaysız teslim alınamaz");
  assert.equal(await changeReturn(row.id, { next: "approved", note: "Kargola" }), null);
  assert.equal(await changeReturn(row.id, { next: "received", restock: true }), null);
  assert.equal(await stockOf(variant.id), before + 2);
  assert.ok(await changeReturn(row.id, { next: "received", restock: true }), "ikinci kez olmaz");
  assert.equal(await stockOf(variant.id), before + 2);

  assert.match((await changeReturn(row.id, { next: "refunded", refundKurus: 999_999_00 })) ?? "", /en fazla/);
  assert.equal(await changeReturn(row.id, { next: "refunded", refundKurus: 2000_00 }), null);
  assert.equal((await idOf(created.number)).refundKurus, 2000_00);
  assert.ok(await changeReturn(row.id, { next: "refunded", refundKurus: 1 }), "iade ikinci kez kaydedilemez");
});

test("hasarlı ürün stoğa eklenmeden kapatılabilir", async () => {
  const { order, item, variant } = await deliveredOrder(1);
  const before = await stockOf(variant.id);
  const created = await request(order.id, item.id, 1, "damaged");
  assert.ok("number" in created);
  const row = await idOf(created.number);
  await changeReturn(row.id, { next: "approved", note: "" });
  await changeReturn(row.id, { next: "received", restock: false });
  assert.equal(await stockOf(variant.id), before);
});

test("sipariş teslim edilince teslim tarihi yazılır", async () => {
  const { order } = await deliveredOrder(1);
  await db.update(orders).set({ status: "shipped", deliveredAt: null }).where(eq(orders.id, order.id));
  assert.equal(await changeOrderStatus(order.id, "delivered", {}), null);
  assert.ok((await db.select().from(orders).where(eq(orders.id, order.id)))[0].deliveredAt);
});

