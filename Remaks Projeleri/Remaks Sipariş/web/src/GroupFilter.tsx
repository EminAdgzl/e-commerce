import { PRODUCTION_GROUPS, type ProductionGroup } from '../../server/domain.ts';
import { GROUP_LABEL } from './view.ts';

/**
 * Stok kodu önekine göre üretim grubu seçimi: Tümü, Demirhane, Modüler, Fason, Diğer.
 * Sayı verilen düğmenin altında o grubun adedi ya da sipariş sayısı yazar.
 */
export function GroupFilter({
  value,
  onChange,
  counts,
  large = false,
}: {
  value: ProductionGroup | null;
  onChange: (group: ProductionGroup | null) => void;
  counts?: Partial<Record<ProductionGroup | 'ALL', string>>;
  large?: boolean;
}) {
  const options: Array<{ key: ProductionGroup | null; label: string; count?: string }> = [
    { key: null, label: 'Tümü', count: counts?.ALL },
    ...PRODUCTION_GROUPS.map((g) => ({ key: g, label: GROUP_LABEL[g], count: counts?.[g] })),
  ];
  return (
    <div className={`seg group-filter ${large ? 'seg-large' : ''}`} role="group" aria-label="Üretim grubu">
      {options.map((o) => (
        <button key={o.key ?? 'ALL'} type="button" className={o.key ? `group-${o.key.toLowerCase()}` : undefined} aria-pressed={value === o.key} onClick={() => onChange(o.key)}>
          {o.label}
          {o.count !== undefined && <small>{o.count}</small>}
        </button>
      ))}
    </div>
  );
}
