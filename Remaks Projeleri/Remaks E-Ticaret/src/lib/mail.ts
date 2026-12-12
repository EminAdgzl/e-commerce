import { and, asc, eq, isNull, lt, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import nodemailer from "nodemailer";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { emailOutbox } from "@/db/schema";

type Tx = Pick<NodePgDatabase<typeof schema>, "insert">;
const MAX_ATTEMPTS = 5;
// Kuyruk sipariş akışının ardından boşaltılır: yavaş servis müşteriyi bekletmesin.
const TIMEOUT_MS = 5000;

/** İşlemin içinde çağrılır: e-posta ancak işlem başarılıysa kuyrukta kalır. */
export async function queueEmail(tx: Tx, dedupeKey: string, to: string, subject: string, body: string) {
  await tx
    .insert(emailOutbox)
    .values({ dedupeKey, toAddress: to, subject, body })
    .onConflictDoNothing({ target: emailOutbox.dedupeKey });
}

function createTransport(url: string) {
  return nodemailer.createTransport({ url, connectionTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS, socketTimeout: TIMEOUT_MS });
}

let cached: { url: string; transport: ReturnType<typeof createTransport> } | null = null;

function transport(url: string) {
  if (cached?.url !== url) cached = { url, transport: createTransport(url) };
  return cached.transport;
}

/** SMTP_URL tanımlıysa gerçekten gönderir; geliştirmede tanımlı değilse günlüğe yazar. */
async function deliver(to: string, subject: string, body: string) {
  const url = process.env.SMTP_URL;
  if (!url) {
    console.log(`[e-posta] Kime: ${to}\nKonu: ${subject}\n${body}\n`);
    return;
  }
  await transport(url).sendMail({ from: process.env.MAIL_FROM, to, subject, text: body });
}

/**
 * Kuyruğu boşaltır. Hata verirse sipariş akışını bozmaz, kalanlar sonraki çağrıda denenir.
 * Her e-posta göndermeden önce üstlenilir: aynı anda çalışan iki çağrı aynı postayı iki kez atmaz.
 */
export async function flushEmailOutbox() {
  // Yayında ayar eksikse kuyruk bekler: e-postalar günlüğe yazılıp kaybolmasın.
  if (process.env.NODE_ENV === "production" && !process.env.SMTP_URL) {
    console.error("[e-posta] SMTP_URL tanımlı değil, e-postalar kuyrukta bekliyor");
    return;
  }
  try {
    const pending = await db
      .select()
      .from(emailOutbox)
      .where(and(isNull(emailOutbox.sentAt), lt(emailOutbox.attempts, MAX_ATTEMPTS)))
      .orderBy(asc(emailOutbox.id))
      .limit(20);
    for (const mail of pending) {
      const claimed = await db
        .update(emailOutbox)
        .set({ sentAt: new Date() })
        .where(and(eq(emailOutbox.id, mail.id), isNull(emailOutbox.sentAt)))
        .returning({ id: emailOutbox.id });
      if (claimed.length === 0) continue;
      try {
        await deliver(mail.toAddress, mail.subject, mail.body);
      } catch (error) {
        console.error(`[e-posta] gönderilemedi, id=${mail.id}`, error);
        // Alıcı reddedildiyse sorun bu postadadır: deneme sayılır, diğerleri gider.
        if ((error as { code?: string }).code === "EENVELOPE") {
          await db.update(emailOutbox).set({ sentAt: null, attempts: sql`${emailOutbox.attempts} + 1` }).where(eq(emailOutbox.id, mail.id));
          continue;
        }
        // Servis kapalı veya şifre yanlışsa posta suçlu değil: hakkı yanmaz, kalanı sonraki çağrı dener.
        await db.update(emailOutbox).set({ sentAt: null }).where(eq(emailOutbox.id, mail.id));
        return;
      }
    }
  } catch (error) {
    console.error("[e-posta] kuyruk işlenemedi", error);
  }
}
