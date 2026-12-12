import { eq } from "drizzle-orm";
import { permanentRedirect } from "next/navigation";
import { db } from "@/db";
import { redirects } from "@/db/schema";

/** Eski adres için kayıtlı yönlendirme varsa oraya gönderir, yoksa döner. */
export async function followRedirect(path: string) {
  const [row] = await db.select({ to: redirects.toPath }).from(redirects).where(eq(redirects.fromPath, path)).limit(1);
  if (row && row.to !== path) permanentRedirect(row.to);
}
