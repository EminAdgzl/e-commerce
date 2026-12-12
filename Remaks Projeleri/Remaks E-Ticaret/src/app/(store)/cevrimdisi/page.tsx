import type { Metadata } from "next";

export const metadata: Metadata = { title: "Bağlantı yok", robots: { index: false } };

/** Uygulama bağlantısız açılınca gösterilen sayfa (sw.js önbellekte tutar). */
export default function OfflinePage() {
  return (
    <div className="wrap-read py-16 text-center">
      <h1 className="font-display text-3xl font-semibold">İnternet bağlantın yok gibi</h1>
      <p className="mt-2 text-[15px] text-muted">Bağlantı gelince sayfayı yenile; sepetin bu cihazda saklı, kaybolmaz.</p>
    </div>
  );
}
