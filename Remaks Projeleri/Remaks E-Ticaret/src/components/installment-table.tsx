import { formatTry } from "@/lib/money";
import type { SiteSettings } from "@/lib/settings";

/** Bilgilendirme tablosu: kesin taksit tutarını ödeme kuruluşu gösterir. */
export function InstallmentTable({ amountKurus, config }: { amountKurus: number; config: SiteSettings["installments"] }) {
  if (!config.enabled || config.rows.length === 0) return null;
  return (
    <details className="mt-4 rounded-2xl border border-line bg-white px-4 py-3 text-[15px]">
      <summary className="cursor-pointer font-medium">Taksit seçenekleri</summary>
      <table className="price mt-3 w-full text-sm">
        <thead className="text-left text-muted">
          <tr>
            <th className="py-1 font-medium">Taksit</th>
            <th className="py-1 font-medium">Aylık</th>
            <th className="py-1 text-right font-medium">Toplam</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {config.rows.map((row) => {
            const total = Math.round(amountKurus * (1 + row.markupPercent / 100));
            return (
              <tr key={row.months}>
                <td className="py-1.5">{row.months} ay</td>
                <td className="py-1.5">{formatTry(Math.ceil(total / row.months))}</td>
                <td className="py-1.5 text-right">{formatTry(total)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {config.note && <p className="mt-2 text-[13px] text-muted">{config.note}</p>}
    </details>
  );
}
