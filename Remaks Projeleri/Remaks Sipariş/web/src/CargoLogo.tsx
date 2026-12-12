import { cargoProviderName, type CargoProviderCode } from '../../server/domain.ts';

/** Kargo firmalarının kendi sitelerinden alınan logolar (web/public/cargo). Logosu olmayan firma harfli rozetle gösterilir. */
const LOGO_FILE: Partial<Record<CargoProviderCode, string>> = {
  TEXMP: 'TEXMP.png',
  ARASMP: 'ARASMP.svg',
  YKMP: 'YKMP.svg',
  SURATMP: 'SURATMP.png',
  DHLECOMMP: 'DHLECOMMP.svg',
  PTTMP: 'PTTMP.png',
  KOLAYGELSINMP: 'KOLAYGELSINMP.svg',
};

const BADGE: Partial<Record<CargoProviderCode, { text: string; bg: string }>> = {
  CEVAMP: { text: 'CEVA', bg: '#0b2a6f' },
  HOROZMP: { text: 'HOROZ', bg: '#c8102e' },
};

/**
 * Logo sabit yükseklikte bir kutuda durur; geniş ve dar logolar aynı satır hizasında görünür.
 * `name` pazaryerinin verdiği addır; kodu bilinmeyen firmada yazı gösterilir.
 */
export function CargoLogo({ code, name, height = 22 }: { code: CargoProviderCode | null; name?: string; height?: number }) {
  const label = code ? cargoProviderName(code) : (name ?? 'Kargo yok');
  const file = code ? LOGO_FILE[code] : undefined;
  if (file) {
    return (
      <span className="cargo-logo" style={{ height, maxWidth: height * 6.5 }} title={label}>
        <img src={`/cargo/${file}`} alt={label} />
      </span>
    );
  }
  // Hepsiburada'nın kendi firması HepsiJet için logo dosyası yok; marka renginde rozet.
  const badge = code ? BADGE[code] : /hepsijet/i.test(name ?? '') ? { text: name!.replace(/\s+/g, ' ').trim(), bg: '#ff6000' } : undefined;
  return (
    <span
      className={`cargo-logo cargo-logo-badge ${badge ? '' : 'is-unknown'}`}
      style={{ height, minWidth: height * 2.2, fontSize: Math.round(height * 0.5), ...(badge && { background: badge.bg }) }}
      title={label}
    >
      {badge?.text ?? label}
    </span>
  );
}
