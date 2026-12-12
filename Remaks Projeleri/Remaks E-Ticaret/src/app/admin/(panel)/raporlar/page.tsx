import { Download } from "lucide-react";
import type { Metadata } from "next";
import { SalesChart } from "@/components/admin/sales-chart";
import { requireAdmin } from "@/lib/auth";
import { formatTry } from "@/lib/money";
import { reportRange, salesByCategory, salesByCity, salesByDay, salesByProduct, salesByPromotion, salesSummary } from "@/lib/reports";

export const metadata: Metadata = { title: "Raporlar" };

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-[20px] border border-line bg-white p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="price mt-1 font-display text-2xl font-semibold">{value}</p>
      {note && <p className="text-[13px] text-muted">{note}</p>}
    </div>
  );
}

function ReportTable({ title, file, query, headers, rows, empty }: { title: string; file: string; query: string; headers: string[]; rows: (string | number)[][]; empty: string }) {
  return (
    <section className="rounded-[20px] border border-line bg-white p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-medium">{title}</h2>
        <a href={`/admin/raporlar/disa-aktar?rapor=${file}&${query}`} className="btn btn-ghost !min-h-9 !py-1 !text-[13px]">
          <Download aria-hidden className="size-4" /> CSV
        </a>
      </div>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-muted">{empty}</p>
      ) : (
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-white text-left text-muted">
              <tr>
                {headers.map((header, index) => (
                  <th key={header} className={`py-1.5 pr-2 font-medium ${index > 0 ? "text-right" : ""}`}>{header}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, index) => (
                    <td key={index} className={`py-1.5 pr-2 ${index > 0 ? "price text-right" : ""}`}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ bas?: string; bit?: string }> }) {
  await requireAdmin("reports");
  const params = await searchParams;
  const range = reportRange(params.bas, params.bit);
  const [summary, days, byProduct, byCategory, byCity, byPromotion] = await Promise.all([
    salesSummary(range),
    salesByDay(range),
    salesByProduct(range, 100),
    salesByCategory(range),
    salesByCity(range),
    salesByPromotion(range),
  ]);
  const query = `bas=${range.fromText}&bit=${range.toText}`;
  const empty = "Bu tarih aralığında satış yok.";

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">Raporlar</h1>
        <form action="/admin/raporlar" className="flex flex-wrap items-end gap-2 text-[13px]">
          <label className="font-medium">
            Başlangıç
            <input type="date" name="bas" defaultValue={range.fromText} className="field mt-1 !min-h-9 !py-1 font-normal" />
          </label>
          <label className="font-medium">
            Bitiş
            <input type="date" name="bit" defaultValue={range.toText} className="field mt-1 !min-h-9 !py-1 font-normal" />
          </label>
          <button type="submit" className="btn btn-primary !min-h-9 !py-1 !text-[13px]">Göster</button>
        </form>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Ciro" value={formatTry(summary.revenue)} note={`${summary.count} sipariş`} />
        <Tile label="Sepet ortalaması" value={formatTry(summary.average)} />
        <Tile label="Verilen indirim" value={formatTry(summary.discount)} />
        <Tile label="İade edilen tutar" value={formatTry(summary.refunded)} note={`${summary.refundCount} iade, ${summary.cancelled} iptal`} />
      </div>

      <section className="mt-4 rounded-[20px] border border-line bg-white p-5">
        <h2 className="text-lg font-medium">Günlük ciro</h2>
        <SalesChart points={days} />
      </section>

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-2">
        <ReportTable
          title="Ürünlere göre, ilk 100"
          file="urunler"
          query={query}
          headers={["Ürün", "Adet", "Ciro"]}
          rows={byProduct.map((row) => [`${row.name} (${row.sku})`, row.quantity, formatTry(row.revenue)])}
          empty={empty}
        />
        <ReportTable
          title="Kategorilere göre"
          file="kategoriler"
          query={query}
          headers={["Kategori", "Adet", "Ciro"]}
          rows={byCategory.map((row) => [row.name, row.quantity, formatTry(row.revenue)])}
          empty={empty}
        />
        <ReportTable
          title="İllere göre"
          file="iller"
          query={query}
          headers={["İl", "Sipariş", "Ciro"]}
          rows={byCity.map((row) => [row.name, row.orders, formatTry(row.revenue)])}
          empty={empty}
        />
        <ReportTable
          title="Kampanya ve kuponlara göre"
          file="kampanyalar"
          query={query}
          headers={["Kampanya", "Sipariş", "İndirim", "Ciro"]}
          rows={byPromotion.map((row) => [row.code ? `${row.name} (${row.code})` : row.name, row.orders, formatTry(row.discount), formatTry(row.revenue)])}
          empty="Bu tarih aralığında kampanya kullanılmadı."
        />
      </div>
    </>
  );
}
