import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { runJobs } from "@/lib/jobs";

function authorized(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Zamanlayıcı bu adresi 15 dakikada bir çağırır. */
export async function POST(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  return NextResponse.json(await runJobs());
}
