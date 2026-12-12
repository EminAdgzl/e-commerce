// Ayrı test veritabanında (remaks_test) çalışır; sitenin verisine dokunmaz. Çalıştırma: npm run test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq, like } from "drizzle-orm";
import { db } from "@/db";
import { customers, emailOutbox, pointsLedger } from "@/db/schema";
import { giftWallet, markGiftsSeen, unseenGifts } from "./wallet";

test("hediye RemiPara: bakiye artar, e-posta kuyruğa girer, pencere bir kez gösterilir", async () => {
  const email = `hediye-${randomUUID()}@ornek.test`;
  const [customer] = await db.insert(customers).values({ email, passwordHash: "x", firstName: "Ayşe", lastName: "Deneme", pointsKurus: 10_00 }).returning();
  try {
    const given = await giftWallet({ customerIds: [customer.id, customer.id], amountKurus: 50_00, message: "Teşekkürler", actor: "Test" });
    assert.equal(given, 1, "aynı müşteri listede iki kez olsa da bir kez yüklenir");
    const [after] = await db.select().from(customers).where(eq(customers.id, customer.id));
    assert.equal(after.pointsKurus, 60_00);
    const gifts = await unseenGifts(customer.id);
    assert.equal(gifts.length, 1);
    assert.equal(gifts[0].message, "Teşekkürler");
    const [mail] = await db.select().from(emailOutbox).where(eq(emailOutbox.toAddress, email));
    assert.match(mail.subject, /50 RemiPara hediye/);
    await markGiftsSeen(customer.id);
    assert.equal((await unseenGifts(customer.id)).length, 0);
  } finally {
    await db.delete(emailOutbox).where(like(emailOutbox.toAddress, email));
    await db.delete(pointsLedger).where(eq(pointsLedger.customerId, customer.id));
    await db.delete(customers).where(eq(customers.id, customer.id));
  }
});
