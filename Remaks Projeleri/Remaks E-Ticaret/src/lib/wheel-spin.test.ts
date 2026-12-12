// Ayrı test veritabanında (remaks_test) çalışır; sitenin verisine dokunmaz. Çalıştırma: npm run test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { coupons, customers, pointsLedger, promotions, walletGifts, wheelSpins } from "@/db/schema";
import { getStorefront, saveStorefront } from "./storefront";
import { DEFAULT_WHEEL } from "./wheel";
import { SPINS_PER_IP_PER_DAY, spinWheel } from "./wheel-spin";

async function cleanup(emails: string[]) {
  const rows = await db.select({ couponId: wheelSpins.couponId }).from(wheelSpins).where(inArray(wheelSpins.email, emails));
  const couponIds = rows.flatMap((row) => (row.couponId ? [row.couponId] : []));
  if (couponIds.length) {
    const promos = await db.select({ id: coupons.promotionId }).from(coupons).where(inArray(coupons.id, couponIds));
    await db.delete(promotions).where(inArray(promotions.id, promos.map((row) => row.id)));
  }
  await db.delete(wheelSpins).where(inArray(wheelSpins.email, emails));
}

async function member() {
  const email = `cark-${randomUUID()}@ornek.test`;
  const [row] = await db.insert(customers).values({ email, passwordHash: "x", firstName: "Çark", lastName: "Deneme" }).returning();
  return row;
}

/** Çarkı yalnızca belirli ödüllerle kurar: testler rastgele ödül türüne göre dalgalanmasın. */
async function withWheel(kinds: string[], run: () => Promise<void>) {
  const before = await getStorefront();
  const prizes = DEFAULT_WHEEL.prizes.filter((prize) => kinds.includes(prize.kind));
  await saveStorefront({ ...before, wheel: { ...DEFAULT_WHEEL, prizes } });
  try {
    await run();
  } finally {
    await saveStorefront(before);
  }
}

test("çark: üye 24 saatte bir çevirir; ikinci çevirme aynı ödülü ve sonraki zamanı gösterir", () => withWheel(["percent", "free_shipping"], async () => {
  const customer = await member();
  const ip = `test-${randomUUID()}`;
  try {
    const first = await spinWheel({ customerId: customer.id, email: customer.email, ip });
    assert.ok(first.ok);
    assert.equal(first.already, false);
    assert.match(first.code ?? "", /^CARK-[A-Z0-9]{6}$/);
    const next = new Date(first.nextSpinAt).getTime() - Date.now();
    // Zaman veritabanı saatinden gelir: birkaç saniyelik saat farkına tolerans.
    assert.ok(next > 23.9 * 3600_000 && next <= 24 * 3600_000 + 5_000, "bir sonraki çevirme 24 saat sonra");

    // Aynı anda iki istek de yeni ödül üretmez.
    const [second, third] = await Promise.all([
      spinWheel({ customerId: customer.id, email: customer.email, ip }),
      spinWheel({ customerId: customer.id, email: customer.email, ip }),
    ]);
    for (const again of [second, third]) {
      assert.ok(again.ok);
      assert.equal(again.already, true);
      assert.equal(again.code, first.code);
    }
    assert.equal((await db.select().from(wheelSpins).where(eq(wheelSpins.customerId, customer.id))).length, 1);

    // 24 saat geçince yeniden çevrilebilir.
    await db.update(wheelSpins).set({ createdAt: new Date(Date.now() - 25 * 3600_000) }).where(eq(wheelSpins.customerId, customer.id));
    const later = await spinWheel({ customerId: customer.id, email: customer.email, ip });
    assert.ok(later.ok);
    assert.equal(later.already, false);
    assert.notEqual(later.code, first.code);

    const [coupon] = await db.select().from(coupons).where(eq(coupons.code, first.code as string));
    assert.equal(coupon.usageLimit, 1);
    assert.equal(coupon.customerId, customer.id);
    const [promotion] = await db.select().from(promotions).where(eq(promotions.id, coupon.promotionId));
    assert.equal(promotion.kind, "coupon");
    assert.ok(promotion.endsAt && promotion.endsAt.getTime() > Date.now());
  } finally {
    await cleanup([customer.email]);
    await db.delete(customers).where(eq(customers.id, customer.id));
  }
}));

test("çark: RemiPara ödülü kupon açmadan cüzdana bir kez yüklenir", () => withWheel(["wallet"], async () => {
  const customer = await member();
  const ip = `test-${randomUUID()}`;
  try {
    const result = await spinWheel({ customerId: customer.id, email: customer.email, ip });
    assert.ok(result.ok);
    assert.equal(result.wallet, true);
    assert.equal(result.code, null);
    const [after] = await db.select().from(customers).where(eq(customers.id, customer.id));
    assert.ok([25_00, 50_00].includes(after.pointsKurus));
    const again = await spinWheel({ customerId: customer.id, email: customer.email, ip });
    assert.ok(again.ok && again.already && again.wallet);
    const [same] = await db.select().from(customers).where(eq(customers.id, customer.id));
    assert.equal(same.pointsKurus, after.pointsKurus);
    // Çark hediyesi pencerede tekrar gösterilmez (görüldü sayılır).
    const [gift] = await db.select().from(walletGifts).where(eq(walletGifts.customerId, customer.id));
    assert.ok(gift.seenAt);
  } finally {
    await cleanup([customer.email]);
    await db.delete(pointsLedger).where(eq(pointsLedger.customerId, customer.id));
    await db.delete(customers).where(eq(customers.id, customer.id));
  }
}));

test("çark: aynı ağdan günlük sınır aşılınca çevrilemez", async () => {
  const ip = `test-${randomUUID()}`;
  const members = await Promise.all(Array.from({ length: SPINS_PER_IP_PER_DAY + 1 }, () => member()));
  try {
    for (const customer of members.slice(0, SPINS_PER_IP_PER_DAY)) assert.ok((await spinWheel({ customerId: customer.id, email: customer.email, ip })).ok);
    const last = members.at(-1)!;
    const blocked = await spinWheel({ customerId: last.id, email: last.email, ip });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.status, 429);
  } finally {
    await cleanup(members.map((customer) => customer.email));
    await db.delete(customers).where(inArray(customers.id, members.map((customer) => customer.id)));
  }
});
