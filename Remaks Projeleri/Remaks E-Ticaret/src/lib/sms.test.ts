// Ayrı test veritabanında (remaks_test) çalışır; Netgsm taklit edilir, gerçek SMS gitmez.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { eq, like } from "drizzle-orm";
import { db } from "@/db";
import { orders, smsOutbox } from "@/db/schema";
import { changeOrderStatus } from "./orders/service";
import { DEFAULT_SETTINGS, saveSiteSettings } from "./settings";
import { flushSmsOutbox, normalizeGsm } from "./sms";

const sent: { url: string; auth: string; body: { msgheader: string; messages: { msg: string; no: string }[]; iysfilter: string } }[] = [];
const realFetch = globalThis.fetch;

before(async () => {
  process.env.NETGSM_USERCODE = "8501234567";
  process.env.NETGSM_PASSWORD = "sifre";
  process.env.NETGSM_HEADER = "REMAKS";
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    sent.push({ url: String(input), auth: (init?.headers as Record<string, string>).Authorization, body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ code: "00", jobid: "17377215342605050417149344", description: "queued" }), { status: 200 });
  }) as typeof fetch;
  await saveSiteSettings({ ...DEFAULT_SETTINGS, sms: { enabled: true, shipped: true, outForDelivery: true, delivered: true } });
});

after(async () => {
  globalThis.fetch = realFetch;
  await saveSiteSettings(DEFAULT_SETTINGS);
});

test("telefon biçimi: yalnızca Türkiye cep numarası", () => {
  assert.equal(normalizeGsm("0532 111 22 33"), "5321112233");
  assert.equal(normalizeGsm("+90 (532) 111-22-33"), "5321112233");
  assert.equal(normalizeGsm("0312 111 22 33"), null);
  assert.equal(normalizeGsm("123"), null);
});

test("kargoya verilince ve teslimde birer SMS: bir kez, bilgilendirme olarak", async () => {
  const key = randomUUID();
  const [order] = await db
    .insert(orders)
    .values({ number: `TEST-${key.slice(0, 10)}`, checkoutKey: key, accessToken: key, email: "sms@ornek.test", fullName: "Sms", phone: "0532 111 22 33", city: "İzmir", district: "Bornova", addressLine: "Adres", status: "preparing", subtotalKurus: 100_00, totalKurus: 100_00, legalVersion: "test", expiresAt: new Date() })
    .returning();
  try {
    sent.length = 0;
    assert.equal(await changeOrderStatus(order.id, "shipped", { carrier: "Aras Kargo", trackingNumber: "ARS123" }), null);
    assert.equal(await changeOrderStatus(order.id, "delivered", {}), null);
    await flushSmsOutbox();
    const mine = sent.filter((call) => call.body.messages[0].msg.includes(order.number));
    assert.equal(mine.length, 2);
    assert.equal(mine[0].url, "https://api.netgsm.com.tr/sms/rest/v2/send");
    assert.equal(mine[0].body.messages[0].no, "5321112233");
    assert.equal(mine[0].body.iysfilter, "0");
    assert.equal(mine[0].body.msgheader, "REMAKS");
    assert.equal(mine[0].auth, `Basic ${Buffer.from("8501234567:sifre").toString("base64")}`);
    assert.match(mine[0].body.messages[0].msg, /ARS123/);
    const rows = await db.select().from(smsOutbox).where(like(smsOutbox.dedupeKey, `sms-%:${order.id}`));
    assert.ok(rows.every((row) => row.sentAt && row.providerId));
  } finally {
    await db.delete(smsOutbox).where(like(smsOutbox.dedupeKey, `sms-%:${order.id}`));
    await db.delete(orders).where(eq(orders.id, order.id));
  }
});
