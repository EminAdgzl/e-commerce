import { useMemo, useState } from "react";
import { Plus, Trash2, ArrowUp, ArrowDown, ClipboardPaste, Info } from "lucide-react";
import { useApp } from "../App.tsx";
import { Badge, Button, Modal, NumInput, cx, useToast } from "../ui.tsx";
import { itemQty, itemTotal, itemUnitPrice, fmtTL, fmtPct } from "../../../shared/pricing.ts";
import { formatOlcu, inferType, parseOlcu, parsePasted } from "../../../shared/recipe.ts";
import type { ItemType, RecipeItem } from "../../../shared/types.ts";
import { useMaps } from "../calc.ts";
import { fmtNum } from "../api.ts";

const TYPE: Record<ItemType, { label: string; cls: string }> = {
  parca: { label: "Levha", cls: "bg-amber-100 text-amber-800" },
  metal: { label: "Metal", cls: "bg-slate-200 text-slate-700" },
  hirdavat: { label: "Hırd.", cls: "bg-blue-100 text-blue-800" },
  koli: { label: "Koli", cls: "bg-orange-100 text-orange-800" },
  diger: { label: "Diğer", cls: "bg-violet-100 text-violet-800" },
};

const blank = (type: ItemType, name = ""): RecipeItem => ({
  name, type, material_id: null, unit: type === "parca" ? "m2" : type === "metal" ? "m" : "adet",
  en: null, boy: null, miktar: null, adet: 1, unit_price: 0, bant_m: 0, koli_code: null,
});

export function RecipeEditor({ items, onChange, paketleme, iade }: {
  items: RecipeItem[]; onChange: (v: RecipeItem[]) => void; paketleme: number; iade: number;
}) {
  const { meta } = useApp();
  const maps = useMaps(meta);
  const [pasting, setPasting] = useState(false);
  const bantId = meta.settings.bant_material_id;
  const bantPrice = bantId != null ? maps.mats.get(bantId)?.price ?? 0 : 0;
  const sunta = meta.materials.find((m) => m.name.startsWith("Suntalem"));
  const matsByUnit = useMemo(() => ({
    m2: meta.materials.filter((m) => m.unit === "m2"),
    m: meta.materials.filter((m) => m.unit === "m" && m.id !== bantId),
    adet: meta.materials.filter((m) => m.unit === "adet"),
  }), [meta.materials, bantId]);

  const upd = (i: number, patch: Partial<RecipeItem>) => onChange(items.map((x, j) => {
    if (j !== i) return x;
    const n = { ...x, ...patch };
    return { ...n, type: patch.type ?? inferType(n) };
  }));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const a = [...items];
    [a[i], a[j]] = [a[j], a[i]];
    onChange(a);
  };
  const add = (type: ItemType) => {
    const it = blank(type, type === "hirdavat" ? "HIRDAVAT" : type === "koli" ? "KOLİ" : "");
    if (type === "parca" && sunta) it.material_id = sunta.id;
    onChange([...items, it]);
  };

  const rows = items.map((it) => ({ it, qty: itemQty(it), up: itemUnitPrice(it, maps.mats, maps.koli), bant: (it.bant_m || 0) * bantPrice, total: itemTotal(it, maps.mats, maps.koli, bantPrice) }));
  const ara = rows.reduce((s, r) => s + r.total, 0);
  const pak = ara * paketleme, iad = ara * iade;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p className="text-[13px] text-muted flex items-center gap-1.5"><Info className="size-3.5" />
          Ölçü: <b className="text-ink-2 num">67,1*29,8</b> → m² · <b className="text-ink-2 num">114,5</b> → metre · boş → adet. Bant parça başı metredir.
        </p>
        <Button size="sm" icon={<ClipboardPaste className="size-3.5" />} onClick={() => setPasting(true)}>Excel'den yapıştır</Button>
      </div>
      <div className="overflow-auto scroll-thin border border-line rounded-xl">
        <table className="tbl text-[14px] min-w-[1120px]">
          <thead>
            <tr>
              <th className="w-[62px]" />
              <th>Kalem</th>
              <th className="w-[120px]">Ölçü (cm)</th>
              <th className="text-right w-[72px]">Adet</th>
              <th className="w-[200px]">Hammadde / koli</th>
              <th className="text-right w-[104px]">Birim fiyat</th>
              <th className="text-right w-[84px]" title="Parça başına bant metresi">Bant m</th>
              <th className="text-right !bg-slate-100 w-[90px]">Miktar</th>
              <th className="text-right !bg-slate-100 w-[96px]" title={`Bant: ${fmtTL(bantPrice)}/m`}>Bant tutarı</th>
              <th className="text-right w-[110px]">Toplam</th>
              <th className="w-[84px]" />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ it, qty, up, bant, total }, i) => {
              const linked = it.material_id != null || (it.type === "koli" && !!it.koli_code && maps.koli.get(it.koli_code)?.price != null);
              const perPiece = it.adet ? (it.bant_m || 0) / it.adet : 0;
              const matVal = it.koli_code ? `k:${it.koli_code}` : it.material_id != null ? `m:${it.material_id}` : "";
              const unitMismatch = it.material_id != null && maps.mats.get(it.material_id)?.unit !== it.unit;
              const noSize = it.type !== "hirdavat" && it.type !== "koli" && it.type !== "diger";
              return (
                <tr key={i}>
                  <td>
                    <select aria-label="Tip" value={it.type} onChange={(e) => upd(i, { type: e.target.value as ItemType })}
                      className={cx("appearance-none text-center text-[12px] font-semibold rounded-md px-1.5 py-0.5 cursor-pointer w-full min-w-[56px]", TYPE[it.type].cls)}>
                      {Object.entries(TYPE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </select>
                  </td>
                  <td><input aria-label="Kalem adı" className="cell-input font-medium min-w-[170px]" value={it.name} placeholder="ör. RAF" onChange={(e) => upd(i, { name: e.target.value })} /></td>
                  <td>{noSize ? <OlcuInput item={it} onChange={(p) => upd(i, p)} /> : <span className="text-muted px-2">—</span>}</td>
                  <td><NumInput cell className="min-w-[56px]" ariaLabel="Adet" value={it.adet}
                    onChange={(v) => { const a = v ?? 0; upd(i, { adet: a, bant_m: Math.round(perPiece * a * 1000) / 1000 }); }} digits={3} /></td>
                  <td>
                    <select aria-label="Hammadde veya koli" className={cx("cell-input min-w-[190px]", unitMismatch && "!text-warn")} value={matVal}
                      title={unitMismatch ? "Hammaddenin birimi ölçüyle uyuşmuyor" : undefined}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (!v) return upd(i, { material_id: null, koli_code: null });
                        if (v.startsWith("k:")) {
                          const k = maps.koli.get(v.slice(2));
                          return upd(i, { koli_code: v.slice(2), material_id: null, unit: "adet", en: null, boy: null, type: "koli", unit_price: k?.price ?? it.unit_price });
                        }
                        const m = maps.mats.get(Number(v.slice(2)))!;
                        upd(i, { material_id: m.id, koli_code: null, unit: m.unit, ...(m.unit === "adet" ? { en: null, boy: null } : {}) });
                      }}>
                      <option value="">— elle fiyat —</option>
                      {it.type === "koli" ? (
                        <optgroup label="Koliler">{meta.koli.map((k) => <option key={k.code} value={`k:${k.code}`}>{k.code}{k.name ? ` · ${k.name}` : ""} ({fmtNum(k.price ?? 0)} ₺)</option>)}</optgroup>
                      ) : (<>
                        <optgroup label="m² (levha)">{matsByUnit.m2.map((m) => <option key={m.id} value={`m:${m.id}`}>{m.name} ({fmtNum(m.price)} ₺)</option>)}</optgroup>
                        <optgroup label="metre (profil, tel)">{matsByUnit.m.map((m) => <option key={m.id} value={`m:${m.id}`}>{m.name} ({fmtNum(m.price)} ₺)</option>)}</optgroup>
                        <optgroup label="adet">{matsByUnit.adet.map((m) => <option key={m.id} value={`m:${m.id}`}>{m.name} ({fmtNum(m.price)} ₺)</option>)}</optgroup>
                      </>)}
                    </select>
                  </td>
                  <td>
                    {linked
                      ? <div className="num text-right px-2 text-ink-2" title="Fiyat Hammaddeler / Koliler listesinden gelir">{fmtNum(up)}</div>
                      : <NumInput cell className="min-w-[88px]" ariaLabel="Birim fiyat" value={it.unit_price} onChange={(v) => upd(i, { unit_price: v ?? 0 })} digits={4} />}
                  </td>
                  <td>
                    {it.type === "parca"
                      ? <NumInput cell className="min-w-[70px]" ariaLabel="Bant metre (parça başı)" value={perPiece || null} placeholder="0"
                          onChange={(v) => upd(i, { bant_m: Math.round((v ?? 0) * (it.adet || 0) * 1000) / 1000 })} digits={3} />
                      : <span className="text-muted px-2">—</span>}
                  </td>
                  <td className="num text-right bg-slate-50 text-ink-2 whitespace-nowrap">{it.unit === "adet" ? "—" : <>{fmtNum(qty, 3)}<span className="text-muted text-[12px] ml-0.5">{it.unit === "m2" ? "m²" : "m"}</span></>}</td>
                  <td className="num text-right bg-slate-50 text-ink-2">{bant ? fmtNum(bant) : "—"}</td>
                  <td className={cx("num text-right font-semibold whitespace-nowrap", total === 0 && "text-warn")}>{fmtTL(total)}</td>
                  <td className="whitespace-nowrap text-right">
                    <button aria-label="Yukarı" onClick={() => move(i, -1)} className="p-1 text-muted hover:text-ink cursor-pointer"><ArrowUp className="size-3.5" /></button>
                    <button aria-label="Aşağı" onClick={() => move(i, 1)} className="p-1 text-muted hover:text-ink cursor-pointer"><ArrowDown className="size-3.5" /></button>
                    <button aria-label="Sil" onClick={() => onChange(items.filter((_, j) => j !== i))} className="p-1 text-muted hover:text-bad cursor-pointer"><Trash2 className="size-3.5" /></button>
                  </td>
                </tr>
              );
            })}
            {items.length === 0 && (
              <tr><td colSpan={11} className="text-center text-muted py-10">
                Reçete boş. Aşağıdan satır ekleyin ya da Excel'deki ürün bloğunu kopyalayıp <b>Excel'den yapıştır</b>'a basın.
              </td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4 mt-3">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => add("parca")}>Levha parça</Button>
          <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => add("metal")}>Profil / metal</Button>
          <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => add("hirdavat")}>Hırdavat</Button>
          <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => add("koli")}>Koli</Button>
          <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => add("diger")}>Diğer</Button>
        </div>
        {/* Excel'deki alt toplam bloğu */}
        <div className="w-[330px] rounded-xl border border-line overflow-hidden text-[14px]">
          <SumRow k="Toplam" v={ara} strong />
          <SumRow k={`Paketleme işçiliği ${fmtPct(paketleme, 0)}`} v={pak} />
          <SumRow k={`İade payı ${fmtPct(iade, 0)}`} v={iad} />
          <div className="flex justify-between px-3 py-2 bg-nav text-white">
            <span className="font-medium">Maliyet</span><span className="num font-semibold text-gold">{fmtTL(ara + pak + iad)}</span>
          </div>
          <div className="flex justify-between px-3 py-1.5 text-[12px] text-muted bg-slate-50" title="Eski Excel'deki genel toplam: Toplam × (1 + %20 + %25 + %5). Sistemde kâr hedef marjdan gelir.">
            <span>Excel genel toplamı (+%25 kâr ile)</span><span className="num">{fmtTL(ara * (1 + paketleme + 0.25 + iade))}</span>
          </div>
        </div>
      </div>

      <PasteModal open={pasting} onClose={() => setPasting(false)} onAdd={(news, replace) => { onChange(replace ? news : [...items, ...news]); setPasting(false); }} />
    </div>
  );
}

function SumRow({ k, v, strong }: { k: string; v: number; strong?: boolean }) {
  return (
    <div className={cx("flex justify-between px-3 py-1.5 border-b border-line", strong && "font-semibold")}>
      <span className={strong ? "" : "text-ink-2"}>{k}</span><span className="num">{fmtTL(v)}</span>
    </div>
  );
}

/** Excel'deki gibi tek kutu: "67,1*29,8" / "114,5" */
function OlcuInput({ item, onChange }: { item: RecipeItem; onChange: (p: Partial<RecipeItem>) => void }) {
  const [txt, setTxt] = useState<string | null>(null);
  const shown = txt ?? formatOlcu(item);
  const invalid = txt != null && parseOlcu(txt) === null;
  const commit = () => {
    if (txt == null) return;
    const p = parseOlcu(txt);
    setTxt(null);
    if (!p) return;
    onChange({ unit: p.unit, en: p.en, boy: p.boy, miktar: null });
  };
  return (
    <input aria-label="Ölçü" inputMode="decimal" placeholder={item.miktar ? `${fmtNum(item.miktar, 3)} (miktar)` : "67,1*29,8"}
      className={cx("cell-input num min-w-[104px]", invalid && "!border-bad")} title={invalid ? "Örnek: 67,1*29,8 veya 114,5" : undefined}
      value={shown} onFocus={(e) => { setTxt(formatOlcu(item)); e.target.select(); }} onChange={(e) => setTxt(e.target.value)}
      onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}

function PasteModal({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (items: RecipeItem[], replace: boolean) => void }) {
  const { meta } = useApp();
  const maps = useMaps(meta);
  const toast = useToast();
  const [text, setText] = useState("");
  const [replace, setReplace] = useState(false);
  const bantId = meta.settings.bant_material_id;
  const bantPrice = bantId != null ? maps.mats.get(bantId)?.price ?? 0 : 0;
  const res = useMemo(() => text.trim() ? parsePasted(text, meta.materials, new Set(meta.koli.map((k) => k.code)), bantId) : null, [text, meta, bantId]);
  const total = res ? res.items.reduce((s, it) => s + itemTotal(it, maps.mats, maps.koli, bantPrice), 0) : 0;
  return (
    <Modal open={open} onClose={onClose} title="Excel'den yapıştır" wide
      footer={<>
        <label className="mr-auto flex items-center gap-2 text-[14px] cursor-pointer"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />Mevcut kalemleri sil, bunlarla değiştir</label>
        <Button onClick={onClose}>Vazgeç</Button>
        <Button variant="primary" disabled={!res?.items.length} onClick={() => { onAdd(res!.items, replace); setText(""); toast("ok", `${res!.items.length} kalem eklendi — kontrol edip Kaydet'e basın`); }}>
          {res?.items.length ?? 0} kalemi ekle
        </Button>
      </>}>
      <div className="space-y-3">
        <p className="text-[14px] text-ink-2">
          Maliyet Excel'inizde ürün bloğundaki satırları (<b>RAF</b>'tan <b>KOLİ</b>'ye kadar, tüm sütunlarıyla) seçip <b>Ctrl+C</b> yapın, aşağıya <b>Ctrl+V</b> ile yapıştırın.
          Ölçü, bant, adet ve fiyat okunur; aynı fiyatlı hammadde (Suntalem, profil, arkalık…) ve koli kodu otomatik bağlanır. TOPLAM ve % satırları atlanır.
        </p>
        <textarea autoFocus className="field num min-h-[140px] text-[13px]" placeholder={"RAF\t67,1*29,8\t67,1\t29,8\t0,800\t0,67\t4\t373,69\t15,00\t\t40,20\tTL 339,09"}
          value={text} onChange={(e) => setText(e.target.value)} />
        {res && (
          <div className="border border-line rounded-xl overflow-hidden">
            <div className="max-h-[34vh] overflow-auto scroll-thin">
              <table className="tbl text-[13px]">
                <thead><tr><th>Tip</th><th>Kalem</th><th>Ölçü</th><th className="text-right">Adet</th><th>Bağlandı</th><th className="text-right">Fiyat</th><th className="text-right">Bant/parça</th><th className="text-right">Toplam</th></tr></thead>
                <tbody>{res.items.map((it, i) => (
                  <tr key={i}>
                    <td><span className={cx("rounded-md px-1.5 py-0.5 text-[12px] font-semibold", TYPE[it.type].cls)}>{TYPE[it.type].label}</span></td>
                    <td className="font-medium">{it.name}</td>
                    <td className="num">{formatOlcu(it) || "—"}</td>
                    <td className="num text-right">{fmtNum(it.adet)}</td>
                    <td>{it.koli_code ? <Badge tone="gold">Koli {it.koli_code}</Badge> : it.material_id ? <Badge tone="green">{maps.mats.get(it.material_id)?.name}</Badge> : <span className="text-muted">elle fiyat</span>}</td>
                    <td className="num text-right whitespace-nowrap">
                      {(() => {
                        const cur = itemUnitPrice(it, maps.mats, maps.koli);
                        return Math.abs(cur - it.unit_price) > 0.011 && it.unit_price > 0
                          ? <span title="Excel'deki fiyat → sistemdeki güncel fiyat"><s className="text-muted mr-1">{fmtNum(it.unit_price)}</s><b className="text-accent">{fmtNum(cur)}</b></span>
                          : fmtNum(cur);
                      })()}
                    </td>
                    <td className="num text-right">{it.bant_m ? fmtNum(it.bant_m / it.adet, 3) : "—"}</td>
                    <td className="num text-right font-medium">{fmtTL(itemTotal(it, maps.mats, maps.koli, bantPrice))}</td>
                  </tr>))}
                </tbody>
                <tfoot><tr><td colSpan={7} className="text-right font-semibold px-2.5 py-2">Toplam</td><td className="num text-right font-semibold px-2.5">{fmtTL(total)}</td></tr></tfoot>
              </table>
            </div>
            {res.skipped.length > 0 && <p className="px-3 py-2 text-[12px] text-muted border-t border-line">Atlanan satırlar: {res.skipped.slice(0, 6).join(" · ")}{res.skipped.length > 6 ? " …" : ""}</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}
