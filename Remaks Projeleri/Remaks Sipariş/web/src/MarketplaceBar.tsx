import { LayoutGrid, TriangleAlert } from 'lucide-react';
import type { MarketplaceHealth } from '../../server/board.ts';
import { MARKETPLACES, type Marketplace } from '../../server/domain.ts';
import { Logo } from './App.tsx';
import { MARKETPLACE_NAME } from './view.ts';

/**
 * Siparişler sayfasının pazaryeri seçimi. Yalnızca bağlı mağazalar ve siparişi olanlar gösterilir;
 * bağlı olmayanlar tek bir notta sayılır. Hata veren mağazada uyarı işareti ve açıklaması vardır.
 */
export function MarketplaceBar({
  health,
  orders,
  selected,
  onSelect,
  onOpenConnections,
}: {
  health: MarketplaceHealth[];
  orders: Record<Marketplace, number>;
  selected: Marketplace | null;
  onSelect: (marketplace: Marketplace | null) => void;
  onOpenConnections: () => void;
}) {
  const healthOf = (m: Marketplace) => health.find((h) => h.marketplace === m);
  // Sunucudan yanıt gelmeden hiçbir mağaza gizlenmesin.
  const shown = MARKETPLACES.filter((m) => health.length === 0 || healthOf(m)?.configured || orders[m] > 0 || m === selected);
  const offCount = health.filter((h) => !h.configured).length;
  const total = MARKETPLACES.reduce((sum, m) => sum + orders[m], 0);

  return (
    <div className="market-bar" role="group" aria-label="Pazaryeri">
      <button type="button" className="market-chip" aria-pressed={selected === null} onClick={() => onSelect(null)}>
        <span className="logo-all"><LayoutGrid size={16} aria-hidden="true" /></span>
        <span className="market-chip-name">Tümü</span>
        <b>{total}</b>
      </button>
      {shown.map((m) => {
        const h = healthOf(m);
        const broken = h?.configured && (h.state === 'error' || h.stale);
        return (
          <button
            key={m}
            type="button"
            className={`market-chip ${broken ? 'has-problem' : ''}`}
            aria-pressed={selected === m}
            onClick={() => onSelect(selected === m ? null : m)}
            title={broken ? `${MARKETPLACE_NAME[m]}: ${h?.lastError ?? 'Veri güncel değil'}` : MARKETPLACE_NAME[m]}
          >
            <Logo code={m} name="" size={22} />
            <span className="market-chip-name">{MARKETPLACE_NAME[m]}</span>
            <b>{orders[m]}</b>
            {broken && <TriangleAlert size={15} className="market-chip-warn" aria-label="Bağlantı sorunu" />}
          </button>
        );
      })}
      {offCount > 0 && (
        <button type="button" className="link-btn market-off" onClick={onOpenConnections}>
          {offCount} mağaza bağlı değil
        </button>
      )}
    </div>
  );
}
