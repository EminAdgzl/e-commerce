// Hediye kartı, ev listesi ve odalar. Ayrı test veritabanında (remaks_test) çalışır.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { and, eq, inArray, like } from "drizzle-orm";
import { db } from "@/db";
import {
  customers, emailOutbox, giftCards, notifications, orderItems, orders, pointsLedger, products, registries, registryItems, roomItems, rooms, variants,
} from "@/db/schema";
import { applyGiftCardPayment, redeemGiftCard } from "./gift-cards";
import { addToRegistry, ensureRegistry, markRegistryPurchases, publicRegistry, registryIdForOrder } from "./registry";
import { listRooms, saveRoom } from "./rooms";

async function customer(name: string) {
  const email = `ozellik-${randomUUID()}@ornek.test`;
  const [row] = await db.insert(customers).values({ email, passwordHash: "x", firstName: name, lastName: "Deneme" }).returning();
  return row;
}

async function cleanup(ids: number[]) {
  const emails = (await db.select({ email: customers.email }).from(customers).where(inArray(customers.id, ids))).map((row) => row.email);
  if (emails.length) await db.delete(emailOutbox).where(inArray(emailOutbox.toAddress, emails));
  await db.delete(pointsLedger).where(inArray(pointsLedger.customerId, ids));
  await db.delete(customers).where(inArray(customers.id, ids));
}

async function activeVariant() {
  const [row] = await db
    .select({ id: variants.id, productId: variants.productId, priceKurus: variants.priceKurus })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.status, "active"), eq(variants.isActive, true)))
    .limit(1);
  assert.ok(row, "test veritabanında yayında ürün olmalı");
  return row;
}

test("hediye kartı: ödeme bir kez işlenir, kod tek kullanımlık, tutar cüzdana geçer", async () => {
  const buyer = await customer("Alan");
  const receiver = await customer("Alıcı");
  const reference = `HKTEST${randomUUID().slice(0, 8).toUpperCase()}`;
  try {
    await db.insert(giftCards).values({ reference, provider: "test", amountKurus: 500_00, buyerCustomerId: buyer.id, buyerName: "Alan Deneme", buyerEmail: buyer.email, buyerPhone: "05320000000", buyerCity: "İstanbul", recipientName: "Alıcı", recipientEmail: receiver.email });
    const first = await applyGiftCardPayment("test", { reference, success: true, amountKurus: 500_00, failureReason: null });
    assert.equal(first?.success, true);
    const again = await applyGiftCardPayment("test", { reference, success: true, amountKurus: 500_00, failureReason: null });
    assert.equal(again?.success, true, "tekrar gelen bildirim sonucu değiştirmez");
    const [card] = await db.select().from(giftCards).where(eq(giftCards.reference, reference));
    assert.match(card.code ?? "", /^HK-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const mails = await db.select().from(emailOutbox).where(eq(emailOutbox.toAddress, receiver.email));
    assert.equal(mails.length, 1, "alıcıya tek e-posta");

    const redeemed = await redeemGiftCard(receiver.id, card.code!.toLowerCase().replace(/-/g, " "));
    assert.deepEqual(redeemed, { ok: true, amountKurus: 500_00, bonusKurus: 5_00 }, "varsayılan %1 yükleme bonusu");
    const [after] = await db.select({ points: customers.pointsKurus }).from(customers).where(eq(customers.id, receiver.id));
    assert.equal(after.points, 505_00);
    const twice = await redeemGiftCard(buyer.id, card.code!);
    assert.equal(twice.ok, false, "kullanılan kod ikinci kez kullanılamaz");
  } finally {
    await db.delete(giftCards).where(eq(giftCards.reference, reference));
    await db.delete(notifications).where(like(notifications.message, "Hediye kartı satıldı%"));
    await cleanup([buyer.id, receiver.id]);
  }
});

test("cüzdana yükleme: ödeme alınınca tutar + %1 bonus alanın cüzdanına geçer, bir kez", async () => {
  const buyer = await customer("Yükleyen");
  const reference = `HKTEST${randomUUID().slice(0, 8).toUpperCase()}`;
  try {
    await db.insert(giftCards).values({ reference, provider: "test", amountKurus: 1000_00, buyerCustomerId: buyer.id, buyerName: "Yükleyen Deneme", buyerEmail: buyer.email, buyerPhone: "05320000000", buyerCity: "Bursa", recipientName: "Yükleyen Deneme", recipientEmail: null });
    await applyGiftCardPayment("test", { reference, success: true, amountKurus: 1000_00, failureReason: null });
    await applyGiftCardPayment("test", { reference, success: true, amountKurus: 1000_00, failureReason: null });
    const [after] = await db.select({ points: customers.pointsKurus }).from(customers).where(eq(customers.id, buyer.id));
    assert.equal(after.points, 1010_00);
    const [card] = await db.select().from(giftCards).where(eq(giftCards.reference, reference));
    assert.equal(card.status, "redeemed");
    assert.equal(card.redeemedBy, buyer.id);
  } finally {
    await db.delete(giftCards).where(eq(giftCards.reference, reference));
    await db.delete(notifications).where(like(notifications.message, "Hediye kartı satıldı%"));
    await cleanup([buyer.id]);
  }
});

test("hediye kartı: tutar uyuşmazsa kart açılmaz", async () => {
  const buyer = await customer("Alan");
  const reference = `HKTEST${randomUUID().slice(0, 8).toUpperCase()}`;
  try {
    await db.insert(giftCards).values({ reference, provider: "test", amountKurus: 250_00, buyerCustomerId: buyer.id, buyerName: "Alan", buyerEmail: buyer.email, buyerPhone: "05320000000", buyerCity: "İzmir", recipientName: "X", recipientEmail: "x@ornek.test" });
    const result = await applyGiftCardPayment("test", { reference, success: true, amountKurus: 1_00, failureReason: null });
    assert.equal(result?.success, false);
    const [card] = await db.select().from(giftCards).where(eq(giftCards.reference, reference));
    assert.equal(card.status, "initiated");
    assert.equal(card.code, null);
  } finally {
    await db.delete(giftCards).where(eq(giftCards.reference, reference));
    await db.delete(notifications).where(like(notifications.message, "İNCELEME: hediye kartı%"));
    await cleanup([buyer.id]);
  }
});

test("ev listesi: ödenen siparişteki ürün listede alındı sayılır, istenen adedi geçmez; sahibi kendi listesine sayılmaz", async () => {
  const owner = await customer("Sahip");
  const guest = await customer("Misafir");
  const variant = await activeVariant();
  try {
    const added = await addToRegistry(owner.id, variant.id, 2);
    assert.equal(added.error, null);
    const registry = await ensureRegistry(owner.id);
    assert.equal(await registryIdForOrder(db, registry.token, owner.id), null, "sahip kendi listesinden alırsa sayılmaz");
    assert.equal(await registryIdForOrder(db, registry.token, guest.id), registry.id);

    const [order] = await db
      .insert(orders)
      .values({ number: `TEST-${randomUUID().slice(0, 8)}`, checkoutKey: randomUUID(), accessToken: "x", customerId: guest.id, email: guest.email, fullName: "Misafir Deneme", phone: "05320000000", city: "İstanbul", district: "Kadıköy", addressLine: "Deneme adres 1", subtotalKurus: 1, totalKurus: 1, legalVersion: "test", expiresAt: new Date(Date.now() + 3600_000), registryId: registry.id })
      .returning();
    await db.insert(orderItems).values({ orderId: order.id, variantId: variant.id, productName: "Ürün", sku: "X", colorName: "Beyaz", colorHex: "#fff", artKind: "sofa", vatRate: 20, unitPriceKurus: 1, quantity: 5, fromStock: 5, toProduce: 0 });
    await db.transaction((tx) => markRegistryPurchases(tx, order));
    const [item] = await db.select().from(registryItems).where(eq(registryItems.registryId, registry.id));
    assert.equal(item.purchasedQty, 2, "5 alınsa da istenen 2 adet kadar sayılır");
    const view = await publicRegistry(registry.token);
    assert.equal(view?.ownerName, "Sahip D.", "soyadın yalnızca ilk harfi görünür");
    const [mail] = await db.select().from(emailOutbox).where(eq(emailOutbox.toAddress, owner.email));
    assert.match(mail.subject, /ev listenden hediye aldı/);
    await db.delete(orders).where(eq(orders.id, order.id));
  } finally {
    await db.delete(registries).where(eq(registries.customerId, owner.id));
    await cleanup([owner.id, guest.id]);
  }
});

test("odalar: en az iki ürün, takım fiyatı ve kapak hesaplanır", async () => {
  const items = await db.select({ id: products.id }).from(products).where(eq(products.status, "active")).limit(3);
  assert.ok(items.length >= 2);
  const slug = `test-oda-${randomUUID().slice(0, 6)}`;
  const result = await saveRoom({ id: null, title: "Test odası", slug, description: "", coverPath: null, promotionId: null, isActive: true, sortOrder: 0, productIds: items.map((item) => item.id) });
  assert.ok("id" in result);
  try {
    const room = (await listRooms(true)).find((row) => row.slug === slug);
    assert.ok(room);
    assert.equal(room.count, items.length);
    assert.ok(room.totalKurus > 0);
    const duplicate = await saveRoom({ id: null, title: "Test odası", slug, description: "", coverPath: null, promotionId: null, isActive: true, sortOrder: 0, productIds: items.map((item) => item.id) });
    assert.ok("error" in duplicate, "aynı adresle ikinci oda açılmaz");
  } finally {
    await db.delete(roomItems).where(eq(roomItems.roomId, result.id));
    await db.delete(rooms).where(eq(rooms.id, result.id));
  }
});
