import { NextResponse } from "next/server";
import { readMedia } from "@/lib/media";

export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const data = await readMedia((await params).file);
  if (!data) return new NextResponse("Bulunamadı", { status: 404 });
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
