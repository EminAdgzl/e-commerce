// Gerçek veritabanı ve yerel sahte SMTP sunucusuyla çalışır.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:net";
import { before, beforeEach, test } from "node:test";
import { eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { emailOutbox } from "@/db/schema";
import { flushEmailOutbox, queueEmail } from "./mail";

const REFUSED = "red@ornek.test";
const received: { to: string; data: string }[] = [];
let server: Server;

before(async () => {
  server = createServer((socket) => {
    let to = "";
    let inData = false;
    let data = "";
    socket.setEncoding("utf8");
    socket.write("220 sahte ESMTP\r\n");
    socket.on("data", (chunk: string) => {
      if (inData) {
        data += chunk;
        if (data.endsWith("\r\n.\r\n")) {
          inData = false;
          received.push({ to, data });
          data = "";
          socket.write("250 tamam\r\n");
        }
        return;
      }
      for (const line of chunk.split("\r\n").filter(Boolean)) {
        const command = line.toUpperCase();
        if (command.startsWith("EHLO") || command.startsWith("HELO") || command.startsWith("MAIL") || command.startsWith("RSET")) socket.write("250 tamam\r\n");
        else if (command.startsWith("RCPT")) {
          to = line.match(/<(.+)>/)?.[1] ?? "";
          socket.write(to === REFUSED ? "550 alici yok\r\n" : "250 tamam\r\n");
        } else if (command === "DATA") {
          inData = true;
          socket.write("354 devam\r\n");
        } else if (command === "QUIT") socket.end("221 gule gule\r\n");
        else socket.write("250 tamam\r\n");
      }
    });
    socket.on("error", () => undefined);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  process.env.SMTP_URL = `smtp://127.0.0.1:${port}`;
  process.env.MAIL_FROM = "Remaks <siparis@ornek.test>";
});

beforeEach(async () => {
  received.length = 0;
  // Önceki testlerden kalan postalar bu sunucuya gitmesin.
  await db.update(emailOutbox).set({ sentAt: new Date() }).where(isNull(emailOutbox.sentAt));
});

const rowOf = async (key: string) => (await db.select().from(emailOutbox).where(eq(emailOutbox.dedupeKey, key)))[0];

test("e-posta SMTP ile gerçekten gider, Türkçe konu bozulmaz, tekrar gönderilmez", async () => {
  const key = `test-${randomUUID()}`;
  await queueEmail(db, key, "musteri@ornek.test", "Siparişin alındı", "Teşekkürler");
  await flushEmailOutbox();
  await flushEmailOutbox();
  assert.equal(received.length, 1);
  assert.equal(received[0].to, "musteri@ornek.test");
  assert.match(received[0].data, /From: Remaks <siparis@ornek\.test>/);
  assert.match(received[0].data, /Subject: =\?UTF-8\?/);
  assert.ok((await rowOf(key)).sentAt);
});

test("aynı anda boşaltılan kuyruk postayı iki kez atmaz", async () => {
  const keys = Array.from({ length: 5 }, () => `test-${randomUUID()}`);
  for (const key of keys) await queueEmail(db, key, `${key}@ornek.test`, "Konu", "Metin");
  await Promise.all([flushEmailOutbox(), flushEmailOutbox(), flushEmailOutbox()]);
  assert.equal(received.length, 5);
  assert.equal(new Set(received.map((mail) => mail.to)).size, 5);
});

test("alıcısı reddedilen posta diğerlerini tıkamaz, sınırdan sonra denenmez", async () => {
  const bad = `test-${randomUUID()}`;
  const good = `test-${randomUUID()}`;
  await queueEmail(db, bad, REFUSED, "Konu", "Metin");
  await queueEmail(db, good, "iyi@ornek.test", "Konu", "Metin");

  await flushEmailOutbox();
  const row = await rowOf(bad);
  assert.equal(row.sentAt, null);
  assert.equal(row.attempts, 1);
  assert.deepEqual(received.map((mail) => mail.to), ["iyi@ornek.test"]);

  for (let i = 0; i < 6; i++) await flushEmailOutbox();
  assert.equal((await rowOf(bad)).attempts, 5);
});

test("servis kapalıyken posta kaybolmaz ve deneme hakkı yanmaz", async () => {
  const key = `test-${randomUUID()}`;
  await queueEmail(db, key, "bekler@ornek.test", "Konu", "Metin");
  const url = process.env.SMTP_URL;
  process.env.SMTP_URL = "smtp://127.0.0.1:1";
  try {
    await flushEmailOutbox();
  } finally {
    process.env.SMTP_URL = url;
  }
  const row = await rowOf(key);
  assert.equal(row.sentAt, null);
  assert.equal(row.attempts, 0);
  await flushEmailOutbox();
  assert.deepEqual(received.map((mail) => mail.to), ["bekler@ornek.test"]);
});
