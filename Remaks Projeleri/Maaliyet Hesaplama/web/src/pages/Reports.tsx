import { useEffect, useMemo, useState } from "react";
import { FileDown, TrendingDown, Target, BadgePercent, AlertTriangle, ShoppingBag } from "lucide-react";
import { api } from "../api.ts";
import type { ModelSummary, MpSummary } from "../api.ts";
import { useApp, PageHeader } from "../App.tsx";
import { Badge, Button, Card, Empty, Spinner, Tabs, cx } from "../ui.tsx";
import { fmtTL, fmtPct } from "../../../shared/pricing.ts";
import { MpLogo } from "../brand.tsx";

type R = "zarar" | "hedef" | "fark" | "barem" | "eksik" | "fason";
type Pair = { m: ModelSummary; s: MpSummary };

export function ReportsPage() {
  const { meta, go } = useApp();
  const [rows, setRows] = useState<ModelSummary[] | null>(null);
  const [tab, setTab] = useState<R>("zarar");
  useEffect(() => { api.get<ModelSummary[]>("/api/models").then(setRows); }, []);
  const mpName = (c: string) => meta.marketplaces.find((x) => x.code === c)?.name ?? c;

  const sets = useMemo(() => {
    const r = rows ?? [];
    const pairs: Pair[] = r.flatMap((m) => Object.values(m.mp).map((s) => ({ m, s })));
    const priced = pairs.filter((p) => p.s.mevcut_fiyat != null && p.s.mevcut_marj != null);
    return {
      zarar: priced.filter((p) => p.s.mevcut_kar! < 0).sort((a, b) => a.s.mevcut_kar! - b.s.mevcut_kar!),
      hedef: priced.filter((p) => p.s.mevcut_marj! >= 0 && p.s.mevcut_marj! < p.m.hedef_marj).sort((a, b) => a.s.mevcut_marj! - b.s.mevcut_marj!),
      fark: priced.filter((p) => p.s.onerilen).sort((a, b) =>
        Math.abs((b.s.onerilen! - b.s.mevcut_fiyat!) / b.s.mevcut_fiyat!) - Math.abs((a.s.onerilen! - a.s.mevcut_fiyat!) / a.s.mevcut_fiyat!)).slice(0, 200),
      barem: pairs.filter((p) => p.s.uyari),
      eksik: r.filter((m) => m.kind === "uretim" && m.uyarilar.length),
      fason: r.filter((m) => m.kind === "fason" && m.uyarilar.length),
    };
  }, [rows]);

  if (!rows) return <Spinner />;
  const pairTab = tab === "zarar" || tab === "hedef" || tab === "fark" || tab === "barem";
  return (
    <div className="pb-12">
      <PageHeader title="Raporlar" sub="Ürünlere girdiğiniz mevcut satış fiyatları ile güncel maliyet ve önerilen fiyatların karşılaştırması."
        actions={<Button icon={<FileDown className="size-4" />} disabled={!rows.length} onClick={() => { window.location.href = "/api/export/models.xlsx"; }}>Excel'e aktar</Button>} />
      <div className="px-6 space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
          <Tile icon={<TrendingDown className="size-5" />} tone="red" label="Zarar eden satış" value={sets.zarar.length} on={() => setTab("zarar")} />
          <Tile icon={<Target className="size-5" />} tone="amber" label="Hedef marj altında" value={sets.hedef.length} on={() => setTab("hedef")} />
          <Tile icon={<BadgePercent className="size-5" />} tone="blue" label="Fiyat farkı incelemesi" value={sets.fark.length} on={() => setTab("fark")} />
          <Tile icon={<ShoppingBag className="size-5" />} tone="blue" label="Barem eşiğine yakın" value={sets.barem.length} on={() => setTab("barem")} />
          <Tile icon={<AlertTriangle className="size-5" />} tone="amber" label="Eksik veri" value={sets.eksik.length} on={() => setTab("eksik")} />
          <Tile icon={<AlertTriangle className="size-5" />} tone="violet" label="Alış fiyatı bekleyen" value={sets.fason.length} on={() => setTab("fason")} />
        </div>
        <Card pad={false}>
          <div className="px-4 pt-2">
            <Tabs value={tab} onChange={setTab} tabs={[
              { id: "zarar", label: `Zararda (${sets.zarar.length})` }, { id: "hedef", label: `Hedef altı (${sets.hedef.length})` },
              { id: "fark", label: "Önerilen ↔ mevcut fiyat" }, { id: "barem", label: `Barem (${sets.barem.length})` },
              { id: "eksik", label: `Eksik veri (${sets.eksik.length})` }, { id: "fason", label: `Fason (${sets.fason.length})` },
            ]} />
          </div>
          <div className="max-h-[64vh] overflow-auto scroll-thin">
            {pairTab ? (
              (sets[tab] as Pair[]).length === 0 ? <Empty title="Bu raporda kayıt yok">Ürünlerin pazaryeri kartlarına "Mevcut satış fiyatı" girildikçe burası dolar.</Empty> : (
                <table className="tbl text-[14px]">
                  <thead><tr><th>Pazaryeri</th><th>Kod</th><th>Ürün</th><th className="text-right">Maliyet</th><th className="text-right">Mevcut fiyat</th><th className="text-right">Net kâr</th><th className="text-right">Marj</th><th className="text-right">Önerilen</th><th className="text-right">Fark</th>{tab === "barem" && <th>Not</th>}</tr></thead>
                  <tbody>
                    {(sets[tab] as Pair[]).map(({ m, s }) => {
                      const d = s.mevcut_fiyat && s.onerilen ? (s.onerilen - s.mevcut_fiyat) / s.mevcut_fiyat : null;
                      return (
                        <tr key={m.id + s.code} className="cursor-pointer" onClick={() => go(`urunler/${m.id}`)}>
                          <td className="whitespace-nowrap"><span className="inline-flex items-center gap-2"><MpLogo code={s.code} size={20} className="!rounded-md" />{mpName(s.code)}</span></td>
                          <td className="num text-muted text-[13px]">{m.code}</td>
                          <td className="max-w-[320px] truncate font-medium" title={m.name}>{m.name}</td>
                          <td className="num text-right">{fmtTL(m.maliyet.maliyet)}</td>
                          <td className="num text-right">{fmtTL(s.mevcut_fiyat)}</td>
                          <td className={cx("num text-right font-medium", (s.mevcut_kar ?? 0) < 0 ? "text-bad" : "text-brand")}>{fmtTL(s.mevcut_kar)}</td>
                          <td className="num text-right">{fmtPct(s.mevcut_marj)}</td>
                          <td className="num text-right font-medium">{fmtTL(s.onerilen)}</td>
                          <td className={cx("num text-right", d != null && (d > 0 ? "text-bad" : "text-brand"))}>{d != null ? (d > 0 ? "+" : "") + fmtPct(d) : "—"}</td>
                          {tab === "barem" && <td className="text-[13px] text-accent max-w-[360px]">{s.uyari}</td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )
            ) : (
              (sets[tab] as ModelSummary[]).length === 0 ? <Empty title="Bu raporda kayıt yok" /> : (
                <table className="tbl text-[14px]">
                  <thead><tr><th>Kod</th><th>Ürün</th><th>Kategori</th><th className="text-right">Maliyet</th><th>Eksikler</th></tr></thead>
                  <tbody>{(sets[tab] as ModelSummary[]).map((m) => (
                    <tr key={m.id} className="cursor-pointer" onClick={() => go(`urunler/${m.id}`)}>
                      <td className="num text-muted text-[13px]">{m.code}</td>
                      <td className="max-w-[340px] truncate font-medium" title={m.name}>{m.name}</td>
                      <td className="whitespace-nowrap">{m.category}</td>
                      <td className="num text-right">{fmtTL(m.maliyet.maliyet)}</td>
                      <td><div className="flex flex-wrap gap-1">{m.uyarilar.map((u) => <Badge key={u} tone="amber">{u}</Badge>)}</div></td>
                    </tr>))}
                  </tbody>
                </table>
              )
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

const TONE = { red: "bg-bad-soft text-bad", amber: "bg-warn-soft text-warn", blue: "bg-accent-soft text-accent", violet: "bg-violet-100 text-violet-700" };
function Tile({ icon, tone, label, value, on }: { icon: React.ReactNode; tone: keyof typeof TONE; label: string; value: number; on: () => void }) {
  return (
    <button onClick={on} className="text-left rounded-2xl border border-line bg-white px-4 py-3 flex items-center gap-3 cursor-pointer transition-shadow hover:shadow-[0_8px_24px_-12px_rgba(15,23,42,0.25)]">
      <span className={cx("size-10 rounded-xl grid place-items-center shrink-0", TONE[tone])}>{icon}</span>
      <span><span className="block text-[13px] text-muted leading-tight">{label}</span><span className="block num text-[22px] font-semibold">{value}</span></span>
    </button>
  );
}
