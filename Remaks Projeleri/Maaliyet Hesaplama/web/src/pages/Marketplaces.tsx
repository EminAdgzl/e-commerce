import { useEffect, useState } from "react";
import { Plus, Trash2, Save, Truck } from "lucide-react";
import { api, canDo, fmtNum } from "../api.ts";
import { useApp, PageHeader } from "../App.tsx";
import { Badge, Button, Card, Field, NumInput, cx, useToast } from "../ui.tsx";
import { tariffPrice, fmtTL } from "../../../shared/pricing.ts";
import type { BaremRule, Marketplace } from "../../../shared/types.ts";
import { MpLogo } from "../brand.tsx";

export function MarketplacesPage() {
  const { meta } = useApp();
  const [sel, setSel] = useState(meta.marketplaces[0]?.code);
  const mp = meta.marketplaces.find((m) => m.code === sel)!;
  return (
    <div className="pb-10">
      <PageHeader title="Pazaryerleri" sub="Komisyon, hizmet bedeli, kargo firması ve barem kuralları. Değerler ikincil kaynaklardan derlendi — satıcı panelinden teyit edip güncelleyin." />
      <div className="px-6 grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-5">
        <nav className="space-y-1" aria-label="Pazaryerleri">
          {meta.marketplaces.map((m) => (
            <button key={m.code} onClick={() => setSel(m.code)}
              className={cx("w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left cursor-pointer transition-colors",
                sel === m.code ? "bg-white border-line-2 shadow-sm" : "border-transparent hover:bg-white/70")}>
              <span className="flex items-center gap-2.5 font-medium"><MpLogo code={m.code} name={m.name} size={26} />{m.name}</span>
              {m.active ? <Badge tone="green">aktif</Badge> : <Badge>pasif</Badge>}
            </button>
          ))}
        </nav>
        {mp && <MpEditor key={mp.code} mp={mp} />}
      </div>
    </div>
  );
}

function MpEditor({ mp }: { mp: Marketplace }) {
  const { me, meta, reloadMeta } = useApp();
  const toast = useToast();
  const [d, setD] = useState<Marketplace>(mp);
  const [busy, setBusy] = useState(false);
  useEffect(() => setD(mp), [mp]);
  const editable = canDo(me, "superadmin");
  const t = meta.tariffs[mp.code];
  const carriers = t ? Object.keys(t.carriers) : [];
  const dirty = JSON.stringify(d) !== JSON.stringify(mp);
  const save = async () => {
    setBusy(true);
    try { await api.put(`/api/marketplaces/${mp.id}`, d); toast("ok", `${mp.name} kaydedildi`); await reloadMeta(); }
    catch (e) { toast("err", (e as Error).message); } finally { setBusy(false); }
  };
  const setB = (i: number, p: Partial<BaremRule>) => setD({ ...d, barem: d.barem.map((b, j) => (j === i ? { ...b, ...p } : b)) });
  return (
    <div className="space-y-5">
      <Card title={<span className="flex items-center gap-2.5"><MpLogo code={mp.code} name={mp.name} size={30} />{mp.name}</span>}
        actions={editable && <Button variant="success" icon={<Save className="size-4" />} disabled={!dirty} loading={busy} onClick={save}>Kaydet</Button>}>
        {!editable && <p className="text-[13px] text-muted mb-3">Bu ayarları yalnızca Süper Admin değiştirebilir.</p>}
        <fieldset disabled={!editable} className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Field label="Durum">
            <select className="field" value={d.active ? "1" : "0"} onChange={(e) => setD({ ...d, active: e.target.value === "1" })}><option value="1">Aktif</option><option value="0">Pasif</option></select>
          </Field>
          <Field label="Varsayılan komisyon" hint="Üründe girilmişse o kullanılır"><NumInput value={d.commission_default} onChange={(v) => setD({ ...d, commission_default: v ?? 0 })} suffix="%" disabled={!editable} /></Field>
          <Field label="Komisyon tutarı" hint="Fatura şekli">
            <select className="field" value={d.commission_vat_included ? "1" : "0"} onChange={(e) => setD({ ...d, commission_vat_included: e.target.value === "1" })}>
              <option value="1">KDV dahil</option><option value="0">+KDV eklenir</option>
            </select>
          </Field>
          <Field label="Kargo firması">
            <select className="field" value={d.carrier} onChange={(e) => setD({ ...d, carrier: e.target.value })}>
              {carriers.length ? carriers.map((c) => <option key={c}>{c}</option>) : <option>{d.carrier}</option>}
            </select>
          </Field>
          <Field label="Hizmet bedeli (sipariş başı)" hint="KDV hariç TL"><NumInput value={d.service_fee} onChange={(v) => setD({ ...d, service_fee: v ?? 0 })} suffix="₺" disabled={!editable} /></Field>
          <Field label="Hizmet bedeli (% satış)" hint="KDV hariç"><NumInput value={d.service_fee_pct} onChange={(v) => setD({ ...d, service_fee_pct: v ?? 0 })} suffix="%" disabled={!editable} /></Field>
          <Field label="Hedef marj" hint={`Boş = genel (${fmtNum(meta.settings.hedef_marj * 100)}%)`}>
            <NumInput value={d.hedef_marj != null ? d.hedef_marj * 100 : null} onChange={(v) => setD({ ...d, hedef_marj: v == null ? null : v / 100 })} suffix="%" disabled={!editable} />
          </Field>
        </fieldset>
        <div className="mt-5" /><Field label="Notlar"><textarea disabled={!editable} className="field min-h-16" value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} /></Field>
      </Card>

      <Card title="Barem kuralları" actions={editable && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setD({ ...d, barem: [...d.barem, { min: 0, max: 199.99, mode: "sabit", amount: 0, max_desi: null, note: "" }] })}>Kural ekle</Button>}>
        <p className="text-[14px] text-ink-2 mb-3">Satış fiyatı (KDV dahil) aralığa düşerse kargo desi tarifesi yerine bu kurala göre hesaplanır. Sadece tek paketli siparişlerde uygulanır.</p>
        {d.barem.length === 0 ? <p className="text-muted text-[14px]">Kural yok — her zaman desi tarifesi kullanılır.</p> : (
          <table className="tbl text-[14px]">
            <thead><tr><th className="text-right">Alt (₺)</th><th className="text-right">Üst (₺)</th><th>Tür</th><th className="text-right">Tutar (KDV hariç)</th><th className="text-right">En fazla desi</th><th>Not</th><th /></tr></thead>
            <tbody>{d.barem.map((b, i) => (
              <tr key={i}>
                <td className="w-28"><NumInput cell value={b.min} onChange={(v) => setB(i, { min: v ?? 0 })} disabled={!editable} /></td>
                <td className="w-28"><NumInput cell value={b.max} onChange={(v) => setB(i, { max: v ?? 0 })} disabled={!editable} /></td>
                <td><select disabled={!editable} className="cell-input min-w-[170px]" value={b.mode} onChange={(e) => setB(i, { mode: e.target.value as BaremRule["mode"] })}><option value="sabit">Sabit kargo ücreti</option><option value="indirim">Tarifeden indirim</option></select></td>
                <td className="w-32"><NumInput cell value={b.amount} onChange={(v) => setB(i, { amount: v ?? 0 })} suffix="₺" disabled={!editable} /></td>
                <td className="w-28"><NumInput cell value={b.max_desi} onChange={(v) => setB(i, { max_desi: v })} placeholder="sınırsız" disabled={!editable} /></td>
                <td><input disabled={!editable} className="cell-input min-w-[260px]" value={b.note} onChange={(e) => setB(i, { note: e.target.value })} /></td>
                <td>{editable && <button aria-label="Sil" className="p-1 text-muted hover:text-bad cursor-pointer" onClick={() => setD({ ...d, barem: d.barem.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></button>}</td>
              </tr>))}
            </tbody>
          </table>
        )}
      </Card>

      <TariffView mp={d} />
    </div>
  );
}

function TariffView({ mp }: { mp: Marketplace }) {
  const { meta } = useApp();
  const t = meta.tariffs[mp.code];
  const [carrier, setCarrier] = useState(mp.carrier);
  const [desi, setDesi] = useState<number | null>(10);
  useEffect(() => setCarrier(mp.carrier), [mp.carrier]);
  if (!t) return <Card title="Kargo tarifesi"><p className="text-muted text-[14px]">Bu pazaryeri için tarife yüklenmedi.</p></Card>;
  const tab = t.carriers[carrier] ?? {};
  const keys = Object.keys(tab).map(Number).sort((a, b) => a - b);
  const sample = [0, 1, 2, 3, 5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 100].filter((k) => k in tab || k <= keys[keys.length - 1]);
  const lookup = desi != null ? tariffPrice(t, carrier, desi) : null;
  return (
    <Card title={<span className="flex items-center gap-2"><Truck className="size-4 text-muted" />Kargo tarifesi</span>}
      actions={<span className="text-[13px] text-muted">{t.kaynak} · {t.kdv_dahil ? "KDV dahil (hesapta ÷1,20)" : "KDV hariç"}</span>}>
      <div className="flex flex-wrap items-end gap-4 mb-4">
        <Field label="Firma"><select className="field w-48" value={carrier} onChange={(e) => setCarrier(e.target.value)}>{Object.keys(t.carriers).map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Desi sorgula"><div className="w-28"><NumInput value={desi} onChange={setDesi} live /></div></Field>
        <div className="pb-2 text-[15px]">→ <span className="num font-semibold">{lookup != null ? fmtTL(lookup) : "tarifede yok"}</span> <span className="text-muted text-[13px]">KDV hariç</span></div>
        <div className="pb-2 text-[13px] text-muted">Tablo: 0–{keys[keys.length - 1]} desi{t.desi_ustu[carrier] ? `, üstü her desi +${fmtNum(t.desi_ustu[carrier])} ₺` : ""}</div>
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-8 gap-2">
        {sample.map((k) => (
          <div key={k} className="rounded-lg border border-line px-2.5 py-1.5">
            <div className="text-[12px] text-muted">{k} desi</div>
            <div className="num text-[14px] font-medium">{fmtNum(tariffPrice(t, carrier, k) ?? NaN)}</div>
          </div>
        ))}
      </div>
    </Card>
  );
}
