import { Eye } from 'lucide-react';
import { useMemo, useState } from 'react';
import { STORES, type Store } from '../../server/domain.ts';
import type { CatalogRow, PriceRequest, Session } from './api.ts';
import { Modal, Notice, parseTl, StoreLogo } from './ui.tsx';

type Mode = 'sabit' | 'yuzde' | 'tutar' | 'en-dusuk' | 'buybox';
type Rounding = 'yok' | 'tam' | '90' | '99';

const MODES: Array<{ id: Mode; label: string; help: string }> = [
  { id: 'sabit', label: 'Sabit fiyat', help: 'Seçili mağazaların hepsine aynı fiyat (pazaryeri farkları uygulanabilir).' },
  { id: 'yuzde', label: 'Yüzde artır / azalt', help: 'Her ilanın kendi fiyatından; azaltmak için eksi yazın (ör. -5).' },
  { id: 'tutar', label: 'TL artır / azalt', help: 'Her ilanın fiyatına eklenir; azaltmak için eksi yazın.' },
  { id: 'en-dusuk', label: 'En düşüğe eşitle', help: 'Ürünün satıştaki en düşük fiyatı bütün seçili mağazalara.' },
  { id: 'buybox', label: "Buybox'a göre", help: "Buybox'ı kaybedilen ilanlarda buybox fiyatının altına iner (taban fiyat korunur)." },
];

/** Yuvarlama: tam TL, ,90 ya da ,99 ile biten fiyat. */
export function roundPrice(k: number, mode: Rounding): number {
  if (mode === 'yok') return Math.round(k);
  const whole = Math.round(k / 100) * 100;
  if (mode === 'tam') return whole;
  return whole - (mode === '90' ? 10 : 1);
}

export function BulkModal({ session, rows, rules, onClose, onPreview }: { session: Session; rows: CatalogRow[]; rules: Record<string, number>; onClose: () => void; onPreview: (reqs: PriceRequest[]) => void }) {
  const stores = useMemo(() => STORES.filter((s) => rows.some((r) => r.listings.some((l) => l.store === s && l.canWrite))), [rows]);
  const [mode, setMode] = useState<Mode>('yuzde');
  const [value, setValue] = useState('');
  const [chosen, setChosen] = useState<Set<Store>>(new Set(stores));
  const [useRules, setUseRules] = useState(true);
  const [rounding, setRounding] = useState<Rounding>('90');
  const [undercut, setUndercut] = useState('1');
  const hasRules = stores.some((s) => rules[s]);

  const plan = useMemo(() => {
    const reqs: PriceRequest[] = [];
    let skipped = 0;
    const num = Number(value.replace(',', '.'));
    const fixed = parseTl(value);
    const step = parseTl(undercut) ?? 0;
    for (const r of rows) {
      for (const l of r.listings) {
        if (!chosen.has(l.store)) continue;
        if (!l.canWrite || l.writeBlock || l.salePrice === null) {
          skipped++;
          continue;
        }
        const markup = useRules ? 1 + (rules[l.store] ?? 0) / 100 : 1;
        let next: number | null = null;
        if (mode === 'sabit' && fixed !== null) next = fixed * markup;
        if (mode === 'yuzde' && value.trim() && Number.isFinite(num)) next = l.salePrice * (1 + num / 100);
        if (mode === 'tutar' && value.trim() && Number.isFinite(num)) next = l.salePrice + num * 100;
        if (mode === 'en-dusuk' && r.minSale !== null) next = r.minSale * markup;
        if (mode === 'buybox') {
          const bb = l.buybox;
          if (!bb || bb.rank == null || bb.rank <= 1 || bb.buyboxPrice === null || bb.buyboxPrice >= l.salePrice) continue;
          next = bb.buyboxPrice - step;
          if (r.minPrice !== null && next < r.minPrice) next = r.minPrice;
        }
        if (next === null) continue;
        const rounded = roundPrice(next, mode === 'buybox' ? 'yok' : rounding);
        if (rounded <= 0 || rounded === l.salePrice) continue;
        reqs.push({ store: l.store, key: l.key, newSale: rounded, newList: null });
      }
    }
    return { reqs, skipped };
  }, [rows, chosen, mode, value, useRules, rules, rounding, undercut]);

  const needsValue = mode === 'sabit' || mode === 'yuzde' || mode === 'tutar';

  return (
    <Modal
      title={`Toplu fiyat · ${rows.length} ürün`}
      onClose={onClose}
      footer={
        <>
          <span className="hint">{plan.reqs.length} ilanda fiyat değişecek{plan.skipped ? ` · ${plan.skipped} ilan gönderilemez durumda, atlanacak` : ''}</span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            Vazgeç
          </button>
          <button type="button" className="btn btn-primary" disabled={!plan.reqs.length} onClick={() => onPreview(plan.reqs)}>
            <Eye size={18} aria-hidden="true" /> Önizle
          </button>
        </>
      }
    >
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="field-label" style={{ marginBottom: 8 }}>
          Nasıl değişsin?
        </legend>
        <div className="seg" role="group">
          {MODES.map((m) => (
            <button key={m.id} type="button" className="seg-btn" aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
        <p className="hint" style={{ marginTop: 8 }}>
          {MODES.find((m) => m.id === mode)!.help}
        </p>
      </fieldset>

      {needsValue && (
        <label className="field" style={{ maxWidth: 260 }}>
          <span>{mode === 'sabit' ? 'Fiyat (TL)' : mode === 'yuzde' ? 'Yüzde' : 'Tutar (TL)'}</span>
          <input className="input input-money" inputMode="decimal" data-autofocus value={value} onChange={(e) => setValue(e.target.value)} placeholder={mode === 'sabit' ? '1.299,90' : mode === 'yuzde' ? '5 ya da -5' : '50 ya da -50'} />
        </label>
      )}
      {mode === 'buybox' && (
        <label className="field" style={{ maxWidth: 260 }}>
          <span>Buybox fiyatının ne kadar altı (TL)</span>
          <input className="input input-money" inputMode="decimal" value={undercut} onChange={(e) => setUndercut(e.target.value)} />
        </label>
      )}

      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="field-label" style={{ marginBottom: 8 }}>
          Hangi mağazalarda?
        </legend>
        <div className="row">
          {stores.map((s) => (
            <label key={s} className="check" style={{ padding: '4px 10px', border: '1px solid var(--color-border-soft)', borderRadius: 8 }}>
              <input
                type="checkbox"
                checked={chosen.has(s)}
                onChange={() =>
                  setChosen((c) => {
                    const next = new Set(c);
                    if (next.has(s)) next.delete(s);
                    else next.add(s);
                    return next;
                  })
                }
              />
              <StoreLogo store={s} />
              {useRules && (mode === 'sabit' || mode === 'en-dusuk') && rules[s] ? <span className="badge tone-gold">%{rules[s]}</span> : null}
            </label>
          ))}
        </div>
        {stores.length === 0 && <Notice tone="warn">Seçili ürünlerin hiçbir mağazasında fiyat gönderimi açık değil.</Notice>}
      </fieldset>

      {(mode === 'sabit' || mode === 'en-dusuk') && (
        <label className="check">
          <input type="checkbox" checked={useRules} onChange={(e) => setUseRules(e.target.checked)} />
          Pazaryeri farklarını uygula {hasRules ? '' : <span className="hint">(Ayarlar &gt; Pazaryeri farkları'nda tanımlı fark yok)</span>}
        </label>
      )}

      {mode !== 'buybox' && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="field-label" style={{ marginBottom: 8 }}>
            Yuvarlama
          </legend>
          <div className="seg" role="group">
            {(
              [
                ['yok', 'Yok'],
                ['tam', 'Tam TL'],
                ['90', ',90 ile bitsin'],
                ['99', ',99 ile bitsin'],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" className="seg-btn" aria-pressed={rounding === id} onClick={() => setRounding(id)}>
                {label}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {session.demo && <Notice tone="info">Demo modu: fiyatlar hiçbir pazaryerine gitmez.</Notice>}
    </Modal>
  );
}
