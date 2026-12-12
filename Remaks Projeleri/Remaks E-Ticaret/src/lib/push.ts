// Uygulama bildirimleri (Web Push, RFC 8030 + VAPID RFC 8292). Bildirim içeriği şifrelenip gönderilmez:
// tarayıcıya boş bir "yeni bildirim var" sinyali gider, uygulamanın arka plan betiği (sw.js) içeriği
// /api/bildirim/bekleyen adresinden kendisi çeker. Böylece şifreleme kütüphanesi gerekmez.
import { createPrivateKey, sign } from "node:crypto";
import { and, asc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { pushCampaigns, pushMessages, pushSubscriptions } from "@/db/schema";
import { siteUrl } from "@/lib/site-url";

type Tx = Pick<NodePgDatabase<typeof schema>, "insert" | "select">;
const MAX_ATTEMPTS = 5;

export function pushPublicKey() {
  return process.env.VAPID_PUBLIC_KEY ?? "";
}

export function pushConfigured() {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

/** Bildirim adresleri yalnızca bilinen push servislerine gider (sunucudan rastgele adrese istek atılmasın). */
const PUSH_HOSTS = [/\.googleapis\.com$/, /\.mozilla\.com$/, /\.mozaws\.net$/, /\.notify\.windows\.com$/, /\.push\.apple\.com$/];
export function validEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && endpoint.length <= 1000 && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

function vapidKey() {
  const pub = Buffer.from(process.env.VAPID_PUBLIC_KEY ?? "", "base64url");
  return createPrivateKey({
    key: { kty: "EC", crv: "P-256", d: process.env.VAPID_PRIVATE_KEY ?? "", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33, 65).toString("base64url") },
    format: "jwk",
  });
}

/** VAPID imzası: push servisinin kökü için 12 saat geçerli ES256 JWT. */
export function vapidAuthorization(endpoint: string) {
  const audience = new URL(endpoint).origin;
  const subject = process.env.VAPID_SUBJECT || siteUrl();
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({ typ: "JWT", alg: "ES256" })}.${encode({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })}`;
  const signature = sign("sha256", Buffer.from(unsigned), { key: vapidKey(), dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `vapid t=${unsigned}.${signature}, k=${pushPublicKey()}`;
}

/** Müşterinin bütün cihazlarına bildirim kuyruğa yazar (işlemin içinde). Aynı olay bir kez. */
export async function queuePush(tx: Tx, customerId: number, dedupeKey: string, title: string, body: string, url: string) {
  const subs = await tx.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.customerId, customerId));
  if (!subs.length) return 0;
  await tx
    .insert(pushMessages)
    .values(subs.map((sub) => ({ subscriptionId: sub.id, dedupeKey: `${dedupeKey}:${sub.id}`, title: title.slice(0, 80), body: body.slice(0, 200), url })))
    .onConflictDoNothing({ target: pushMessages.dedupeKey });
  return subs.length;
}

/** Panelden toplu bildirim: bütün abonelere (ya da yalnızca üyelere). */
export async function broadcastPush(input: { title: string; body: string; url: string; membersOnly: boolean; actor: string }) {
  return db.transaction(async (tx) => {
    const [campaign] = await tx.insert(pushCampaigns).values({ title: input.title, body: input.body, url: input.url, createdBy: input.actor }).returning({ id: pushCampaigns.id });
    const subs = await tx
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(input.membersOnly ? sql`${pushSubscriptions.customerId} is not null` : undefined);
    for (let i = 0; i < subs.length; i += 500) {
      await tx
        .insert(pushMessages)
        .values(subs.slice(i, i + 500).map((sub) => ({ subscriptionId: sub.id, dedupeKey: `campaign:${campaign.id}:${sub.id}`, title: input.title, body: input.body, url: input.url })))
        .onConflictDoNothing({ target: pushMessages.dedupeKey });
    }
    await tx.update(pushCampaigns).set({ recipients: subs.length }).where(eq(pushCampaigns.id, campaign.id));
    return subs.length;
  });
}

async function signal(endpoint: string) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { TTL: String(3 * 24 * 3600), Urgency: "normal", Authorization: vapidAuthorization(endpoint), "Content-Length": "0" },
    signal: AbortSignal.timeout(10_000),
  });
  return response.status;
}

/** Bekleyen bildirimler için cihazlara sinyal gönderir. Cihazı kaldırılmış abonelik silinir. */
export async function flushPush(limit = 200) {
  if (!pushConfigured()) return "bağlı değil";
  const pending = await db
    .select({ subscriptionId: pushMessages.subscriptionId, endpoint: pushSubscriptions.endpoint, attempts: sql<number>`max(${pushMessages.attempts})::int` })
    .from(pushMessages)
    .innerJoin(pushSubscriptions, eq(pushSubscriptions.id, pushMessages.subscriptionId))
    .where(and(isNull(pushMessages.signaledAt), lt(pushMessages.attempts, MAX_ATTEMPTS)))
    .groupBy(pushMessages.subscriptionId, pushSubscriptions.endpoint)
    .limit(limit);
  let sent = 0;
  for (const row of pending) {
    const mine = and(eq(pushMessages.subscriptionId, row.subscriptionId), isNull(pushMessages.signaledAt));
    try {
      const status = await signal(row.endpoint);
      if (status === 404 || status === 410) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, row.subscriptionId));
        continue;
      }
      if (status >= 200 && status < 300) {
        await db.update(pushMessages).set({ signaledAt: new Date() }).where(mine);
        sent += 1;
      } else {
        await db.update(pushMessages).set({ attempts: sql`${pushMessages.attempts} + 1` }).where(mine);
        console.error(`[bildirim] gönderilemedi, abonelik=${row.subscriptionId}, durum=${status}`);
      }
    } catch {
      await db.update(pushMessages).set({ attempts: sql`${pushMessages.attempts} + 1` }).where(mine);
    }
  }
  return `${sent}/${pending.length}`;
}

/** Cihaz sinyali alınca çağırır: okunmamış son bildirimler (en fazla 3) ve okundu işareti. */
export async function takePendingFor(endpoint: string) {
  const [sub] = await db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).limit(1);
  if (!sub) return [];
  const rows = await db
    .select({ id: pushMessages.id, title: pushMessages.title, body: pushMessages.body, url: pushMessages.url })
    .from(pushMessages)
    .where(and(eq(pushMessages.subscriptionId, sub.id), isNull(pushMessages.fetchedAt), gt(pushMessages.createdAt, new Date(Date.now() - 3 * 24 * 3600_000))))
    .orderBy(asc(pushMessages.id))
    .limit(3);
  if (rows.length) await db.update(pushMessages).set({ fetchedAt: new Date() }).where(inArray(pushMessages.id, rows.map((row) => row.id)));
  await db.update(pushSubscriptions).set({ lastSeenAt: new Date() }).where(eq(pushSubscriptions.id, sub.id));
  return rows;
}

export async function saveSubscription(endpoint: string, customerId: number | null) {
  await db
    .insert(pushSubscriptions)
    .values({ endpoint, customerId })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { lastSeenAt: new Date(), ...(customerId ? { customerId } : {}) } });
}

export async function removeSubscription(endpoint: string) {
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
}

export async function pushStats() {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int`, members: sql<number>`count(${pushSubscriptions.customerId})::int` })
    .from(pushSubscriptions);
  return row;
}
