import { randomBytes } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { products, variants, wholesaleRequests, type WholesaleQuote, type WholesaleRequestLine } from "@/db/schema";
import { notifyAdmins, logAudit } from "@/lib/activity";
import { queueEmail } from "@/lib/mail";
import { formatTry } from "@/lib/money";
import { QTY_LIMIT } from "@/lib/quantity";
import { siteUrl } from "@/lib/site-url";
import { quoteExpired, quoteTotals, WHOLESALE_MIN, wholesaleNumber, type WholesaleStatus } from "@/lib/wholesale";

export const requestSchema = z.object({
  company: z.string().trim().min(2, "Firma adını yaz.").max(160),
  contactName: z.string().trim().min(2, "Ad soyad yaz.").max(120),
  email: z.string().trim().toLowerCase().email("Geçerli bir e-posta gir.").max(200),
  phone: z.string().trim().regex(/^[+\d][\d\s()-]{9,19}$/, "Geçerli bir telefon gir. Örnek: 0532 123 45 67"),
  city: z.string().trim().max(80),
  taxInfo: z.string().trim().max(160),
  note: z.string().trim().max(2000),
  items: z
    .array(
      z.object({
        productId: z.number().int().positive().max(2_147_483_647).nullable(),
        name: z.string().trim().min(2, "Ürün adını yaz.").max(200),
        quantity: z.number().int().min(1, "Adet en az 1 olmalı.").max(QTY_LIMIT),
        color: z.string().trim().max(80),
      }),
    )
    .min(1, "En az bir ürün ekle.")
    .max(40, "Bir talepte en fazla 40 satır olabilir.")
    .refine((items) => items.reduce((sum, item) => sum + item.quantity, 0) >= WHOLESALE_MIN, `Toptan alım toplam ${WHOLESALE_MIN} adetten başlar.`),
});

export type WholesaleRequestInput = z.infer<typeof requestSchema>;

/** Talebi kaydeder, panele bildirim düşer, müşteriye "aldık" e-postası kuyruğa girer. */
export async function createWholesaleRequest(input: WholesaleRequestInput, customerId: number | null) {
  // Katalogdan seçilen ürünlerin adı veritabanından alınır: istemcinin yazdığı ada güvenilmez.
  const ids = [...new Set(input.items.map((item) => item.productId).filter((id): id is number => id !== null))];
  const known = ids.length
    ? await db.select({ id: products.id, name: products.name }).from(products).where(and(inArray(products.id, ids), eq(products.status, "active")))
    : [];
  const nameOf = new Map(known.map((row) => [row.id, row.name]));
  const items: WholesaleRequestLine[] = input.items.map((item) => {
    const name = item.productId !== null ? nameOf.get(item.productId) : undefined;
    return { productId: name ? item.productId : null, name: name ?? item.name, quantity: item.quantity, color: item.color };
  });

  const token = randomBytes(24).toString("base64url");
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(wholesaleRequests)
      .values({ token, company: input.company, contactName: input.contactName, email: input.email, phone: input.phone, city: input.city, taxInfo: input.taxInfo, note: input.note, items, customerId })
      .returning({ id: wholesaleRequests.id });
    const number = wholesaleNumber(row.id);
    const total = items.reduce((sum, item) => sum + item.quantity, 0);
    await notifyAdmins(tx, "wholesale", `Toptan talep ${number}: ${input.company}, ${items.length} ürün / ${total} adet`, `/admin/toptan/${row.id}`);
    await queueEmail(
      tx,
      `wholesale-received:${row.id}`,
      input.email,
      `Toptan talebini aldık: ${number}`,
      [
        `Merhaba ${input.contactName},`,
        "",
        `${input.company} adına gönderdiğin toptan fiyat talebi bize ulaştı (${number}).`,
        ...items.map((item) => `- ${item.name}${item.color ? ` (${item.color})` : ""}: ${item.quantity} adet`),
        "",
        "Fiyat teklifini en geç 1 iş günü içinde hazırlayıp bu adrese göndereceğiz.",
        `Talebini buradan takip edebilirsin: ${siteUrl()}/toptan/teklif/${token}`,
        customerId ? `Tüm toptan taleplerin: ${siteUrl()}/hesabim/toptan` : "",
      ]
        // Paragraf aralarındaki boş satırlar kalır; yalnızca sondaki boş satır (misafir talebi) atılır.
        .filter((line, index, all) => line !== "" || index < all.length - 1)
        .join("\n"),
    );
    return { id: row.id, number, token };
  });
}

export async function wholesaleByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [row] = await db.select().from(wholesaleRequests).where(eq(wholesaleRequests.token, token)).limit(1);
  return row ?? null;
}

/** Talepteki ürünlerin bugünkü site fiyatı (en ucuz renk): teklif hazırlarken liste fiyatı olarak önerilir. */
export async function listPricesOf(productIds: number[]) {
  if (!productIds.length) return new Map<number, number>();
  const rows = await db
    .select({ productId: variants.productId, price: sql<number>`min(${variants.priceKurus})::int` })
    .from(variants)
    .where(inArray(variants.productId, productIds))
    .groupBy(variants.productId);
  return new Map(rows.map((row) => [row.productId, row.price]));
}

export const quoteSchema = z.object({
  lines: z
    .array(
      z.object({
        productId: z.number().int().positive().nullable(),
        name: z.string().trim().min(1).max(200),
        color: z.string().trim().max(80),
        quantity: z.number().int().min(1).max(QTY_LIMIT),
        unitPriceKurus: z.number().int().min(1, "Her satıra birim fiyat yaz.").max(2_000_000_000),
        listPriceKurus: z.number().int().min(0).max(2_000_000_000).nullable(),
      }),
    )
    .min(1, "Teklifte en az bir satır olmalı.")
    .max(60),
  shippingKurus: z.number().int().min(0).max(2_000_000_000),
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Geçerlilik tarihini seç."),
  message: z.string().trim().max(3000),
  paymentTerms: z.string().trim().max(300),
  deliveryDays: z.number().int().min(0).max(365),
});

/** Teklifi kaydedip müşteriye gönderir. Teklif yeniden gönderilebilir (düzeltme); her gönderim ayrı e-postadır. */
export async function sendWholesaleQuote(id: number, quote: WholesaleQuote, actor: string) {
  if (quoteExpired(quote.validUntil)) return "Geçerlilik tarihi bugünden önce olamaz.";
  const [row] = await db.select().from(wholesaleRequests).where(eq(wholesaleRequests.id, id)).limit(1);
  if (!row) return "Talep bulunamadı.";
  const totals = quoteTotals(quote);
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(wholesaleRequests)
      .set({ quote, status: "quoted", quotedAt: now, quotedBy: actor, respondedAt: null, updatedAt: now })
      .where(eq(wholesaleRequests.id, id));
    await logAudit(tx, actor, "wholesale", id, `Teklif gönderildi: ${formatTry(totals.totalKurus)}`);
    await queueEmail(
      tx,
      `wholesale-quote:${id}:${now.getTime()}`,
      row.email,
      `Toptan fiyat teklifin hazır: ${wholesaleNumber(id)}`,
      [
        `Merhaba ${row.contactName},`,
        "",
        `${row.company} için hazırladığımız toptan fiyat teklifi: ${formatTry(totals.totalKurus)} (KDV dahil, ${totals.quantity} adet).`,
        totals.savingKurus > 0 ? `Site fiyatına göre kazancın: ${formatTry(totals.savingKurus)}.` : "",
        `Teklif ${quote.validUntil.split("-").reverse().join(".")} tarihine kadar geçerli.`,
        "",
        `Teklifin ayrıntısı ve onay düğmesi: ${siteUrl()}/toptan/teklif/${row.token}`,
        row.customerId ? `Tüm toptan tekliflerin: ${siteUrl()}/hesabim/toptan` : "",
      ]
        .filter((line, index, all) => line !== "" || all[index - 1] !== "")
        .join("\n"),
    );
  });
  return null;
}

export async function setWholesaleStatus(id: number, status: WholesaleStatus, actor: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.update(wholesaleRequests).set({ status, updatedAt: new Date() }).where(eq(wholesaleRequests.id, id)).returning();
    await logAudit(tx, actor, "wholesale", id, `Durum: ${status}`);
    // Satış kesinleşince müşteriye bir kez haber verilir.
    if (row && status === "won") {
      await queueEmail(
        tx,
        `wholesale-won:${id}`,
        row.email,
        `Toptan siparişin onaylandı: ${wholesaleNumber(id)}`,
        [
          `Merhaba ${row.contactName},`,
          "",
          `${row.company} için toptan siparişini onayladık ve hazırlığa aldık (${wholesaleNumber(id)}).`,
          row.quote ? `Teslim süresi: ${row.quote.deliveryDays > 0 ? `${row.quote.deliveryDays} iş günü` : "stoktan hemen"}.` : "",
          "Sevkiyat tarihini ve takip bilgisini ayrıca ileteceğiz.",
          "",
          `Teklif: ${siteUrl()}/toptan/teklif/${row.token}`,
        ]
          .filter((line, index, all) => line !== "" || all[index - 1] !== "")
          .join("\n"),
      );
    }
  });
}

/** Müşteri teklifi bağlantıdan onaylar. Yalnızca gönderilmiş ve süresi geçmemiş teklif onaylanır. */
export async function acceptWholesaleQuote(token: string) {
  const row = await wholesaleByToken(token);
  if (!row || !row.quote) return "Teklif bulunamadı.";
  if (row.status !== "quoted") return row.status === "accepted" || row.status === "won" ? null : "Bu teklif artık onaylanamaz.";
  if (quoteExpired(row.quote.validUntil)) return "Teklifin süresi dolmuş. Yeni teklif için bize yaz.";
  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(wholesaleRequests)
      .set({ status: "accepted", respondedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(wholesaleRequests.id, row.id), eq(wholesaleRequests.status, "quoted")))
      .returning({ id: wholesaleRequests.id });
    if (!updated) return;
    await notifyAdmins(tx, "wholesale", `${row.company} toptan teklifi onayladı (${wholesaleNumber(row.id)}). Ödeme ve sevkiyat için ara.`, `/admin/toptan/${row.id}`);
    const totals = quoteTotals(row.quote!);
    await queueEmail(
      tx,
      `wholesale-accepted:${row.id}`,
      row.email,
      `Teklif onayın bize ulaştı: ${wholesaleNumber(row.id)}`,
      [
        `Merhaba ${row.contactName},`,
        "",
        `${formatTry(totals.totalKurus)} tutarındaki toptan teklifi onayladın, teşekkürler.`,
        "Ödeme ve sevkiyat planı için en kısa sürede seni arayacağız.",
        "",
        `Teklif: ${siteUrl()}/toptan/teklif/${row.token}`,
      ].join("\n"),
    );
  });
  return null;
}
