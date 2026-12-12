import type { Metadata } from "next";
import Link from "next/link";
import { ExcelImport } from "@/components/admin/excel-import";
import { requireAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "Excel ile ürün yükle" };

export default async function ExcelPage() {
  await requireAdmin("products");
  return (
    <div className="max-w-4xl">
      <Link href="/admin/urunler" className="text-sm underline">Ürünlere dön</Link>
      <h1 className="mb-4 font-display text-3xl font-semibold">Excel ile ürün yükle</h1>
      <ExcelImport />
    </div>
  );
}
