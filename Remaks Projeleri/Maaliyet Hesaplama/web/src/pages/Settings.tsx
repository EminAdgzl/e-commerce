import { useState } from "react";
import { Save, Info } from "lucide-react";
import { api, canDo } from "../api.ts";
import { useApp, PageHeader } from "../App.tsx";
import { Button, Card, Field, NumInput, useToast } from "../ui.tsx";
import type { Settings } from "../../../shared/types.ts";

export function SettingsPage() {
  const { me, meta, reloadMeta } = useApp();
  const toast = useToast();
  const [s, setS] = useState<Settings>(meta.settings);
  const [busy, setBusy] = useState(false);
  const canEdit = canDo(me, "yonetici"), canVat = canDo(me, "superadmin");
  const pct = (k: keyof Settings) => ({ value: (s[k] as number) * 100, onChange: (v: number | null) => setS({ ...s, [k]: (v ?? 0) / 100 }), suffix: "%", digits: 2 });
  const dirty = JSON.stringify(s) !== JSON.stringify(meta.settings);
  const save = async () => {
    setBusy(true);
    try {
      const body: Partial<Settings> = { paketleme_orani: s.paketleme_orani, iade_orani: s.iade_orani, hedef_marj: s.hedef_marj, yuvarlama: s.yuvarlama };
      if (canVat) Object.assign(body, { satis_kdv: s.satis_kdv, gider_kdv: s.gider_kdv, gider_kdv_indirilir: s.gider_kdv_indirilir, stopaj: s.stopaj });
      await api.put("/api/settings", body);
      toast("ok", "Ayarlar kaydedildi — tüm fiyatlar yeniden hesaplandı");
      await reloadMeta();
    } catch (e) { toast("err", (e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="pb-10">
      <PageHeader title="Ayarlar" sub="Tüm ürünlere uygulanan genel oranlar. Model ve pazaryeri bazında ayrıca değiştirilebilir."
        actions={canEdit && <Button variant="success" icon={<Save className="size-4" />} disabled={!dirty} loading={busy} onClick={save}>Kaydet</Button>} />
      <div className="px-6 grid grid-cols-1 xl:grid-cols-2 gap-5">
        <Card title="Maliyet oranları">
          <fieldset disabled={!canEdit} className="grid grid-cols-2 gap-4">
            <Field label="Paketleme işçiliği" hint="Ara toplam üzerine (Excel'deki %20)"><NumInput {...pct("paketleme_orani")} disabled={!canEdit} /></Field>
            <Field label="İade payı" hint="Ara toplam üzerine (Excel'deki %5)"><NumInput {...pct("iade_orani")} disabled={!canEdit} /></Field>
          </fieldset>
          <p className="text-[13px] text-muted mt-3 flex gap-1.5"><Info className="size-3.5 mt-0.5 shrink-0" />Eski Excel'deki %25 bir maliyet değil kârdı; sistemde kâr yalnızca hedef marjdan gelir.</p>
        </Card>
        <Card title="Fiyatlandırma">
          <fieldset disabled={!canEdit} className="grid grid-cols-2 gap-4">
            <Field label="Hedef kâr marjı" hint="Net kâr ÷ KDV hariç satış"><NumInput {...pct("hedef_marj")} disabled={!canEdit} /></Field>
            <Field label="Fiyat yuvarlama" hint="Önerilen fiyat yukarı yuvarlanır">
              <select className="field" value={s.yuvarlama} onChange={(e) => setS({ ...s, yuvarlama: e.target.value as Settings["yuvarlama"] })}>
                <option value="990">…9,90 (1.239,90)</option><option value="90">…,90 (1.234,90)</option><option value="tam">Tam sayı (1.235)</option><option value="yok">Yuvarlama yok</option>
              </select>
            </Field>
          </fieldset>
          <p className="text-[13px] text-muted mt-3">Örnek: %20 marj → 1.000 TL KDV hariç satışta 200 TL net kâr (komisyon, kargo, hizmet, stopaj ve maliyet düşüldükten sonra).</p>
        </Card>
        <Card title="Vergi" className="xl:col-span-2">
          {!canVat && <p className="text-[13px] text-muted mb-3">Bu alanları yalnızca Süper Admin değiştirebilir.</p>}
          <fieldset disabled={!canVat} className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Field label="Satış KDV" hint="Tüm ürünler"><NumInput {...pct("satis_kdv")} disabled={!canVat} /></Field>
            <Field label="Gider KDV" hint="Komisyon, kargo, hizmet"><NumInput {...pct("gider_kdv")} disabled={!canVat} /></Field>
            <Field label="E-ticaret stopajı" hint="KDV hariç satış üzerinden"><NumInput {...pct("stopaj")} disabled={!canVat} /></Field>
            <Field label="Gider KDV'si" hint="Muhasebeciye teyit ettirin">
              <select className="field" value={s.gider_kdv_indirilir ? "1" : "0"} onChange={(e) => setS({ ...s, gider_kdv_indirilir: e.target.value === "1" })}>
                <option value="1">İndirilir (KDV hariç sayılır)</option><option value="0">İndirilemez (maliyete eklenir)</option>
              </select>
            </Field>
          </fieldset>
        </Card>
      </div>
    </div>
  );
}
