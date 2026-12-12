import { commissionOf, isConfirmed, monthly, type CommissionLine, type summarize } from "@/lib/influencers";
import { formatTry } from "@/lib/money";

const LIMIT = 50;

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-[20px] border border-line bg-white p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="price mt-1 font-display text-2xl font-semibold">{value}</p>
      {note && <p className="text-[13px] text-muted">{note}</p>}
    </div>
  );
}

/** Panel ve influencer aynı rakamları görür. Müşteri bilgisi burada hiç yer almaz. */
export function InfluencerReport({ lines, summary }: { lines: CommissionLine[]; summary: ReturnType<typeof summarize> }) {
  const months = monthly(lines);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Satış" value={formatTry(summary.revenueKurus)} note={`${summary.orders} sipariş, kargo ve iade hariç`} />
        <Tile label="Bekleyen komisyon" value={formatTry(summary.pendingKurus)} note="Cayma süresi dolunca kesinleşir" />
        <Tile label="Ödenen" value={formatTry(summary.paidKurus)} />
        <Tile label="Ödenecek" value={formatTry(summary.balanceKurus)} note="Kesinleşen, ödenen düşülmüş" />
      </div>

      {months.length > 0 && (
        <section className="mt-4 rounded-[20px] border border-line bg-white p-5">
          <h2 className="text-lg font-medium">Aylara göre</h2>
          <table className="price mt-2 w-full text-[13px]">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1.5 font-medium">Ay</th>
                <th className="py-1.5 text-right font-medium">Sipariş</th>
                <th className="py-1.5 text-right font-medium">Satış</th>
                <th className="py-1.5 text-right font-medium">Komisyon</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {months.map((row) => (
                <tr key={row.month}>
                  <td className="py-1.5">{row.month}</td>
                  <td className="py-1.5 text-right">{row.orders}</td>
                  <td className="py-1.5 text-right">{formatTry(row.revenueKurus)}</td>
                  <td className="py-1.5 text-right">{formatTry(row.commissionKurus)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="mt-4 rounded-[20px] border border-line bg-white p-5">
        <h2 className="text-lg font-medium">Son siparişler</h2>
        {lines.length === 0 ? (
          <p className="py-6 text-center text-muted">Henüz bu kodlarla sipariş yok.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="price mt-2 w-full min-w-[520px] text-[13px]">
              <thead className="text-left text-muted">
                <tr>
                  <th className="py-1.5 font-medium">Tarih</th>
                  <th className="py-1.5 font-medium">Kod</th>
                  <th className="py-1.5 font-medium">Durum</th>
                  <th className="py-1.5 text-right font-medium">Tutar</th>
                  <th className="py-1.5 text-right font-medium">Komisyon</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {lines.slice(0, LIMIT).map((line) => {
                  const { baseKurus, commissionKurus } = commissionOf(line);
                  return (
                    <tr key={line.orderId}>
                      <td className="py-1.5">{line.date.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</td>
                      <td className="py-1.5">{line.code}</td>
                      <td className="py-1.5">{isConfirmed(line) ? "Kesinleşti" : "Bekliyor"}</td>
                      <td className="py-1.5 text-right">{formatTry(baseKurus)}</td>
                      <td className="py-1.5 text-right">{formatTry(commissionKurus)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
