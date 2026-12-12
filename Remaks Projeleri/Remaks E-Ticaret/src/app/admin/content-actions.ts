"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { answerQuestion, moderateReview, rejectQuestion } from "@/lib/engagement";

const id = z.number().int().positive().max(2_147_483_647);

function refresh() {
  revalidatePath("/admin", "layout");
}

export async function answerQuestionAction(questionId: number, answer: string) {
  await requireAdmin("content");
  const text = answer.trim().slice(0, 2000);
  if (!id.safeParse(questionId).success) return "Soru bulunamadı.";
  if (text.length < 2) return "Cevabı yaz.";
  const error = await answerQuestion(questionId, text);
  refresh();
  return error;
}

export async function rejectQuestionAction(questionId: number) {
  await requireAdmin("content");
  if (!id.safeParse(questionId).success) return "Soru bulunamadı.";
  await rejectQuestion(questionId);
  refresh();
  return null;
}

export async function moderateReviewAction(reviewId: number, next: "approved" | "rejected", reply: string) {
  await requireAdmin("content");
  if (!id.safeParse(reviewId).success) return "Yorum bulunamadı.";
  if (next !== "approved" && next !== "rejected") return "Bu işlem yapılamaz.";
  const error = await moderateReview(reviewId, next, reply.trim().slice(0, 1000) || null);
  refresh();
  return error;
}
