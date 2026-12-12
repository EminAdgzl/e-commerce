import { Lock, ShieldCheck } from "lucide-react";

// Ödeme kuruluşu logoları public/odeme klasöründe durur; kuruluşların resmi logo dosyası gelince aynı adla değiştirilir.
const PROVIDERS = [
  { src: "/odeme/iyzico.svg", alt: "iyzico ile güvenli ödeme" },
  { src: "/odeme/paytr.svg", alt: "PayTR ile güvenli ödeme" },
];

function CardMark({ name }: { name: "visa" | "mastercard" | "troy" }) {
  if (name === "mastercard") {
    return (
      <svg viewBox="0 0 48 30" aria-label="Mastercard" role="img" className="h-6 w-auto">
        <circle cx="18" cy="15" r="10" fill="#EB001B" />
        <circle cx="30" cy="15" r="10" fill="#F79E1B" />
        <path d="M24 7a10 10 0 0 1 0 16a10 10 0 0 1 0-16z" fill="#FF5F00" />
      </svg>
    );
  }
  if (name === "visa") {
    return (
      <svg viewBox="0 0 60 24" aria-label="Visa" role="img" className="h-5 w-auto">
        <text x="30" y="19" textAnchor="middle" fontFamily="Arial Black, Arial, sans-serif" fontSize="20" fontStyle="italic" fontWeight="900" fill="#1A1F71">VISA</text>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 60 24" aria-label="Troy" role="img" className="h-5 w-auto">
      <text x="30" y="18" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="18" fontWeight="800" fill="#00A3AD">troy</text>
    </svg>
  );
}

/** Güvenli ödeme bandı: ödeme kuruluşları, kart tipleri, 3D Secure ve SSL. Sayfa altında ve sepette kullanılır. */
export function PaymentBadges({ compact, dark }: { compact?: boolean; dark?: boolean }) {
  const chip = `flex items-center justify-center rounded-xl bg-white ${compact ? "h-9 px-2.5" : "h-11 px-3.5"} ${dark ? "" : "ring-1 ring-line"}`;
  return (
    <ul className="flex flex-wrap items-center gap-2" aria-label="Güvenli ödeme yöntemleri">
      {PROVIDERS.map((provider) => (
        <li key={provider.src} className={chip}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={provider.src} alt={provider.alt} className={compact ? "h-5 w-auto" : "h-6 w-auto"} />
        </li>
      ))}
      {(["visa", "mastercard", "troy"] as const).map((name) => (
        <li key={name} className={chip}><CardMark name={name} /></li>
      ))}
      <li className={`${chip} gap-1.5 text-[12px] font-bold text-stock`}>
        <ShieldCheck aria-hidden className="size-4" /> 3D Secure
      </li>
      <li className={`${chip} gap-1.5 text-[12px] font-bold text-ink`}>
        <Lock aria-hidden className="size-4" /> 256-bit SSL
      </li>
    </ul>
  );
}
