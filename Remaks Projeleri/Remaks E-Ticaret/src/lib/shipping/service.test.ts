// Ayrı test veritabanında (remaks_test) çalışır; Basit Kargo API'si taklit edilir, gerçek istek atılmaz.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { orderItems, orders, packages, shipments, variants } from "@/db/schema";
import { cancelShipment, createShipment, quoteForOrder, syncByProviderId } from "./service";

type Call = { method: string; url: string; headers: Record<string, string>; body: unknown };
const calls: Call[] = [];
let remote: Record<string, unknown> = {};
const realFetch = globalThis.fetch;

before(() => {
  process.env.BASITKARGO_TOKEN = "test-token";
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, headers: (init?.headers ?? {}) as Record<string, string>, body });
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
    if (url.endsWith("/v2/quotes")) {
      return json({
        basis: { totalDesiKg: 32, pricingBasis: "IN_CITY" },
        quotes: [
          { handlerCode: "ARAS", handler: "Aras Kargo", available: true, price: { total: 210.5 }, estimatedDeliveryDays: 1.5 },
          { handlerCode: "SURAT", handler: "Sürat Kargo", available: true, price: { total: 180 }, estimatedDeliveryDays: 2.4 },
          { handlerCode: "PTT", handler: "PTT Kargo", available: false, price: { total: 90 } },
        ],
      });
    }
    if (url.endsWith("/v2/order/barcode") && method === "POST") {
      remote = { id: "TST-001-AAA", barcode: "BK123", status: "READY_TO_SHIP", shipmentInfo: { handler: { name: "Sürat Kargo", code: "SURAT" } }, priceInfo: { totalCost: 180 } };
      return json(remote);
    }
    if (url.includes("/v2/order/TST-001-AAA")) return json(remote);
    if (url.includes("/order/barcode/BK123") && method === "DELETE") return new Response("", { status: 200 });
    if (url.includes("/order/TST-001-AAA") && method === "DELETE") return new Response("", { status: 200 });
    return json({ message: "bilinmeyen" }, 404);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
});

async function paidOrder(withBox = true) {
  const [variant] = await db.select().from(variants).limit(1).offset(Math.floor(Math.random() * 50));
  await db.delete(packages).where(eq(packages.productId, variant.productId));
  if (withBox) await db.insert(packages).values({ productId: variant.productId, label: "Koli", widthCm: 60, depthCm: 40, heightCm: 10, weightGrams: 8000 });
  const key = randomUUID();
  const [order] = await db
    .insert(orders)
    .values({
      number: `TEST-${key.slice(0, 10)}`,
      checkoutKey: key,
      accessToken: key,
      email: "test@ornek.test",
      fullName: "Test Alıcı",
      phone: "0532 111 22 33",
      city: "İzmir",
      district: "Bornova",
      addressLine: "Kazımdirik Mah. 100. Sok. No:1",
      status: "paid",
      subtotalKurus: 100_000,
      totalKurus: 100_000,
      legalVersion: "test",
      expiresAt: new Date(),
      paidAt: new Date(),
    })
    .returning();
  await db.insert(orderItems).values({ orderId: order.id, variantId: variant.id, productName: "Dolap", sku: variant.sku, colorName: "Beyaz", colorHex: "#fff", artKind: "cabinet", vatRate: 20, unitPriceKurus: 50_000, quantity: 2, fromStock: 2, toProduce: 0 });
  return order;
}

const statusOf = async (id: number) => (await db.select().from(orders).where(eq(orders.id, id)))[0].status;

test("koli yoksa fiyat istenmez, eksik ürün listelenir", async () => {
  const order = await paidOrder(false);
  const result = await quoteForOrder(order.id);
  assert.equal(result.quotes.length, 0);
  assert.equal(result.missingProducts?.length, 1);
});

test("fiyatlar ucuzdan pahalıya, koli adet kadar gönderilir", async () => {
  const order = await paidOrder();
  calls.length = 0;
  const result = await quoteForOrder(order.id);
  // Uygun olmayan firma ucuz olsa da sona düşer; alıcı il/ilçesi gönderilir.
  assert.deepEqual(result.quotes.map((q) => q.handlerCode), ["SURAT", "ARAS", "PTT"]);
  assert.equal(result.quotes[0].priceKurus, 18_000);
  assert.equal(result.quotes[2].disabled, true);
  const sent = calls[0].body as { packages: unknown[]; recipient: { city: string; town: string } };
  assert.equal(sent.packages.length, 2);
  assert.deepEqual(sent.recipient, { city: "İzmir", town: "Bornova" });
  assert.equal("inCity" in result && result.inCity, true);
  assert.equal(calls[0].headers.Authorization, "Bearer test-token");
});

test("barkod: alıcı bilgisi doğru gider, tekrar anahtarı vardır, sipariş hazırlanıyora geçer; ikinci barkod açılmaz", async () => {
  const order = await paidOrder();
  calls.length = 0;
  assert.equal(await createShipment(order.id, "SURAT", "Test"), null);
  const sent = calls.find((c) => c.url.endsWith("/v2/order/barcode"));
  assert.ok(sent);
  const body = sent.body as { handlerCode: string; type: string; client: { phone: string; city: string; town: string } };
  assert.equal(body.handlerCode, "SURAT");
  assert.equal(body.type, "OUTGOING");
  assert.equal(body.client.phone, "5321112233");
  assert.equal(body.client.town, "Bornova");
  assert.match(sent.headers["Idempotency-Key"], new RegExp(`^remaks-${order.id}-1$`));
  const [row] = await db.select().from(shipments).where(eq(shipments.orderId, order.id));
  assert.equal(row.barcode, "BK123");
  assert.equal(row.priceKurus, 18_000);
  assert.equal(await statusOf(order.id), "preparing");
  assert.match((await createShipment(order.id, "SURAT", "Test")) ?? "", /açık bir gönderisi/);

  // Kargo hareketi: kargoya çıkınca sipariş "Kargoda", teslimde "Teslim edildi".
  remote = { ...remote, status: "SHIPPED", shipmentInfo: { handler: { name: "Sürat Kargo", code: "SURAT" }, handlerShipmentCode: "SRT999", lastState: "Şubede" }, traces: [{ status: "Kargo kabul edildi", time: "2026-11-19T10:00:00", location: "İzmir" }] };
  assert.equal(await syncByProviderId("TST-001-AAA"), null);
  assert.equal(await statusOf(order.id), "shipped");
  const [shipped] = await db.select().from(orders).where(eq(orders.id, order.id));
  assert.equal(shipped.trackingNumber, "SRT999");
  const [synced] = await db.select().from(shipments).where(eq(shipments.orderId, order.id));
  assert.equal(synced.traces.length, 1);

  remote = { ...remote, status: "DELIVERED" };
  await syncByProviderId("TST-001-AAA");
  assert.equal(await statusOf(order.id), "delivered");

  // Teslim alınmış gönderinin barkodu iptal edilemez.
  assert.match((await cancelShipment(synced.id, "Test")) ?? "", /iptal edilemez/);
  await db.delete(shipments).where(eq(shipments.orderId, order.id));
});

test("şubeye verilmemiş barkod iptal edilir ve yeni gönderi açılabilir", async () => {
  const order = await paidOrder();
  await createShipment(order.id, "SURAT", "Test");
  const [row] = await db.select().from(shipments).where(eq(shipments.orderId, order.id));
  remote = { ...remote, status: "READY_TO_SHIP" };
  await db.update(shipments).set({ status: "READY_TO_SHIP" }).where(eq(shipments.id, row.id));
  assert.equal(await cancelShipment(row.id, "Test"), null);
  const [cancelled] = await db.select().from(shipments).where(eq(shipments.id, row.id));
  assert.ok(cancelled.cancelledAt);
  await db.delete(shipments).where(eq(shipments.orderId, order.id));
});
