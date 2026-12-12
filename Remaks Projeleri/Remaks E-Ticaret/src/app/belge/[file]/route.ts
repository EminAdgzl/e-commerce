import { NextResponse } from "next/server";
import { readDocument } from "@/lib/media";

export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const data = await readDocument((await params).file);
  if (!data) return new NextResponse("Bulunamadı", { status: 404 });
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="montaj-semasi.pdf"',
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
    },
  });
}
