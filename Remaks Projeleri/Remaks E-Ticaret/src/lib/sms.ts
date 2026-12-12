// SMS bildirimleri: Netgsm REST v2 (https://www.netgsm.com.tr/dokuman/#sms-gonderimi).
// Kimlik bilgileri yalnızca .env.local'dan okunur: NETGSM_USERCODE (abone no), NETGSM_PASSWORD (API alt kullanıcı
// şifresi), NETGSM_HEADER (onaylı mesaj başlığı). Bilgilendirme mesajıdır: iysfilter "0" (İYS kontrolü yapılmaz).
import { and, asc, eq, isNull, lt } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { smsOutbox } from "@/db/schema";

type Tx = Pick<NodePgDatabase<typeof schema>, "insert">;

const ENDPOINT = "https://api.netgsm.com.tr/sms/rest/v2/send";
const MAX_ATTEMPTS = 5;

const ERRORS: Record<string, string> = {
  "20": "Mesaj metni hatalı ya da çok uzun",
  "30": "Netgsm kullanıcı adı/şifre geçersiz, API izni yok ya da IP kısıtlı",
  "40": "Mesaj başlığı (gönderici adı) Netgsm'de tanımlı değil",
  "50": "Hesap İYS kontrollü gönderim yapamıyor",
  "51": "İYS marka bilgisi tanımlı değil",
  "70": "Eksik veya hatalı parametre",
  "80": "Gönderim sınırı aşıldı",
  "85": "Aynı numaraya kısa sürede çok fazla mesaj",
};

export function smsConfigured() {
  return Boolean(process.env.NETGSM_USERCODE && process.env.NETGSM_PASSWORD && process.env.NETGSM_HEADER);
}

/** Türkiye cep numarası 5XXXXXXXXX biçimine getirilir; değilse null (yurtdışı/sabit hat gönderilmez). */
export function normalizeGsm(raw: string) {
  const digits = raw.replace(/\D/g, "");
  const local = digits.startsWith("90") && digits.length === 12 ? digits.slice(2) : digits.startsWith("0") && digits.length === 11 ? digits.slice(1) : digits;
  return /^5\d{9}$/.test(local) ? local : null;
}

/** SMS'i işlemin içinde kuyruğa yazar (işlem geri alınırsa SMS de gitmez). Aynı olay için bir kez. */
export async function queueSms(tx: Tx, dedupeKey: string, phone: string, message: string) {
  const gsm = normalizeGsm(phone);
  if (!gsm) return false;
  const inserted = await tx.insert(smsOutbox).values({ dedupeKey, phone: gsm, message: message.slice(0, 600) }).onConflictDoNothing({ target: smsOutbox.dedupeKey }).returning({ id: smsOutbox.id });
  return inserted.length > 0;
}

async function send(phone: string, message: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const auth = Buffer.from(`${process.env.NETGSM_USERCODE}:${process.env.NETGSM_PASSWORD}`).toString("base64");
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: JSON.stringify({ msgheader: process.env.NETGSM_HEADER, messages: [{ msg: message, no: phone }], encoding: "TR", iysfilter: "0", appname: "Remaks" }),
    signal: AbortSignal.timeout(20_000),
  });
  const text = (await response.text()).trim();
  // Cevap JSON ({ code, jobid }) ya da eski biçimde "00 <jobid>" olabilir.
  let code = "";
  let jobId = "";
  try {
    const json = JSON.parse(text) as { code?: string | number; jobid?: string | number };
    code = String(json.code ?? "");
    jobId = String(json.jobid ?? "");
  } catch {
    [code = "", jobId = ""] = text.split(/\s+/);
  }
  if (response.ok && ["00", "01", "02"].includes(code)) return { ok: true, id: jobId || code };
  return { ok: false, error: ERRORS[code] ?? `Netgsm cevabı: ${text.slice(0, 120) || response.status}` };
}

/** Kuyruktaki SMS'leri gönderir. Netgsm bağlı değilse bekletir (bilgiler girilince gider). */
export async function flushSmsOutbox(limit = 50) {
  if (!smsConfigured()) return "bağlı değil";
  const rows = await db
    .select()
    .from(smsOutbox)
    .where(and(isNull(smsOutbox.sentAt), lt(smsOutbox.attempts, MAX_ATTEMPTS)))
    .orderBy(asc(smsOutbox.id))
    .limit(limit);
  let sent = 0;
  for (const row of rows) {
    try {
      const result = await send(row.phone, row.message);
      if (result.ok) {
        await db.update(smsOutbox).set({ sentAt: new Date(), providerId: result.id, attempts: row.attempts + 1, lastError: null }).where(eq(smsOutbox.id, row.id));
        sent += 1;
      } else {
        await db.update(smsOutbox).set({ attempts: row.attempts + 1, lastError: result.error }).where(eq(smsOutbox.id, row.id));
        console.error(`[sms] gönderilemedi, id=${row.id}: ${result.error}`);
      }
    } catch (error) {
      await db.update(smsOutbox).set({ attempts: row.attempts + 1, lastError: error instanceof Error ? error.message.slice(0, 200) : "bağlantı hatası" }).where(eq(smsOutbox.id, row.id));
    }
  }
  return `${sent}/${rows.length}`;
}
