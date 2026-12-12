import Link from "next/link";

type Item = { text: string; href: string };

// Şerit en geniş ekranı da boşluksuz doldursun diye kısa listeler tekrarlanır.
const MIN_ENTRIES = 8;

function Track({ items, hidden }: { items: Item[]; hidden?: boolean }) {
  return (
    <ul className="ticker-track" aria-hidden={hidden || undefined}>
      {items.map((entry, index) => (
        <li key={index} className="ticker-item">
          {entry.href ? (
            <Link href={entry.href} tabIndex={hidden ? -1 : undefined} className="hover:text-[#e0a93b] hover:underline">
              {entry.text}
            </Link>
          ) : (
            entry.text
          )}
          {/* Duyurular arasında küçük altın vida başı. */}
          <svg aria-hidden viewBox="0 0 12 12" className="size-2.5 shrink-0 text-[#e0a93b]">
            <circle cx="6" cy="6" r="5" fill="currentColor" />
            <path d="M3.5 6h5" stroke="#1d2a23" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </li>
      ))}
    </ul>
  );
}

/**
 * Üst şerit: duyurular sağdan sola akar. Üzerine gelince veya klavyeyle odaklanınca durur;
 * hareket azaltma açıksa akmaz, duyurular yan yana durur.
 */
export function AnnouncementBar({ items }: { items: Item[] }) {
  if (items.length === 0) return null;
  const repeat = Math.ceil(MIN_ENTRIES / items.length);
  const loop = Array.from({ length: repeat }, () => items).flat();
  // Hız metnin uzunluğuna göre: her duyuru aynı sürede okunur.
  const seconds = Math.max(20, Math.round(loop.reduce((sum, item) => sum + item.text.length, 0) * 0.22));

  return (
    <div className="ticker" style={{ "--ticker-duration": `${seconds}s` } as React.CSSProperties}>
      <Track items={loop} />
      <Track items={loop} hidden />
    </div>
  );
}
