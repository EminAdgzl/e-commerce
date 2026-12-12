// Ayrı test veritabanında (remaks_test) çalışır; sitenin verisine dokunmaz. Çalıştırma: npm run test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, emailOutbox, orders, pointsLedger, walletGifts } from "@/db/schema";
import { activeGiftLots, consumeGiftLots, expireGifts, restoreGiftLots } from "./gift-lots";
import { giftWallet } from "./wallet";

async function setup(earned: number) {
  const email = `lot-${randomUUID()}@ornek.test`;
  const [customer] = await db.insert(customers).values({ email, passwordHash: "x", firstName: "Lot", lastName: "Deneme", pointsKurus: earned }).returning();
  const key = randomUUID();
  const [order] = await db
    .insert(orders)
    .values({ number: `TEST-${key.slice(0, 10)}`, checkoutKey: key, accessToken: key, customerId: customer.id, email, fullName: "Lot", phone: "0500", city: "İzmir", district: "Bornova", addressLine: "Adres", subtotalKurus: 100_00, totalKurus: 100_00, legalVersion: "test", expiresAt: new Date() })
    .returning();
  return { customer, order, email };
}

async function balance(id: number) {
  return (await db.select().from(customers).where(eq(customers.id, id)))[0].pointsKurus;
}

async function cleanup(customerId: number, email: string) {
  await db.delete(emailOutbox).where(eq(emailOutbox.toAddress, email));
  await db.delete(pointsLedger).where(eq(pointsLedger.customerId, customerId));
  await db.delete(orders).where(eq(orders.customerId, customerId));
  await db.delete(customers).where(eq(customers.id, customerId));
}

test("hediye ayrı izlenir: harcamada önce hediye gider, iptalde hediyeye döner", async () => {
  const { customer, order, email } = await setup(30_00);
  try {
    await giftWallet({ customerIds: [customer.id], amountKurus: 50_00, message: "", actor: "Test" });
    assert.equal(await balance(customer.id), 80_00);
    assert.equal((await activeGiftLots(customer.id)).totalKurus, 50_00);

    // 60 harcandı: 50 hediyeden, 10 kazanılandan.
    await db.transaction((tx) => consumeGiftLots(tx, customer.id, order.id, 60_00));
    assert.equal((await activeGiftLots(customer.id)).totalKurus, 0);

    // Sipariş iptal: hediye kısmı hediyeye geri döner.
    await db.transaction((tx) => restoreGiftLots(tx, customer.id, order.id, order.number));
    assert.equal((await activeGiftLots(customer.id)).totalKurus, 50_00);
  } finally {
    await cleanup(customer.id, email);
  }
});

test("süresi dolan hediyenin kalanı silinir, kazanılan bakiyeye dokunulmaz; dolmuş hediye iptalde geri gelmez", async () => {
  const { customer, order, email } = await setup(30_00);
  try {
    await giftWallet({ customerIds: [customer.id], amountKurus: 50_00, message: "", actor: "Test" });
    await db.transaction((tx) => consumeGiftLots(tx, customer.id, order.id, 20_00));
    // Bakiye: 30 kazanılan + 50 hediye - 20 harcama (sipariş tarafında düşülür) -> burada elle düşülür.
    await db.update(customers).set({ pointsKurus: 60_00 }).where(eq(customers.id, customer.id));

    await db.update(walletGifts).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(walletGifts.customerId, customer.id));
    assert.equal(await expireGifts(customer.id), 1);
    assert.equal(await balance(customer.id), 30_00, "yalnızca hediyenin kalan 30'u silinir");
    assert.equal((await activeGiftLots(customer.id)).totalKurus, 0);

    // İptal edilse de süresi dolmuş hediyeden harcanan 20 kalıcı bakiyeye dönüşmez.
    await db.update(customers).set({ pointsKurus: 50_00 }).where(eq(customers.id, customer.id));
    await db.transaction((tx) => restoreGiftLots(tx, customer.id, order.id, order.number));
    assert.equal(await balance(customer.id), 30_00);
  } finally {
    await cleanup(customer.id, email);
  }
});
