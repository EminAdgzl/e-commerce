import { asc, desc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { QuestionRow, ReviewRow } from "@/components/admin/content-moderation";
import { db } from "@/db";
import { productQuestions, productReviews, products } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "Soru ve yorum" };

const PER_PAGE = 30;
const when = (date: Date) => date.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" });

const QUESTION_TABS = [
  { key: "pending", label: "Cevap bekleyen sorular" },
  { key: "answered", label: "Cevaplanan sorular" },
  { key: "rejected", label: "Yayınlanmayan sorular" },
] as const;
const REVIEW_TABS = [
  { key: "pending", label: "Onay bekleyen yorumlar" },
  { key: "approved", label: "Yayındaki yorumlar" },
  { key: "rejected", label: "Reddedilen yorumlar" },
] as const;

export default async function ContentPage({ searchParams }: { searchParams: Promise<{ sekme?: string; durum?: string }> }) {
  await requireAdmin("content");
  const params = await searchParams;
  const isReview = params.sekme === "yorum";

  const [questionCounts, reviewCounts] = await Promise.all([
    db.select({ status: productQuestions.status, n: sql<number>`count(*)::int` }).from(productQuestions).groupBy(productQuestions.status),
    db.select({ status: productReviews.status, n: sql<number>`count(*)::int` }).from(productReviews).groupBy(productReviews.status),
  ]);
  const counts = new Map(isReview ? reviewCounts.map((row) => [row.status as string, row.n]) : questionCounts.map((row) => [row.status as string, row.n]));
  const tabs = isReview ? REVIEW_TABS : QUESTION_TABS;
  const status = tabs.find((tab) => tab.key === params.durum)?.key ?? "pending";

  const questions = isReview
    ? []
    : await db
        .select({ row: productQuestions, name: products.name, slug: products.slug })
        .from(productQuestions)
        .innerJoin(products, eq(products.id, productQuestions.productId))
        .where(eq(productQuestions.status, status as (typeof QUESTION_TABS)[number]["key"]))
        .orderBy(status === "pending" ? asc(productQuestions.createdAt) : desc(productQuestions.createdAt))
        .limit(PER_PAGE);
  const reviews = isReview
    ? await db
        .select({ row: productReviews, name: products.name, slug: products.slug })
        .from(productReviews)
        .innerJoin(products, eq(products.id, productReviews.productId))
        .where(eq(productReviews.status, status as (typeof REVIEW_TABS)[number]["key"]))
        .orderBy(status === "pending" ? asc(productReviews.createdAt) : desc(productReviews.createdAt))
        .limit(PER_PAGE)
    : [];

  const pendingOf = (rows: { status: string; n: number }[]) => rows.find((row) => row.status === "pending")?.n ?? 0;

  return (
    <>
      <h1 className="font-display text-3xl font-semibold">Soru ve yorum</h1>
      <div className="mt-3 flex gap-2">
        <Link href="/admin/soru-yorum" aria-current={!isReview ? "page" : undefined} className={`btn ${!isReview ? "btn-primary" : "btn-ghost"}`}>
          Sorular <span className="price">({pendingOf(questionCounts)})</span>
        </Link>
        <Link href="/admin/soru-yorum?sekme=yorum" aria-current={isReview ? "page" : undefined} className={`btn ${isReview ? "btn-primary" : "btn-ghost"}`}>
          Yorumlar <span className="price">({pendingOf(reviewCounts)})</span>
        </Link>
      </div>

      <nav aria-label="Duruma göre" className="mt-3 flex overflow-x-auto rounded-t-[20px] border border-b-0 border-line bg-white [scrollbar-width:none]">
        {tabs.map((tab) => (
          <Link
            key={tab.key}
            href={`/admin/soru-yorum?${isReview ? "sekme=yorum&" : ""}durum=${tab.key}`}
            aria-current={tab.key === status ? "page" : undefined}
            className={`shrink-0 border-b-2 px-4 py-2.5 text-center text-sm ${tab.key === status ? "border-accent font-medium text-accent" : "border-transparent hover:bg-paper"}`}
          >
            {tab.label}
            <span className="price block text-[13px] text-muted">{counts.get(tab.key) ?? 0}</span>
          </Link>
        ))}
      </nav>

      <ul className="divide-y divide-line rounded-b-[20px] border border-line bg-white">
        {questions.map(({ row, name, slug }) => (
          <li key={row.id} className="grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="text-[15px]">
              <Link href={`/urun/${slug}#sorular`} target="_blank" className="font-medium hover:underline">{name}</Link>
              <p className="text-[13px] text-muted">{row.authorName}, {when(row.createdAt)}</p>
              <p className="mt-2 whitespace-pre-line">{row.question}</p>
            </div>
            <QuestionRow id={row.id} status={row.status} initialAnswer={row.answer} />
          </li>
        ))}
        {reviews.map(({ row, name, slug }) => (
          <li key={row.id} className="grid gap-4 p-4 md:grid-cols-[260px_minmax(0,1fr)]">
            <div className="text-[15px]">
              <Link href={`/urun/${slug}#yorumlar`} target="_blank" className="font-medium hover:underline">{name}</Link>
              <p className="text-[13px] text-muted">{row.authorName}, {when(row.createdAt)}{row.source === "trendyol" && ", Trendyol'dan aktarıldı"}</p>
            </div>
            <ReviewRow id={row.id} status={row.status} rating={row.rating} comment={row.comment} images={row.images} initialReply={row.reply} />
          </li>
        ))}
        {questions.length === 0 && reviews.length === 0 && <li className="px-4 py-14 text-center text-muted">Bu sekmede kayıt yok.</li>}
      </ul>
    </>
  );
}
