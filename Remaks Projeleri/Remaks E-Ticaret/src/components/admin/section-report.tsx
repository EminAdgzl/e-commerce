import { MousePointerClick } from "lucide-react";

type Row = { section: string; label: string; views: number; clicks: number; rate: number };

const percent = (value: number) => `%${(value * 100).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;

/**
 * Ana sayfa bölümleri, son 30 gün: kaç kez görüldü, kaç kez tıklandı. Tıklama oranı ortalamanın yarısının
 * altında kalan bölüm "az ilgi" diye işaretlenir; Bölümler kısmından kapatılabilir.
 */
export function SectionReport({ rows }: { rows: Row[] }) {
  const totalViews = rows.reduce((sum, row) => sum + row.views, 0);
  const totalClicks = rows.reduce((sum, row) => sum + row.clicks, 0);
  const average = totalViews ? totalClicks / totalViews : 0;
  const best = Math.max(...rows.map((row) => row.rate), 0.0001);
  return (
    <section className="mb-5 rounded-[20px] border border-line bg-white p-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><MousePointerClick aria-hidden className="size-5 text-accent" /> Ana sayfada ne ilgi görüyor? <span className="text-sm font-normal text-muted">son 30 gün</span></h2>
      {totalViews < 50 ? (
        <p className="mt-1 text-[14px] text-muted">
          Veri birikiyor ({totalViews.toLocaleString("tr-TR")} görülme). Birkaç yüz ziyaretten sonra hangi bölümün tıklandığı burada sıralanır; az ilgi göreni aşağıdaki Bölümler kısmından kapatabilirsin.
        </p>
      ) : (
        <>
          <p className="mt-1 text-[14px] text-muted">Bölüm ekranın üçte birinden fazlası görününce &quot;görüldü&quot;, içindeki bir şeye tıklanınca &quot;tıklandı&quot; sayılır. Ortalama tıklama oranı {percent(average)}.</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="text-[13px] text-muted">
                <tr>
                  <th className="py-1.5 font-medium">Bölüm</th>
                  <th className="py-1.5 text-right font-medium">Görüldü</th>
                  <th className="py-1.5 text-right font-medium">Tıklandı</th>
                  <th className="w-[38%] py-1.5 pl-4 font-medium">Tıklama oranı</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => {
                  const low = row.views >= 30 && row.rate < average / 2;
                  return (
                    <tr key={row.section}>
                      <td className="py-2">
                        {row.label}
                        {low && <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#a16207]">az ilgi</span>}
                      </td>
                      <td className="price py-2 text-right">{row.views.toLocaleString("tr-TR")}</td>
                      <td className="price py-2 text-right">{row.clicks.toLocaleString("tr-TR")}</td>
                      <td className="py-2 pl-4">
                        <span className="flex items-center gap-2">
                          <span aria-hidden className="h-2 flex-1 overflow-hidden rounded-full bg-paper">
                            <span className={`block h-full rounded-full ${low ? "bg-[#d97706]" : "bg-stock"}`} style={{ width: `${(row.rate / best) * 100}%` }} />
                          </span>
                          <span className="price w-14 text-right font-medium">{percent(row.rate)}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
