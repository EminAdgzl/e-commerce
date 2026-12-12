import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Search, Plus, AlertTriangle, PackageX, Download, TrendingDown, Boxes, LayoutGrid, Rows3, Upload, FileSpreadsheet,
  Package, Target, CircleCheck, CircleX, FileDown,
} from "lucide-react";
import { api, canDo, upload } from "../api.ts";
import type { ModelSummary, Meta, MpSummary } from "../api.ts";
import { useApp, PageHeader } from "../App.tsx";
import { Badge, Button, Card, Empty, Field, Modal, NumInput, ProductImage, SortTh, Spinner, cx, useToast } from "../ui.tsx";
import { fmtTL, fmtPct } from "../../../shared/pricing.ts";
import { ModelPanel } from "./ModelPanel.tsx";
import { MpLogo } from "../brand.tsx";

type Filter = "tum" | "zarar" | "hedefalti" | "eksik" | "tahmini" | "desiyok" | "fiyatsiz" | "fason";
type SortKey = "code" | "name" | "category" | "maliyet" | "marj";
type View = "tablo" | "kart";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "tum", label: "Tümü" },
  { id: "zarar", label: "Zararda" },
  { id: "hedefalti", label: "Hedef marj altında" },
  { id: "eksik", label: "Eksik veri" },
  { id: "tahmini", label: "Tahmini reçete" },
  { id: "desiyok", label: "Desi yok" },
  { id: "fiyatsiz", label: "Satış fiyatı girilmemiş" },
  { id: "fason", label: "Fason" },
];

/** fiyatı girilmiş pazaryerleri içinde en düşük marj */
function worst(r: ModelSummary): MpSummary | null {
  const xs = Object.values(r.mp).filter((s) => s.mevcut_marj != null);
  if (!xs.length) return null;
  return xs.sort((a, b) => a.mevcut_marj! - b.mevcut_marj!)[0];
}

const readView = (): View => { try { return localStorage.getItem("urun-gorunum") === "kart" ? "kart" : "tablo"; } catch { return "tablo"; } };

export function ProductsPage({ route }: { route: string }) {
  const { meta, me, go } = useApp();
  const toast = useToast();
  const [rows, setRows] = useState<ModelSummary[] | null>(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [filter, setFilter] = useState<Filter>("tum");
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: "category", dir: 1 });
  const [view, setView] = useState<View>(readView);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const selectedId = Number(route.split("/")[1]) || null;
  const initialTab = route.split("/")[2];
  const mps = meta.marketplaces.filter((m) => m.active);

  const load = useCallback(async () => setRows(await api.get<ModelSummary[]>("/api/models")), []);
  useEffect(() => { load(); }, [load, meta]);
  const changeView = (v: View) => { setView(v); try { localStorage.setItem("urun-gorunum", v); } catch { /* yok */ } };

  const cats = useMemo(() => [...new Set((rows ?? []).map((r) => r.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "tr")), [rows]);

  const filtered = useMemo(() => {
    if (!rows) return [];
    const needle = q.trim().toLocaleLowerCase("tr-TR");
    const out = rows.filter((r) => {
      if (cat && r.category !== cat) return false;
      if (needle && !(`${r.code} ${r.name} ${r.category}`.toLocaleLowerCase("tr-TR").includes(needle))) return false;
      const w = worst(r);
      switch (filter) {
        case "zarar": return Object.values(r.mp).some((s) => s.mevcut_kar != null && s.mevcut_kar < 0);
        case "hedefalti": return !!w && w.mevcut_marj! < r.hedef_marj;
        case "eksik": return r.uyarilar.length > 0;
        case "tahmini": return r.uyarilar.some((u) => u.startsWith("Tahmini reçete"));
        case "desiyok": return r.packages.length === 0;
        case "fiyatsiz": return !w;
        case "fason": return r.kind === "fason";
      }
      return true;
    });
    const val = (r: ModelSummary): string | number => {
      switch (sort.k) {
        case "code": return r.code;
        case "name": return r.name;
        case "category": return r.category + " " + r.name;
        case "maliyet": return r.maliyet.maliyet;
        case "marj": return worst(r)?.mevcut_marj ?? 9;
      }
    };
    return out.sort((a, b) => {
      const x = val(a), y = val(b);
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "tr")) * sort.dir;
    });
  }, [rows, q, cat, filter, sort]);

  const stats = useMemo(() => {
    if (!rows) return null;
    return {
      total: rows.length,
      loss: rows.filter((r) => Object.values(r.mp).some((s) => s.mevcut_kar != null && s.mevcut_kar < 0)).length,
      below: rows.filter((r) => { const w = worst(r); return !!w && w.mevcut_marj! >= 0 && w.mevcut_marj! < r.hedef_marj; }).length,
      missing: rows.filter((r) => r.uyarilar.length).length,
    };
  }, [rows]);

  const created = async (id: number) => {
    setCreating(false);
    toast("ok", "Ürün oluşturuldu — şimdi reçetesini girin");
    await load();
    go(`urunler/${id}/recete`);
  };
  const open = (id: number) => { go(`urunler/${id}`); document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" }); };

  if (!rows) return <Spinner />;
  const isYon = canDo(me, "yonetici");

  return (
    <div className="pb-12">
      <PageHeader title="Ürünler & Fiyat" sub="Ürüne tıklayın: maliyet, reçete ve her pazaryeri için önerilen satış fiyatı üstte açılır."
        actions={<>
          <Button icon={<FileDown className="size-4" />} onClick={() => { window.location.href = "/api/export/models.xlsx"; }} disabled={!rows.length}>Excel'e aktar</Button>
          {isYon && <Button icon={<Upload className="size-4" />} onClick={() => setImporting(true)}>Excel'den yükle</Button>}
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Yeni ürün</Button>
        </>} />

      <div className="px-6 space-y-5">
        {selectedId ? (
          <ModelPanel key={selectedId} id={selectedId} initialTab={initialTab} onSaved={load} onClose={() => go("urunler")} />
        ) : rows.length === 0 ? (
          <Card>
            <div className="flex flex-col items-center text-center py-12">
              <div className="rounded-2xl bg-nav p-4 mb-5 ring-1 ring-gold/30"><img src="/brand/emblem.png" alt="" className="h-12 w-auto" /></div>
              <h2 className="text-[22px] font-semibold tracking-tight">Henüz ürün yok</h2>
              <p className="text-muted mt-1.5 max-w-lg">Ürünlerinizi tek tek ekleyebilir ya da Excel şablonunu doldurup hepsini birden yükleyebilirsiniz. Reçeteyi girdiğiniz anda pazaryeri fiyatları hesaplanır.</p>
              <div className="flex gap-2 mt-6">
                <Button variant="primary" className="h-10 px-5" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>İlk ürünü ekle</Button>
                {isYon && <Button className="h-10 px-5" icon={<FileSpreadsheet className="size-4" />} onClick={() => setImporting(true)}>Excel'den yükle</Button>}
              </div>
            </div>
          </Card>
        ) : stats && (
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            <KPI icon={<Package className="size-5" />} tone="gold" label="Aktif ürün" value={stats.total} sub="Fason dahil" onClick={() => setFilter("tum")} />
            <KPI icon={<TrendingDown className="size-5" />} tone={stats.loss ? "red" : "green"} label="Zarar eden" value={stats.loss} sub="Girilen satış fiyatlarında" onClick={() => setFilter("zarar")} />
            <KPI icon={<Target className="size-5" />} tone={stats.below ? "amber" : "green"} label="Hedef marjın altında" value={stats.below} sub={`Hedef ${fmtPct(meta.settings.hedef_marj, 0)}`} onClick={() => setFilter("hedefalti")} />
            <KPI icon={<AlertTriangle className="size-5" />} tone={stats.missing ? "amber" : "green"} label="Eksik verili" value={stats.missing} sub="Desi, hırdavat, koli, alış" onClick={() => setFilter("eksik")} />
          </div>
        )}

        {rows.length > 0 && (
          <Card pad={false}
            title={<span className="flex items-center gap-2"><Boxes className="size-4 text-muted" />Ürün listesi <span className="text-muted font-normal text-[14px]">({filtered.length})</span></span>}
            actions={
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="size-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
                  <input className="field !pl-8 !w-72" placeholder="Ürün adı, kod veya kategori ara…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Ara" />
                </div>
                <select className="field !w-52" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Kategori">
                  <option value="">Tüm kategoriler</option>
                  {cats.map((c) => <option key={c}>{c}</option>)}
                </select>
                <div className="flex rounded-lg border border-line-2 p-0.5 bg-slate-50" role="group" aria-label="Görünüm">
                  <button onClick={() => changeView("tablo")} aria-pressed={view === "tablo"} title="Tablo görünümü"
                    className={cx("p-1.5 rounded-md cursor-pointer", view === "tablo" ? "bg-white shadow-sm text-ink" : "text-muted hover:text-ink")}><Rows3 className="size-4" /></button>
                  <button onClick={() => changeView("kart")} aria-pressed={view === "kart"} title="Kart görünümü"
                    className={cx("p-1.5 rounded-md cursor-pointer", view === "kart" ? "bg-white shadow-sm text-ink" : "text-muted hover:text-ink")}><LayoutGrid className="size-4" /></button>
                </div>
              </div>
            }>
            <div className="flex flex-wrap gap-1.5 px-4 py-2.5 border-b border-line">
              {FILTERS.map((f) => (
                <button key={f.id} onClick={() => setFilter(f.id)}
                  className={cx("px-3 py-1 rounded-full text-[13px] font-medium border cursor-pointer transition-colors",
                    filter === f.id ? "bg-nav text-white border-nav" : "bg-white text-ink-2 border-line-2 hover:bg-slate-50")}>
                  {f.label}
                </button>
              ))}
            </div>
            {filtered.length === 0 ? <Empty icon={<Search className="size-8" />} title="Sonuç yok">Arama veya filtreyi değiştirin.</Empty>
              : view === "kart" ? (
                <div className="p-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
                  {filtered.map((r) => <ProductCard key={r.id} r={r} meta={meta} selected={selectedId === r.id} onClick={() => open(r.id)} />)}
                </div>
              ) : (
                <div className="max-h-[68vh] overflow-auto scroll-thin">
                  <table className="tbl">
                    <thead>
                      <tr>
                        <SortTh k="code" label="Kod" sort={sort} setSort={setSort} />
                        <SortTh k="name" label="Ürün" sort={sort} setSort={setSort} />
                        <SortTh k="category" label="Kategori" sort={sort} setSort={setSort} />
                        <SortTh k="maliyet" label="Maliyet" sort={sort} setSort={setSort} className="text-right" />
                        <th className="text-right">Desi</th>
                        <SortTh k="marj" label="Mevcut marj" sort={sort} setSort={setSort} className="text-right" />
                        {mps.map((m) => (
                          <th key={m.code} className="text-right" title={`${m.name} önerilen satış fiyatı`}>
                            <span className="inline-flex items-center gap-1.5 justify-end"><MpLogo code={m.code} name={m.name} size={18} className="!rounded" />{m.name}</span>
                          </th>
                        ))}
                        <th>Durum</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((r) => {
                        const w = worst(r);
                        return (
                          <tr key={r.id} onClick={() => open(r.id)} className={cx("cursor-pointer", selectedId === r.id && "selected")}>
                            <td className="num text-muted text-[13px]">{r.code}</td>
                            <td className="max-w-[380px]"><div className="flex items-center gap-2.5"><ProductImage url={r.image_url} w={36} h={44} className="w-9 h-11 rounded-md border border-line shrink-0" /><div className="truncate font-medium" title={r.name}>{r.name}</div></div></td>
                            <td className="text-ink-2 whitespace-nowrap">{r.category || "—"}</td>
                            <td className="num text-right font-medium whitespace-nowrap">{r.maliyet.maliyet ? fmtTL(r.maliyet.maliyet) : <span className="text-muted">—</span>}</td>
                            <td className="num text-right text-ink-2 text-[14px]">{r.packages.length ? r.packages.map((p) => p.toLocaleString("tr-TR")).join("+") : <span className="text-warn">yok</span>}</td>
                            <td className="text-right whitespace-nowrap">{w ? <MarginPill v={w.mevcut_marj!} target={r.hedef_marj} code={w.code} /> : <span className="text-muted text-[13px]">fiyat yok</span>}</td>
                            {mps.map((m) => {
                              const s = r.mp[m.code];
                              return (
                                <td key={m.code} className="num text-right whitespace-nowrap" title={s?.uyari ?? undefined}>
                                  {s?.onerilen ? fmtTL(s.onerilen) : <span className="text-muted">—</span>}
                                  {s?.barem && <span className="ml-1 text-[12px] text-accent font-sans">B</span>}
                                </td>
                              );
                            })}
                            <td><StatusBadges r={r} /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
          </Card>
        )}
      </div>
      <NewProductModal open={creating} meta={meta} defaultCategory={cat} onClose={() => setCreating(false)} onCreated={created} />
      <ImportModal open={importing} onClose={() => setImporting(false)} onDone={() => { setImporting(false); load(); }} />
    </div>
  );
}

const KPI_TONE = {
  gold: "bg-gold-soft text-amber-800", red: "bg-bad-soft text-bad", green: "bg-brand-soft text-brand", amber: "bg-warn-soft text-warn",
};
function KPI({ icon, tone, label, value, sub, onClick }: { icon: React.ReactNode; tone: keyof typeof KPI_TONE; label: string; value: number; sub: string; onClick?: () => void }) {
  return (
    <button onClick={onClick}
      className="text-left rounded-2xl border border-line bg-white px-4 py-3.5 flex items-center gap-3.5 transition-shadow hover:shadow-[0_8px_24px_-12px_rgba(15,23,42,0.25)] cursor-pointer">
      <span className={cx("size-11 rounded-xl grid place-items-center shrink-0", KPI_TONE[tone])}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-[13px] text-muted">{label}</span>
        <span className="block num text-[24px] font-semibold leading-tight">{value.toLocaleString("tr-TR")}</span>
        <span className="block text-[12px] text-muted">{sub}</span>
      </span>
    </button>
  );
}

function MarginPill({ v, target, code }: { v: number; target: number; code?: string }) {
  const tone = v < 0 ? "bg-bad-soft text-bad" : v < target ? "bg-warn-soft text-warn" : "bg-brand-soft text-green-800";
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full pl-1 pr-2 py-0.5 text-[13px] font-semibold num", tone)}>
      {code && <MpLogo code={code} size={16} className="!rounded-full" />}{fmtPct(v)}
    </span>
  );
}

function StatusBadges({ r }: { r: ModelSummary }) {
  const other = r.uyarilar.filter((u) => u !== "Desi girilmedi");
  return (
    <div className="flex gap-1">
      {r.kind === "fason" && <Badge tone="violet">Fason</Badge>}
      {r.uyarilar.some((u) => u.startsWith("Tahmini reçete")) && <Badge tone="amber" title={r.uyarilar.find((u) => u.startsWith("Tahmini reçete"))}>Tahmini</Badge>}
      {Object.values(r.mp).some((s) => s.mevcut_kar != null && s.mevcut_kar < 0) && <Badge tone="red" title="Girilen satış fiyatında zarar"><TrendingDown className="size-3" />Zarar</Badge>}
      {r.packages.length === 0 && <Badge tone="amber" title="Desi girilmedi"><PackageX className="size-3" />Desi</Badge>}
      {other.length > 0 && <Badge tone="amber" title={other.join("\n")}><AlertTriangle className="size-3" />{other.length}</Badge>}
    </div>
  );
}

function ProductCard({ r, meta, selected, onClick }: { r: ModelSummary; meta: Meta; selected: boolean; onClick: () => void }) {
  const w = worst(r);
  const mps = meta.marketplaces.filter((m) => m.active);
  return (
    <button onClick={onClick}
      className={cx("text-left rounded-2xl border bg-white p-4 flex flex-col gap-3 cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-14px_rgba(15,23,42,0.35)]",
        selected ? "border-gold ring-2 ring-gold/30" : "border-line")}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-muted truncate">{r.category || "Kategorisiz"}</span>
        <span className="num text-[12px] text-muted">{r.code}</span>
      </div>
      <ProductImage url={r.image_url} w={240} h={180} className="w-full h-44 rounded-xl border border-line" alt={r.name} />
      <h3 className="font-semibold leading-snug line-clamp-2 min-h-[2.6em]" title={r.name}>{r.name}</h3>
      <div className="flex items-end justify-between">
        <div>
          <div className="text-[12px] text-muted">Maliyet</div>
          <div className="num text-[20px] font-semibold">{r.maliyet.maliyet ? fmtTL(r.maliyet.maliyet) : "—"}</div>
        </div>
        {w ? <MarginPill v={w.mevcut_marj!} target={r.hedef_marj} code={w.code} /> : <span className="text-[12px] text-muted">satış fiyatı yok</span>}
      </div>
      <div className="rounded-xl bg-slate-50 px-3 py-2 space-y-1">
        {mps.map((m) => {
          const s = r.mp[m.code];
          return (
            <div key={m.code} className="flex items-center justify-between text-[13px]">
              <span className="flex items-center gap-1.5 text-ink-2"><MpLogo code={m.code} size={16} className="!rounded" />{m.name}</span>
              <span className="num font-medium">{s?.onerilen ? fmtTL(s.onerilen) : "—"}</span>
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-muted">{r.packages.length ? `${r.packages.join(" + ")} desi` : "desi yok"}</span>
        <StatusBadges r={r} />
      </div>
    </button>
  );
}

function NewProductModal({ open, meta, defaultCategory, onClose, onCreated }:
  { open: boolean; meta: Meta; defaultCategory: string; onClose: () => void; onCreated: (id: number) => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [kind, setKind] = useState<"uretim" | "fason">("uretim");
  const [alis, setAlis] = useState<number | null>(null);
  const [packages, setPackages] = useState<(number | null)[]>([null]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) { setName(""); setCategory(defaultCategory); setKind("uretim"); setAlis(null); setPackages([null]); }
  }, [open, defaultCategory]);
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!name.trim()) return toast("err", "Ürün adı girin");
    setBusy(true);
    try {
      const r = await api.post<{ id: number }>("/api/models", {
        name: name.trim(), category: category.trim(), kind, alis_fiyati: kind === "fason" ? alis : null,
        packages: packages.filter((p): p is number => p != null && p > 0), items: [],
      });
      onCreated(r.id);
    } catch (x) { toast("err", (x as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Yeni ürün"
      footer={<><Button onClick={onClose}>Vazgeç</Button><Button variant="primary" loading={busy} onClick={() => submit()}>Oluştur ve reçeteye geç</Button></>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Ürün adı"><input autoFocus className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="ör. Dilek 5 Raflı Kitaplık - Beyaz" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kategori">
            <input list="new-cats" className="field" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Seçin veya yazın" />
            <datalist id="new-cats">{meta.categories.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Tür">
            <select className="field" value={kind} onChange={(e) => setKind(e.target.value as "uretim" | "fason")}>
              <option value="uretim">Kendi üretim (reçeteli)</option>
              <option value="fason">Fason (alış fiyatlı)</option>
            </select>
          </Field>
        </div>
        {kind === "fason" && <Field label="Alış fiyatı (KDV hariç)"><NumInput value={alis} onChange={setAlis} suffix="₺" /></Field>}
        <Field label="Kargo paketleri (desi)" hint="Ürün birden fazla koliyle gidiyorsa her koli için ayrı desi girin. Sonradan değiştirilebilir.">
          <div className="flex flex-wrap items-center gap-2">
            {packages.map((p, i) => (
              <div key={i} className="w-24"><NumInput ariaLabel={`${i + 1}. koli desi`} value={p} onChange={(v) => setPackages(packages.map((x, j) => (j === i ? v : x)))} digits={2} /></div>
            ))}
            <Button size="sm" type="button" icon={<Plus className="size-3.5" />} onClick={() => setPackages([...packages, null])}>Koli</Button>
          </div>
        </Field>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

interface ImportResult {
  uygulandi: boolean; yeni: number; guncellenen: number; recete_urun: number; recete_kalem: number;
  hatalar: { sayfa: string; satir: number; mesaj: string }[]; uyarilar: { sayfa: string; satir: number; mesaj: string }[];
  ornek: { satir: number; islem: string; kod: string | null; ad: string; kategori: string; kalem: number | null }[];
}

function ImportModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { reloadMeta } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setFile(null); setRes(null); } }, [open]);
  const preview = async (f: File) => {
    setFile(f); setRes(null); setBusy(true);
    try { setRes(await upload<ImportResult>("/api/import/models", f)); }
    catch (e) { toast("err", (e as Error).message); } finally { setBusy(false); }
  };
  const apply = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const r = await upload<ImportResult>("/api/import/models?apply=1", file);
      if (!r.uygulandi) { setRes(r); return toast("err", "Dosyada hata var, hiçbir şey kaydedilmedi"); }
      toast("ok", `${r.yeni} yeni ürün eklendi, ${r.guncellenen} ürün güncellendi`);
      await reloadMeta();
      onDone();
    } catch (e) { toast("err", (e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Excel'den ürün yükle" wide
      footer={<>
        <Button onClick={onClose}>Kapat</Button>
        <Button variant="success" disabled={!res || res.hatalar.length > 0 || busy || (res.yeni + res.guncellenen + res.recete_urun === 0)} loading={busy && !!res} onClick={apply}>
          Uygula
        </Button>
      </>}>
      <div className="space-y-4">
        <ol className="grid sm:grid-cols-3 gap-3 text-[14px]">
          <li className="rounded-xl border border-line p-3">
            <div className="font-semibold mb-1">1. Şablonu indirin</div>
            <p className="text-muted text-[13px] mb-2">Ürünler + Reçete sayfaları, hammadde ve koli listeleriyle birlikte.</p>
            <Button size="sm" icon={<Download className="size-3.5" />} onClick={() => { window.location.href = "/api/export/models.xlsx?sablon=1"; }}>Boş şablon</Button>
          </li>
          <li className="rounded-xl border border-line p-3">
            <div className="font-semibold mb-1">2. Doldurun</div>
            <p className="text-muted text-[13px]">Mevcut ürünleri toplu düzenlemek için "Excel'e aktar" ile indirip aynı dosyayı geri yükleyin (koda göre güncellenir).</p>
          </li>
          <li className="rounded-xl border border-gold/50 bg-gold-soft/40 p-3">
            <div className="font-semibold mb-1">3. Yükleyin</div>
            <p className="text-muted text-[13px] mb-2">Önce önizleme gösterilir; onaylayınca kaydedilir.</p>
            <input ref={fileRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => e.target.files?.[0] && preview(e.target.files[0])} />
            <Button size="sm" variant="primary" icon={<Upload className="size-3.5" />} loading={busy && !res} onClick={() => { if (fileRef.current) { fileRef.current.value = ""; fileRef.current.click(); } }}>Dosya seç</Button>
          </li>
        </ol>
        {file && <p className="text-[13px] text-muted flex items-center gap-1.5"><FileSpreadsheet className="size-4" />{file.name}</p>}
        {res && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Badge tone="green">{res.yeni} yeni ürün</Badge>
              <Badge tone="blue">{res.guncellenen} güncellenecek</Badge>
              <Badge tone="gold">{res.recete_urun} ürünün reçetesi · {res.recete_kalem} kalem</Badge>
              {res.hatalar.length > 0 ? <Badge tone="red"><CircleX className="size-3" />{res.hatalar.length} hata</Badge> : <Badge tone="green"><CircleCheck className="size-3" />Hata yok</Badge>}
              {res.uyarilar.length > 0 && <Badge tone="amber">{res.uyarilar.length} uyarı</Badge>}
            </div>
            {res.hatalar.length > 0 && <IssueTable title="Hatalar — düzeltip dosyayı tekrar seçin" tone="red" items={res.hatalar} />}
            {res.uyarilar.length > 0 && <IssueTable title="Uyarılar (yüklemeyi engellemez)" tone="amber" items={res.uyarilar} />}
            {res.ornek.length > 0 && (
              <div className="border border-line rounded-xl overflow-hidden">
                <div className="max-h-[32vh] overflow-auto scroll-thin">
                  <table className="tbl text-[14px]">
                    <thead><tr><th>Satır</th><th>İşlem</th><th>Kod</th><th>Ürün</th><th>Kategori</th><th className="text-right">Reçete kalemi</th></tr></thead>
                    <tbody>{res.ornek.map((o) => (
                      <tr key={o.satir}>
                        <td className="num text-muted">{o.satir}</td>
                        <td>{o.islem === "yeni" ? <Badge tone="green">Yeni</Badge> : <Badge tone="blue">Güncelle</Badge>}</td>
                        <td className="num">{o.kod ?? "—"}</td><td className="font-medium">{o.ad}</td><td>{o.kategori}</td>
                        <td className="num text-right">{o.kalem ?? "değişmez"}</td>
                      </tr>))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

function IssueTable({ title, tone, items }: { title: string; tone: "red" | "amber"; items: { sayfa: string; satir: number; mesaj: string }[] }) {
  return (
    <div className={cx("rounded-xl border overflow-hidden", tone === "red" ? "border-red-200" : "border-amber-200")}>
      <div className={cx("px-3 py-2 text-[13px] font-semibold", tone === "red" ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn")}>{title}</div>
      <div className="max-h-[24vh] overflow-auto scroll-thin">
        <table className="tbl text-[13px]"><tbody>{items.map((h, i) => (
          <tr key={i}><td className="whitespace-nowrap text-muted w-36">{h.sayfa} · satır {h.satir}</td><td>{h.mesaj}</td></tr>
        ))}</tbody></table>
      </div>
    </div>
  );
}
