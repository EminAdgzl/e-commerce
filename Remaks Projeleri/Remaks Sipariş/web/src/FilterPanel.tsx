import type { ReactNode } from 'react';

/**
 * Her sayfada aynı filtre kutusu: solda etiket, sağda seçenekler. Siparişler, Raporlar ve Üretim planı
 * bu düzeni paylaşır; böylece hangi sayfada olunursa olunsun seçimler aynı yerde ve aynı biçimde durur.
 */
export function FilterPanel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="filter-panel" aria-label={label}>
      {children}
    </section>
  );
}

export function FilterRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="filter-row">
      <span className="filter-label">{label}</span>
      <div className="filter-controls">{children}</div>
    </div>
  );
}
