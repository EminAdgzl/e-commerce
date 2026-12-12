import { useEffect, useMemo, useState } from "react";
import { X, Save, Copy, Archive, ArchiveRestore, Truck, Plus, Undo2, Trash2, Layers, History, Calculator } from "lucide-react";
import { api, canDo, fmtNum } from "../api.ts";
import type { ModelDetail } from "../api.ts";
import { useApp } from "../App.tsx";
import { Badge, Button, Card, Field, NumInput, ProductImage, Spinner, Tabs, cx, useToast } from "../ui.tsx";
import { computeCost, evaluate, recommend, fmtTL, fmtPct } from "../../../shared/pricing.ts";
import type { Marketplace, RecipeItem } from "../../../shared/types.ts";
import { useMaps } from "../calc.ts";
import { MpLogo, MP_COLORS } from "../brand.tsx";
import { RecipeEditor } from "./RecipeEditor.tsx";

type Draft = ModelDetail["model"] & { items: RecipeItem[] };
type Tab = "fiyat" | "recete" | "gecmis";

export function ModelPanel({ id, onSaved, onClose, initialTab }: { id: number; onSaved: () => void; onClose: () => void; initialTab?: string }) {
  const { meta, me, go } = useApp();
  const toast = useToast();
  const maps = useMaps(meta);
  const [detail, setDetail] = useState<ModelDetail | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [tab, setTab] = useState<Tab>(initialTab === "recete" ? "recete" : "fiyat");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const load = async () => {
    try {
      const d = await api.get<ModelDetail>(`/api/models/${id}`);
      d.model = { ...d.model, prices: d.model.prices ?? {}, commissions: d.model.commissions ?? {}, variants: d.model.variants ?? [], image_url: d.model.image_url ?? null };
      setDetail(d);
      setDraft({ ...d.model, items: d.items });
    } catch (e) { setErr((e as Error).message); }
  };
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = useMemo(() => !!detail && !!draft && JSON.stringify({ ...detail.model, items: detail.items }) !== JSON.stringify(draft), [detail, draft]);

  const cost = useMemo(() => draft && computeCost({ kind: draft.kind, alis_fiyati: draft.alis_fiyati, paketleme_orani: draft.paketleme_orani,
    iade_orani: draft.iade_orani, items: draft.items }, maps.mats, maps.koli, meta.settings), [draft, maps, meta.settings]);

  if (err) return <Card><p className="text-bad">{err}</p></Card>;
  if (!detail || !draft || !cost) return <Card><Spinner /></Card>;

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft({ ...draft, [k]: v });
  const setMap = (k: "prices" | "commissions", code: string, v: number | null) => {
    const next = { ...draft[k] };
    if (v == null || v <= 0) delete next[code]; else next[code] = v;
    setDraft({ ...draft, [k]: next });
  };
  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/api/models/${id}`, {
        name: draft.name, category: draft.category, kind: draft.kind, alis_fiyati: draft.alis_fiyati,
        paketleme_orani: draft.paketleme_orani, iade_orani: draft.iade_orani, hedef_marj: draft.hedef_marj,
        packages: draft.packages, notes: draft.notes, items: draft.items, prices: draft.prices, commissions: draft.commissions,
        image_url: draft.image_url,
      });
      toast("ok", "Kaydedildi");
      await load();
      onSaved();
    } catch (e) { toast("err", (e as Error).message); } finally { setSaving(false); }
  };
  const duplicate = async () => {
    try { const r = await api.post<{ id: number }>(`/api/models/${id}/duplicate`); toast("ok", "Kopya oluşturuldu"); onSaved(); go(`urunler/${r.id}`); }
    catch (e) { toast("err", (e as Error).message); }
  };
  const toggleActive = async () => {
    try { await api.post(`/api/models/${id}/active`, { active: !draft.active }); toast("ok", draft.active ? "Ürün pasifleştirildi" : "Ürün aktifleştirildi"); await load(); onSaved(); }
    catch (e) { toast("err", (e as Error).message); }
  };
  const remove = async () => {
    if (!confirm(`"${draft.name}" ürünü ve reçetesi kalıcı olarak silinecek. Bu işlem geri alınamaz. Emin misiniz?`)) return;
    try { await api.del(`/api/models/${id}`); toast("ok", "Ürün silindi"); onSaved(); onClose(); }
    catch (e) { toast("err", (e as Error).message); }
  };

  const mps = meta.marketplaces.filter((m) => m.active);
  const target = draft.hedef_marj ?? meta.settings.hedef_marj;

  return (
    <section className="bg-panel rounded-2xl border border-line shadow-[0_10px_30px_-12px_rgba(15,23,42,0.18)] overflow-hidden" aria-label="Seçili ürün">
      {/* başlık */}
      <header className="flex flex-wrap items-start justify-between gap-3 px-6 pt-5 pb-4 border-b border-line bg-gradient-to-b from-gold-soft/50 to-white">
        <div className="flex flex-col items-center gap-1 shrink-0">
          {draft.variants[0]?.link
            ? <a href={draft.variants[0].link} target="_blank" rel="noreferrer" title="Trendyol'da aç"><ProductImage url={draft.image_url} w={96} h={120} className="w-24 h-[120px] rounded-xl border border-line" alt={draft.name} /></a>
            : <ProductImage url={draft.image_url} w={96} h={120} className="w-24 h-[120px] rounded-xl border border-line" alt={draft.name} />}
          <button className="text-[12px] text-muted hover:text-ink cursor-pointer" onClick={() => {
            const v = prompt("Görsel bağlantısı (https://…). Boş bırakırsanız görsel kaldırılır.", draft.image_url ?? "");
            if (v !== null) set("image_url", v.trim() || null);
          }}>Görseli değiştir</button>
        </div>
        <div className="min-w-[260px] flex-1">
          <div className="flex items-center gap-2 mb-1.5">
            <Badge tone="gold">{draft.code}</Badge>
            {draft.kind === "fason" ? <Badge tone="violet">Fason</Badge> : <Badge tone="slate">Kendi üretim</Badge>}
            {!draft.active && <Badge tone="red">Pasif</Badge>}
            {dirty && <Badge tone="amber">Kaydedilmemiş değişiklik</Badge>}
          </div>
          <input aria-label="Ürün adı" className="w-full text-[22px] font-semibold tracking-tight bg-transparent border border-transparent rounded-md px-1 -mx-1 hover:border-line-2 focus:border-accent focus:outline-none"
            value={draft.name} onChange={(e) => set("name", e.target.value)} />
          <div className="flex flex-wrap items-center gap-2 mt-2 text-[14px] text-muted">
            <input list="cats" aria-label="Kategori" className="field !py-1 !w-56" value={draft.category} placeholder="Kategori" onChange={(e) => set("category", e.target.value)} />
            <datalist id="cats">{meta.categories.map((c) => <option key={c} value={c} />)}</datalist>
            <select aria-label="Tür" className="field !py-1 !w-44" value={draft.kind} onChange={(e) => set("kind", e.target.value as Draft["kind"])}>
              <option value="uretim">Kendi üretim</option>
              <option value="fason">Fason (alış)</option>
            </select>
          </div>
          {draft.variants.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
              <span className="text-[12px] text-muted mr-0.5">Trendyol ilanları:</span>
              {draft.variants.map((v, i) => (
                <a key={i} href={v.link} target="_blank" rel="noreferrer" title={v.ad}
                  className="flex items-center gap-1.5 rounded-full border border-line bg-white pl-0.5 pr-2.5 py-0.5 text-[12px] hover:border-gold hover:bg-gold-soft/40">
                  <ProductImage url={v.gorsel} w={22} h={22} className="size-[22px] rounded-full" />
                  {v.renk || "Standart"}
                  {new Set(draft.variants.map((x) => x.kategori)).size > 1 && <span className="text-muted">· {v.kategori}</span>}
                </a>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {dirty && <Button variant="ghost" icon={<Undo2 className="size-4" />} onClick={() => setDraft({ ...detail.model, items: detail.items })}>Vazgeç</Button>}
          <Button variant="success" icon={<Save className="size-4" />} disabled={!dirty} loading={saving} onClick={save}>Kaydet</Button>
          <Button variant="ghost" icon={<Copy className="size-4" />} onClick={duplicate}>Kopyala</Button>
          {canDo(me, "yonetici") && (
            <>
              <Button variant="ghost" icon={draft.active ? <Archive className="size-4" /> : <ArchiveRestore className="size-4" />} onClick={toggleActive}>
                {draft.active ? "Pasifleştir" : "Aktifleştir"}
              </Button>
              <Button variant="ghost" className="!text-bad" icon={<Trash2 className="size-4" />} onClick={remove}>Sil</Button>
            </>
          )}
          <button onClick={onClose} aria-label="Paneli kapat" className="p-1.5 rounded-md hover:bg-slate-100 cursor-pointer ml-1"><X className="size-5" /></button>
        </div>
      </header>

      <div className="grid grid-cols-1 xl:grid-cols-[350px_1fr]">
        {/* maliyet özeti */}
        <aside className="p-5 border-b xl:border-b-0 xl:border-r border-line space-y-5 bg-slate-50/50">
          <div>
            <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted mb-2">Maliyet (KDV hariç)</h3>
            <dl className="space-y-1.5 text-[14px]">
              {draft.kind === "fason" && <Row k="Alış fiyatı" v={fmtTL(draft.alis_fiyati ?? 0)} />}
              <Row k="Malzeme / parça" v={fmtTL(cost.malzeme - (draft.kind === "fason" ? draft.alis_fiyati ?? 0 : 0))} />
              <Row k="Hırdavat" v={fmtTL(cost.hirdavat)} warn={draft.kind === "uretim" && cost.hirdavat === 0} />
              <Row k="Koli" v={fmtTL(cost.koli)} warn={draft.kind === "uretim" && cost.koli === 0} />
              <Row k="Ara toplam" v={fmtTL(cost.ara_toplam)} strong />
              <Row k={`Paketleme işçiliği (${fmtPct(draft.paketleme_orani ?? (draft.kind === "fason" ? 0 : meta.settings.paketleme_orani), 0)})`} v={fmtTL(cost.paketleme)} />
              <Row k={`İade payı (${fmtPct(draft.iade_orani ?? meta.settings.iade_orani, 0)})`} v={fmtTL(cost.iade)} />
            </dl>
            <div className="mt-3 rounded-xl bg-nav text-white px-4 py-3 flex items-center justify-between ring-1 ring-gold/30">
              <span className="text-[14px] text-stone-300 flex items-center gap-2"><Calculator className="size-4 text-gold" />Ürün maliyeti</span>
              <span className="num text-[22px] font-semibold text-gold">{fmtTL(cost.maliyet)}</span>
            </div>
            {cost.eksikler.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">{cost.eksikler.map((e) => <Badge key={e} tone="amber">{e}</Badge>)}</div>
            )}
            {/* aktarım araçlarının ⚠ notları — ürün kaydedilince (updated_by değişince) kalkar */}
            {(draft.updated_by === "excel reçete aktarımı" || draft.updated_by === "tahmini reçete")
              && (draft.import_notes ?? []).some((n) => n.startsWith("⚠ ")) && (
              <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-900 space-y-1">
                {(draft.import_notes ?? []).filter((n) => n.startsWith("⚠ ")).map((n) => <p key={n}>{n}</p>)}
                <p className="text-amber-800/80">Reçeteyi düzeltip <b>Kaydet</b>'e basınca bu uyarı kalkar.</p>
              </div>
            )}
          </div>

          <div className="space-y-3">
            {draft.kind === "fason" && (
              <Field label="Fason alış fiyatı (KDV hariç)">
                <NumInput value={draft.alis_fiyati} onChange={(v) => set("alis_fiyati", v)} suffix="₺" />
              </Field>
            )}
            <PackagesEditor value={draft.packages} onChange={(v) => set("packages", v)} />
            <div className="grid grid-cols-3 gap-2">
              <Field label="Hedef marj">
                <NumInput value={draft.hedef_marj != null ? draft.hedef_marj * 100 : null} placeholder={fmtNum(meta.settings.hedef_marj * 100)}
                  onChange={(v) => set("hedef_marj", v == null ? null : v / 100)} suffix="%" digits={2} />
              </Field>
              <Field label="Paketleme">
                <NumInput value={draft.paketleme_orani != null ? draft.paketleme_orani * 100 : null} placeholder={fmtNum((draft.kind === "fason" ? 0 : meta.settings.paketleme_orani) * 100)}
                  onChange={(v) => set("paketleme_orani", v == null ? null : v / 100)} suffix="%" digits={2} />
              </Field>
              <Field label="İade payı">
                <NumInput value={draft.iade_orani != null ? draft.iade_orani * 100 : null} placeholder={fmtNum(meta.settings.iade_orani * 100)}
                  onChange={(v) => set("iade_orani", v == null ? null : v / 100)} suffix="%" digits={2} />
              </Field>
            </div>
            <p className="text-[13px] text-muted -mt-1">Boş bırakılan oranlar genel ayardan gelir.</p>
          </div>
        </aside>

        {/* sekmeler */}
        <div className="min-w-0">
          <div className="px-5 pt-2">
            <Tabs value={tab} onChange={setTab} tabs={[
              { id: "fiyat", label: <span className="flex items-center gap-1.5"><Calculator className="size-4" />Pazaryeri fiyatları</span> },
              { id: "recete", label: <span className="flex items-center gap-1.5"><Layers className="size-4" />Reçete <span className="text-muted">({draft.items.length})</span></span> },
              { id: "gecmis", label: <span className="flex items-center gap-1.5"><History className="size-4" />Geçmiş & notlar</span> },
            ]} />
          </div>
          <div className="p-5">
            {tab === "fiyat" && (
              draft.packages.length === 0
                ? <Hint icon={<Truck className="size-5" />} text="Kargo hesaplanabilmesi için soldan desi girin." />
                : cost.maliyet <= 0
                  ? <Hint icon={<Layers className="size-5" />} text="Maliyet 0 TL — Reçete sekmesinden kalem ekleyin ya da fason alış fiyatı girin." />
                  : (
                    <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
                      {mps.map((mp) => (
                        <MpCard key={mp.code} mp={mp} cost={cost.maliyet} packages={draft.packages}
                          target={draft.hedef_marj ?? mp.hedef_marj ?? target}
                          price={draft.prices[mp.code] ?? null} onPrice={(v) => setMap("prices", mp.code, v)}
                          commission={draft.commissions[mp.code] ?? null} onCommission={(v) => setMap("commissions", mp.code, v)} />
                      ))}
                    </div>
                  )
            )}
            {tab === "recete" && <RecipeEditor items={draft.items} onChange={(items) => set("items", items)}
              paketleme={draft.paketleme_orani ?? (draft.kind === "fason" ? 0 : meta.settings.paketleme_orani)}
              iade={draft.iade_orani ?? meta.settings.iade_orani} />}
            {tab === "gecmis" && (
              <div className="grid md:grid-cols-2 gap-5">
                <div>
                  <h4 className="font-medium mb-2">Maliyet geçmişi</h4>
                  {detail.history.length === 0 ? <p className="text-muted text-[14px]">Henüz kayıt yok.</p> : (
                    <table className="tbl text-[14px]"><thead><tr><th>Tarih</th><th className="text-right">Maliyet</th><th>Neden</th><th>Kim</th></tr></thead>
                      <tbody>{detail.history.map((h, i) => <tr key={i}><td className="num whitespace-nowrap">{h.at}</td><td className="num text-right">{fmtTL(h.maliyet)}</td><td>{h.reason}</td><td>{h.username}</td></tr>)}</tbody>
                    </table>
                  )}
                </div>
                <div className="space-y-3">
                  <Field label="Notlar"><textarea className="field min-h-28" value={draft.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
                  <p className="text-[13px] text-muted">Kaynak: {draft.source} · Son güncelleme: {draft.updated_at} · {draft.updated_by ?? "—"}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function Hint({ icon, text }: { icon: React.ReactNode; text: string }) {
  return <div className="flex items-center gap-3 rounded-xl border border-dashed border-amber-300 bg-warn-soft/50 px-4 py-4 text-warn">{icon}<span className="text-[14px] font-medium">{text}</span></div>;
}

function Row({ k, v, strong, warn }: { k: string; v: string; strong?: boolean; warn?: boolean }) {
  return (
    <div className={cx("flex justify-between gap-3", strong && "pt-1.5 border-t border-line font-medium")}>
      <dt className={cx("text-ink-2", warn && "text-warn")}>{k}</dt>
      <dd className={cx("num", warn && "text-warn")}>{v}</dd>
    </div>
  );
}

function PackagesEditor({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  return (
    <div>
      <span className="block text-[13px] font-medium text-ink-2 mb-1">Kargo paketleri (desi)</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {value.map((d, i) => (
          <div key={i} className="flex items-center gap-0.5">
            <div className="w-20"><NumInput ariaLabel={`${i + 1}. paket desi`} value={d} onChange={(v) => onChange(value.map((x, j) => (j === i ? v ?? 0 : x)))} digits={2} /></div>
            <button aria-label="Paketi sil" onClick={() => onChange(value.filter((_, j) => j !== i))} className="p-1 text-muted hover:text-bad cursor-pointer"><X className="size-3.5" /></button>
          </div>
        ))}
        <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => onChange([...value, 1])}>Koli</Button>
      </div>
      <p className="text-[13px] text-muted mt-1">Çok koliyle giden ürünlerde her koli ayrı kargolanır; barem uygulanmaz.</p>
    </div>
  );
}

function MpCard({ mp, cost, packages, target, price, onPrice, commission, onCommission }: {
  mp: Marketplace; cost: number; packages: number[]; target: number;
  price: number | null; onPrice: (v: number | null) => void; commission: number | null; onCommission: (v: number | null) => void;
}) {
  const { meta } = useApp();
  const t = meta.tariffs[mp.code];
  const [tgt, setTgt] = useState<number | null>(null);
  const comm = commission ?? mp.commission_default;
  const m = tgt ?? target;
  const inp = { cost, commission: comm, packages };
  const rec = recommend(inp, mp, t, meta.settings, m);
  const ev = price ? evaluate(price, inp, mp, t, meta.settings) : null;
  const r = rec.sonuc;
  const color = MP_COLORS[mp.code] ?? "#64748b";
  return (
    <div className="rounded-2xl border border-line bg-white overflow-hidden transition-shadow hover:shadow-[0_8px_24px_-12px_rgba(15,23,42,0.25)]">
      <div className="flex items-center justify-between px-4 pt-3.5">
        <div className="flex items-center gap-2.5">
          <MpLogo code={mp.code} name={mp.name} size={32} />
          <div>
            <h4 className="font-semibold leading-tight">{mp.name}</h4>
            <span className="text-[12px] text-muted flex items-center gap-1"><Truck className="size-3" />{mp.carrier}{r?.kargo_barem && <> · <span className="text-accent font-medium">barem</span></>}</span>
          </div>
        </div>
        {r && <span className="rounded-full px-2 py-0.5 text-[12px] font-semibold num" style={{ background: color + "1a", color }}>marj {fmtPct(r.marj, 0)}</span>}
      </div>
      <div className="px-4 pt-3">
        <div className="text-[12px] uppercase tracking-wide text-muted font-medium">Önerilen satış fiyatı</div>
        <div className="num text-[28px] font-semibold leading-tight whitespace-nowrap">{rec.fiyat ? fmtTL(rec.fiyat) : "—"}</div>
        {r && <div className="text-[13px] text-ink-2 num">net kâr <b className="text-brand">{fmtTL(r.net_kar)}</b></div>}
        {!rec.fiyat && <div className="text-[13px] text-bad">{t ? "Hedef marj bu kesintilerle sağlanamıyor" : "Kargo tarifesi yok"}</div>}
      </div>
      {r && (
        <dl className="mx-4 mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-[13px] rounded-lg bg-slate-50 px-3 py-2">
          <Mini k="Satış KDV" v={r.satis_kdv} />
          <Mini k="Komisyon" v={r.komisyon} />
          <Mini k="Kargo" v={r.kargo} />
          <Mini k="Hizmet bedeli" v={r.hizmet} />
          <Mini k="Stopaj" v={r.stopaj} />
          <Mini k="Maliyet" v={r.maliyet} />
        </dl>
      )}
      {rec.barem_uyarisi && <p className="mx-4 mt-2 text-[13px] text-accent bg-accent-soft rounded-md px-2.5 py-1.5">{rec.barem_uyarisi}</p>}
      {r?.uyarilar.map((u) => <p key={u} className="mx-4 mt-2 text-[13px] text-warn">{u}</p>)}
      <div className="mt-3 px-4 py-3 border-t border-line bg-slate-50/60 space-y-2">
        <div className="grid grid-cols-[1fr_auto_auto] items-center gap-2">
          <label className="text-[13px] text-ink-2 font-medium">Mevcut satış fiyatı</label>
          <div className="w-[120px]"><NumInput value={price} onChange={onPrice} suffix="₺" digits={2} placeholder="girin" ariaLabel={`${mp.name} mevcut satış fiyatı`} /></div>
          <span className={cx("num text-[13px] font-semibold whitespace-nowrap w-[118px] text-right",
            !ev ? "text-muted" : ev.net_kar < 0 ? "text-bad" : ev.marj < m ? "text-warn" : "text-brand")}>
            {ev ? `${fmtTL(ev.net_kar)} · ${fmtPct(ev.marj, 0)}` : "—"}
          </span>
        </div>
        <div className="flex items-center gap-4 text-[13px] text-muted">
          <label className="flex items-center gap-1.5">Komisyon
            <div className="w-[84px]"><NumInput cell value={commission} placeholder={fmtNum(mp.commission_default)} onChange={onCommission} suffix="%" digits={2} ariaLabel={`${mp.name} komisyon`} /></div>
          </label>
          <label className="flex items-center gap-1.5">Hedef
            <div className="w-[76px]"><NumInput cell value={m * 100} onChange={(v) => setTgt(v == null ? null : v / 100)} suffix="%" digits={2} ariaLabel={`${mp.name} hedef marj (deneme)`} /></div>
          </label>
        </div>
      </div>
    </div>
  );
}

function Mini({ k, v }: { k: React.ReactNode; v: number }) {
  return <div className="flex justify-between gap-2"><dt className="text-muted">{k}</dt><dd className="num text-ink-2">{fmtTL(v)}</dd></div>;
}
