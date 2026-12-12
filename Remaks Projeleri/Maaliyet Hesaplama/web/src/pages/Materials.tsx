import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Pencil, Trash2, TrendingUp, TrendingDown, Search, Layers, Ruler, Hash, Square } from "lucide-react";
import { api, canDo, fmtNum } from "../api.ts";
import { useApp, PageHeader } from "../App.tsx";
import { Badge, Button, Card, Empty, Field, Modal, NumInput, Spinner, cx, useToast } from "../ui.tsx";
import { fmtTL, fmtPct } from "../../../shared/pricing.ts";
import type { Material, Unit } from "../../../shared/types.ts";

type Row = Material & { model_count: number };
interface Impact {
  etkilenen: number; ortalama_yuzde: number; yeni_fiyat: number;
  modeller: { id: number; code: string; name: string; once: number; sonra: number; fark: number; yuzde: number }[];
}
const UNIT: Record<Unit, string> = { m2: "m²", m: "metre", adet: "adet" };
const UNIT_ICON: Record<Unit, React.ReactNode> = { m2: <Square className="size-4" />, m: <Ruler className="size-4" />, adet: <Hash className="size-4" /> };
const CATS = ["Levha", "Metal", "Ayna & Cam", "Aksesuar", "Hırdavat", "Diğer"];

type Form = { id?: number; name: string; unit: Unit; price: number | null; category: string };

export function MaterialsPage() {
  const { me, meta, reloadMeta } = useApp();
  const toast = useToast();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [orig, setOrig] = useState<Row | null>(null);
  const [impact, setImpact] = useState<Impact | null>(null);
  const [busy, setBusy] = useState(false);
  const editable = canDo(me, "yonetici");

  const load = useCallback(async () => setRows(await api.get<Row[]>("/api/materials")), []);
  useEffect(() => { load(); }, [load]);
  const list = useMemo(() => {
    const n = q.trim().toLocaleLowerCase("tr-TR");
    return (rows ?? []).filter((r) => !n || `${r.name} ${r.category}`.toLocaleLowerCase("tr-TR").includes(n));
  }, [rows, q]);
  const groups = useMemo(() => {
    const g = new Map<string, Row[]>();
    for (const r of list) g.set(r.category || "Diğer", [...(g.get(r.category || "Diğer") ?? []), r]);
    return [...g.entries()].sort((a, b) => a[0].localeCompare(b[0], "tr"));
  }, [list]);

  const openEdit = (r: Row) => { setOrig(r); setForm({ id: r.id, name: r.name, unit: r.unit, price: r.price, category: r.category }); setImpact(null); };
  const openNew = () => { setOrig(null); setForm({ name: "", unit: "adet", price: null, category: "Diğer" }); setImpact(null); };
  const priceChanged = !!orig && form?.price !== orig.price;
  const needsPreview = priceChanged && (orig?.model_count ?? 0) > 0;

  const preview = async () => {
    if (!form?.id || form.price == null) return;
    setBusy(true);
    try { setImpact(await api.post<Impact>(`/api/materials/${form.id}/preview`, { price: form.price })); }
    catch (e) { toast("err", (e as Error).message); } finally { setBusy(false); }
  };
  const save = async () => {
    if (!form) return;
    if (!form.name.trim()) return toast("err", "Ad girin");
    if (form.price == null) return toast("err", "Fiyat girin");
    setBusy(true);
    try {
      if (form.id) await api.put(`/api/materials/${form.id}`, form);
      else await api.post("/api/materials", form);
      toast("ok", form.id ? (priceChanged ? `${form.name} güncellendi; bağlı reçeteler yeniden hesaplandı` : "Kaydedildi") : "Hammadde eklendi");
      setForm(null); await load(); await reloadMeta();
    } catch (e) { toast("err", (e as Error).message); } finally { setBusy(false); }
  };
  const remove = async (r: Row) => {
    const msg = r.model_count
      ? `"${r.name}" ${r.model_count} üründe kullanılıyor. Silinirse o kalemler son fiyatla (${fmtTL(r.price)}) sabitlenir, maliyet değişmez ama artık bu listeden güncellenmez. Silinsin mi?`
      : `"${r.name}" silinsin mi?`;
    if (!confirm(msg)) return;
    try { await api.del(`/api/materials/${r.id}`); toast("ok", "Hammadde silindi"); await load(); await reloadMeta(); }
    catch (e) { toast("err", (e as Error).message); }
  };

  if (!rows) return <Spinner />;
  const bantId = meta.settings.bant_material_id;
  return (
    <div className="pb-12">
      <PageHeader title="Hammaddeler" sub="Fiyatı değiştirdiğinizde bu hammaddeye bağlı tüm reçeteler otomatik yeniden hesaplanır."
        actions={editable && <Button variant="primary" icon={<Plus className="size-4" />} onClick={openNew}>Hammadde ekle</Button>} />
      <div className="px-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="relative">
            <Search className="size-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <input className="field !pl-8 !w-80 bg-white" placeholder="Hammadde ara…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Ara" />
          </div>
          <span className="text-[13px] text-muted">{list.length} hammadde</span>
        </div>
        {groups.length === 0 ? <Card><Empty icon={<Layers className="size-8" />} title="Hammadde yok" /></Card> : groups.map(([cat, items]) => (
          <section key={cat}>
            <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted mb-2">{cat}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
              {items.map((r) => (
                <div key={r.id} className="group rounded-2xl border border-line bg-white p-4 flex flex-col gap-2 transition-shadow hover:shadow-[0_8px_24px_-12px_rgba(15,23,42,0.25)]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="size-9 rounded-xl bg-gold-soft text-amber-800 grid place-items-center shrink-0">{UNIT_ICON[r.unit]}</span>
                      <div className="min-w-0">
                        <div className="font-semibold truncate" title={r.name}>{r.name}</div>
                        <div className="text-[12px] text-muted">{UNIT[r.unit]} başına</div>
                      </div>
                    </div>
                    {editable && (
                      <div className="flex gap-0.5 opacity-60 group-hover:opacity-100 transition-opacity">
                        <button aria-label="Düzenle" onClick={() => openEdit(r)} className="p-1.5 rounded-md hover:bg-slate-100 cursor-pointer"><Pencil className="size-4" /></button>
                        <button aria-label="Sil" onClick={() => remove(r)} className="p-1.5 rounded-md hover:bg-bad-soft hover:text-bad cursor-pointer"><Trash2 className="size-4" /></button>
                      </div>
                    )}
                  </div>
                  <div className="flex items-end justify-between mt-1">
                    <span className="num text-[22px] font-semibold">{fmtTL(r.price)}</span>
                    {r.id === bantId ? <Badge tone="blue">tüm bantlar</Badge> : r.model_count > 0 ? <Badge tone="gold">{r.model_count} üründe</Badge> : <Badge>kullanılmıyor</Badge>}
                  </div>
                  <div className="text-[12px] text-muted num">güncelleme: {r.updated_at}</div>
                </div>
              ))}
            </div>
          </section>
        ))}
        <p className="text-[13px] text-muted">Suntalem fiyatı = plaka fiyatı ÷ plaka m² (ör. 2.500 TL ÷ 6,69 m² = 373,69 TL/m²). Fiyatlar KDV hariçtir.</p>
      </div>

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? "Hammaddeyi düzenle" : "Hammadde ekle"} wide={!!impact}
        footer={<>
          <Button onClick={() => setForm(null)}>Vazgeç</Button>
          {needsPreview && <Button onClick={preview} loading={busy && !impact}>Etkiyi önizle</Button>}
          <Button variant="success" disabled={needsPreview && (!impact || impact.yeni_fiyat !== form?.price)} loading={busy} onClick={save}>Kaydet</Button>
        </>}>
        {form && (
          <div className="space-y-4">
            <Field label="Ad"><input autoFocus className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Birim" hint={orig?.model_count ? "Kullanımdayken değiştirilemez" : undefined}>
                <select className="field" disabled={!!orig?.model_count} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value as Unit })}>
                  <option value="m2">m²</option><option value="m">metre</option><option value="adet">adet</option>
                </select>
              </Field>
              <Field label="Fiyat (KDV hariç)"><NumInput value={form.price} onChange={(v) => { setForm({ ...form, price: v }); setImpact(null); }} suffix="₺" /></Field>
              <Field label="Kategori">
                <input list="mat-cats" className="field" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
                <datalist id="mat-cats">{CATS.map((c) => <option key={c} value={c} />)}</datalist>
              </Field>
            </div>
            {needsPreview && !impact && <p className="text-[13px] text-warn">Fiyat değişti: kaydetmeden önce "Etkiyi önizle" ile {orig?.model_count} ürünün maliyetine etkisini görün.</p>}
            {impact && (
              <div>
                <div className="flex gap-2 mb-3">
                  <Badge tone="blue">{impact.etkilenen} ürün etkilenir</Badge>
                  <Badge tone={impact.ortalama_yuzde > 0 ? "red" : "green"}>ortalama maliyet değişimi {fmtPct(impact.ortalama_yuzde)}</Badge>
                </div>
                <div className="max-h-[36vh] overflow-auto scroll-thin border border-line rounded-xl">
                  <table className="tbl text-[14px]">
                    <thead><tr><th>Ürün</th><th className="text-right">Önce</th><th className="text-right">Sonra</th><th className="text-right">Fark</th></tr></thead>
                    <tbody>{impact.modeller.map((m) => (
                      <tr key={m.id}><td><span className="num text-muted text-[13px] mr-1.5">{m.code}</span>{m.name}</td>
                        <td className="num text-right">{fmtTL(m.once)}</td><td className="num text-right">{fmtTL(m.sonra)}</td>
                        <td className={cx("num text-right font-medium", m.fark > 0 ? "text-bad" : "text-brand")}>
                          {m.fark > 0 ? <TrendingUp className="size-3.5 inline mr-1" /> : <TrendingDown className="size-3.5 inline mr-1" />}{fmtNum(m.yuzde * 100, 1)}%
                        </td></tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
