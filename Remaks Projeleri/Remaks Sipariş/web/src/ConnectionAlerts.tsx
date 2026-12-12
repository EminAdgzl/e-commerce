import { KeyRound, PlugZap } from 'lucide-react';
import type { MarketplaceHealth } from '../../server/board.ts';
import { downStores, formatDownFor } from './connectionAlert.ts';
import { formatFull, MARKETPLACE_NAME } from './view.ts';

/**
 * Bağlantısı kopan mağazalar her sayfanın en üstünde, kapatılamaz biçimde görünür: siparişleri gelmeyen bir mağaza
 * fark edilmezse sipariş kaçar. Her kartta ne zamandır koptuğu, sebebi ve ne yapılacağı yazar.
 */
export function ConnectionAlerts({
  health,
  now,
  isAdmin,
  onOpenConnections,
}: {
  health: MarketplaceHealth[];
  now: number;
  isAdmin: boolean;
  onOpenConnections: () => void;
}) {
  const down = downStores(health);
  if (down.length === 0) return null;
  return (
    <section className="conn-alerts" aria-label="Kopan pazaryeri bağlantıları">
      {down.map((d) => (
        <div key={d.marketplace} className="conn-alert" role="alert">
          <PlugZap size={22} aria-hidden="true" className="conn-alert-icon" />
          <img className="logo" src={`/logos/${d.marketplace}.png`} alt="" width={32} height={32} />
          <div className="conn-alert-body">
            <strong className="conn-alert-title">
              {MARKETPLACE_NAME[d.marketplace]} siparişleri {d.since ? formatDownFor(d.since, now) : 'bir süredir'} panele gelmiyor
            </strong>
            <span>{d.cause}</span>
            <span>
              <strong>Ne yapmalı:</strong> {d.fix}
              {!isAdmin && d.needsAction && ' Bunu panel yöneticisi yapabilir; ona haber verin.'}
            </span>
            <span className="conn-alert-meta">
              {d.lastSuccessAt
                ? `Ekrandaki ${MARKETPLACE_NAME[d.marketplace]} siparişleri ${formatFull(d.lastSuccessAt)} tarihli; sonrasında gelenler görünmüyor.`
                : 'Bu mağazadan hiç sipariş çekilemedi.'}
            </span>
          </div>
          {isAdmin && d.needsAction && (
            <button type="button" className="btn conn-alert-btn" onClick={onOpenConnections}>
              <KeyRound size={18} aria-hidden="true" /> API bağlantılarını aç
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
