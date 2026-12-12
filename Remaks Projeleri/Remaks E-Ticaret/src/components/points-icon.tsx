/** Puan simgesi: üstünde hediye fiyonku olan TL parası. 1 puan = 1 TL olduğunu tek bakışta anlatır. */
export function PointsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden className={className}>
      {/* Para */}
      <circle cx="20" cy="22" r="15" fill="#15803d" />
      <circle cx="20" cy="22" r="11.5" fill="none" stroke="#bbf7d0" strokeWidth="1.5" strokeDasharray="2 2.2" />
      {/* ₺ işareti */}
      <path d="M17.2 14.5v13.2c4.6 0 7.6-2.6 7.9-6.6" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14 20.6l7.6-2.6M14 24.4l7.6-2.6" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
      {/* Hediye fiyonku */}
      <path d="M20 7.6c-2.4-4.4-7.4-4.6-7.2-1.6.2 2.6 4.4 2.6 7.2 1.6Z" fill="#facc15" stroke="#a16207" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M20 7.6c2.4-4.4 7.4-4.6 7.2-1.6-.2 2.6-4.4 2.6-7.2 1.6Z" fill="#facc15" stroke="#a16207" strokeWidth="1.1" strokeLinejoin="round" />
      <circle cx="20" cy="7.6" r="1.9" fill="#eab308" stroke="#a16207" strokeWidth="1.1" />
    </svg>
  );
}
