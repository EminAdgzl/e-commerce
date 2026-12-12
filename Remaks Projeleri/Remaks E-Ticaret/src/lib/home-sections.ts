// Ana sayfa bölüm ölçümü: hangi bölüm görülüyor, hangisine tıklanıyor. Yalnızca günlük toplam tutulur.
import { desc, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { homeSectionStats } from "@/db/schema";

export const HOME_SECTIONS = {
  vitrin: "Üst vitrin (oda ve ürünler)",
  "ust-kutular": "Puan, banner ve bilgi kutuları",
  serit: "Kategori şeridi",
  kategoriler: "Kategoriler",
  indirim: "İndirimdekiler",
  duvar: "Duvar kurucu",
  "cok-satan": "Çok satanlar",
  kartela: "Renk kartelası",
  stokta: "Hemen kargoda",
  kutu: "Kutu açılışı (kurulum)",
  bannerlar: "Orta bannerlar",
  yeni: "Yeni gelenler",
  odalar: "Remi'nin odaları",
  bosluk: "Ölçüne ve bütçene göre",
  yorumlar: "Alanlar ne diyor",
  bulucu: "Bana uygununu bul",
} as const;
export type HomeSectionId = keyof typeof HOME_SECTIONS;
export const isHomeSection = (value: unknown): value is HomeSectionId => typeof value === "string" && value in HOME_SECTIONS;

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

export async function recordSectionEvents(events: { section: HomeSectionId; kind: "view" | "click" }[]) {
  const day = today();
  const totals = new Map<HomeSectionId, { views: number; clicks: number }>();
  for (const event of events) {
    const row = totals.get(event.section) ?? { views: 0, clicks: 0 };
    if (event.kind === "view") row.views += 1;
    else row.clicks += 1;
    totals.set(event.section, row);
  }
  for (const [section, row] of totals) {
    await db
      .insert(homeSectionStats)
      .values({ day, section, views: row.views, clicks: row.clicks })
      .onConflictDoUpdate({
        target: [homeSectionStats.day, homeSectionStats.section],
        set: { views: sql`${homeSectionStats.views} + ${row.views}`, clicks: sql`${homeSectionStats.clicks} + ${row.clicks}` },
      });
  }
}

/** Son N günün bölüm bölüm toplamı; tıklama oranına göre sıralı. */
export async function sectionReport(days = 30) {
  const since = new Date(Date.now() - days * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  const rows = await db
    .select({ section: homeSectionStats.section, views: sql<number>`sum(${homeSectionStats.views})::int`, clicks: sql<number>`sum(${homeSectionStats.clicks})::int` })
    .from(homeSectionStats)
    .where(gte(homeSectionStats.day, since))
    .groupBy(homeSectionStats.section)
    .orderBy(desc(sql`sum(${homeSectionStats.clicks})::float / greatest(sum(${homeSectionStats.views}), 1)`));
  return rows
    .filter((row) => isHomeSection(row.section))
    .map((row) => ({ ...row, label: HOME_SECTIONS[row.section as HomeSectionId], rate: row.views ? row.clicks / row.views : 0 }));
}
