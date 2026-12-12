import { useCallback, useEffect, useMemo, useState } from "react";
import { Search, Plus, Pencil, Trash2, Package } from "lucide-react";
import { api, canDo, fmtNum } from "../api.ts";
import { useApp, PageHeader } from "../App.tsx";
import { Badge, Button, Card, Empty, Field, Modal, NumInput, Spinner, useToast } from "../ui.tsx";
import { desiFromDims, fmtTL } from "../../../shared/pricing.ts";
import type { Koli } from "../../../shared/types.ts";

type Row = Koli & { model_count: number };
type Form = { isNew: boolean; code: string; name: string; dims_mm: string; desi: number | null; price: number | null; desiManual: boolean };

export function KoliPage() {
  const { me, reloadMeta } = useApp();
  const toast = useToast();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const editable = canDo(me, "yonetici");
  const load = useCallback(async () => setRows(await api.get<Row[]>("/api/koli")), []);
  useEffect(() => { load(); }, [load]);
  const list = useMemo(() => {
    const n = q.trim().toLocaleLowerCase("tr-TR");
    return (rows ?? []).filter((k) => !n || `${k.code} ${k.name ?? ""} ${k.dims_mm ?? ""}`.toLocaleLowerCase("tr-TR").includes(n));
  }, [rows, q]);

  const autoDesi = form ? desiFromDims(form.dims_mm) : null;
  const openNew = () => setForm({ isNew: true, code: "", name: "", dims_mm: "", desi: null, price: null, desiManual: false });
  const openEdit = (k: Row) => setForm({ isNew: false, code: k.code, name: k.name ?? "", dims_mm: k.dims_mm ?? "", desi: k.desi, price: k.price,
    desiManual: k.desi != null && Math.abs((desiFromDims(k.dims_mm) ?? -1) - k.desi) > 0.01 });
  const save = async () => {
    if (!form) return;
    if (!form.code.trim()) return toast("err", "Koli kodu girin");
    setBusy(true);
    const body = { code: form.code.trim(), name: form.name, dims_mm: form.dims_mm || null, price: form.price,
      desi: form.desiManual ? form.desi : autoDesi };
    try {
      if (form.isNew) await api.post("/api/koli", body);
      else await api.put(`/api/koli/${encodeURIComponent(form.code)}`, body);
      toast("ok", form.isNew ? "Koli eklendi" : "Koli güncellendi");
      setForm(null); await load(); await reloadMeta();
    } catch (e) { toast("err", (e as Error).message); } finally { setBusy(false); }
  };
  const remove = async (k: Row) => {
    const msg = k.model_count
      ? `Koli ${k.code} ${k.model_count} üründe kullanılıyor. Silinirse o kalemler son fiyatla (${fmtTL(k.price)}) sabitlenir. Silinsin mi?`
      : `Koli ${k.code} silinsin mi?`;
    if (!confirm(msg)) return;
    try { await api.del(`/api/koli/${encodeURIComponent(k.code)}`); toast("ok", "Koli silindi"); await load(); await reloadMeta(); }
    catch (e) { toast("err", (e as Error).message); }
  };

  if (!rows) return <Spinner />;
  return (
    <div className="pb-12">
      <PageHeader title="Koliler" sub="Reçetede koli koduyla seçilen kalemler fiyatını buradan alır. Desi, ölçüden (mm) otomatik hesaplanır."
        actions={editable && <Button variant="primary" icon={<Plus className="size-4" />} onClick={openNew}>Koli ekle</Button>} />
      <div className="px-6">
        <Card pad={false} title={<span className="flex items-center gap-2"><Package className="size-4 text-muted" />{list.length} koli</span>}
          actions={<div className="relative"><Search className="size-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <input className="field !pl-8 !w-72" placeholder="Kod, ad veya ölçü ara…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Ara" /></div>}>
          <div className="max-h-[74vh] overflow-auto scroll-thin">
            {list.length === 0 ? <Empty icon={<Package className="size-8" />} title="Koli yok" /> : (
              <table className="tbl">
                <thead><tr><th>Kod</th><th>Ad</th><th>Ölçü (mm)</th><th className="text-right">Desi</th><th className="text-right">Fiyat (KDV hariç)</th><th>Kullanım</th><th /></tr></thead>
                <tbody>{list.map((k) => (
                  <tr key={k.code} className="group">
                    <td className="num font-medium">{k.code}</td>
                    <td>{k.name || <span className="text-muted">—</span>}</td>
                    <td className="num text-[14px] text-ink-2">{k.dims_mm || "—"}</td>
                    <td className="num text-right">{k.desi != null ? fmtNum(k.desi) : "—"}</td>
                    <td className="num text-right font-medium">{k.price != null ? fmtTL(k.price) : <span className="text-warn">fiyat yok</span>}</td>
                    <td>{k.model_count ? <Badge tone="gold">{k.model_count} üründe</Badge> : <span className="text-[13px] text-muted">—</span>}</td>
                    <td className="text-right whitespace-nowrap">
                      {editable && <>
                        <button aria-label="Düzenle" onClick={() => openEdit(k)} className="p-1.5 rounded-md hover:bg-slate-100 cursor-pointer"><Pencil className="size-4" /></button>
                        <button aria-label="Sil" onClick={() => remove(k)} className="p-1.5 rounded-md hover:bg-bad-soft hover:text-bad cursor-pointer"><Trash2 className="size-4" /></button>
                      </>}
                    </td>
                  </tr>))}
                </tbody>
              </table>
            )}
          </div>
        </Card>
      </div>

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.isNew ? "Koli ekle" : `Koli ${form?.code}`}
        footer={<><Button onClick={() => setForm(null)}>Vazgeç</Button><Button variant="success" loading={busy} onClick={save}>Kaydet</Button></>}>
        {form && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Field label="Koli kodu"><input autoFocus={form.isNew} disabled={!form.isNew} className="field num" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="ör. 1057" /></Field>
              <div className="col-span-2"><Field label="Ad / ürün"><input className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ör. 5 Raflı Kitaplık kolisi" /></Field></div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Ölçü (mm)" hint="En*Boy*Yükseklik"><input className="field num" value={form.dims_mm} onChange={(e) => setForm({ ...form, dims_mm: e.target.value })} placeholder="220*1740*95" /></Field>
              <Field label="Desi" hint={form.desiManual ? <button className="underline cursor-pointer" onClick={() => setForm({ ...form, desiManual: false })}>Ölçüden hesapla</button> : "Ölçüden otomatik"}>
                <NumInput value={form.desiManual ? form.desi : autoDesi} onChange={(v) => setForm({ ...form, desi: v, desiManual: true })} digits={2} />
              </Field>
              <Field label="Fiyat (KDV hariç)"><NumInput value={form.price} onChange={(v) => setForm({ ...form, price: v })} suffix="₺" /></Field>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
