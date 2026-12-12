const whole = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", minimumFractionDigits: 2 });

/** 2.769,90 ₺ biçimi: kuruş varsa iki hane, yoksa hiç gösterilmez. */
export function formatTry(kurus: number): string {
  return (kurus % 100 === 0 ? whole : exact).format(kurus / 100);
}

/** "12.500,50", "12.500", "12500,5" ve "12500.50" biçimlerini kuruşa çevirir; geçersizse null döner. */
export function parseTlToKurus(input: string): number | null {
  const raw = input.trim().replace(/\s|₺|TL/gi, "");
  if (!raw) return null;
  // "1.000" ve "12.500" binlik ayraçtır; "12.50" ondalıktır.
  const thousandsOnly = /^\d{1,3}(\.\d{3})+$/.test(raw);
  const normalized = raw.includes(",") || thousandsOnly ? raw.replace(/\./g, "").replace(",", ".") : raw;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [lira, kurus = ""] = normalized.split(".");
  const value = Number(lira) * 100 + Number(kurus.padEnd(2, "0") || 0);
  return Number.isSafeInteger(value) && value <= 2_000_000_000 ? value : null;
}

export function kurusToInput(kurus: number): string {
  return (kurus / 100).toFixed(2).replace(/\.00$/, "").replace(".", ",");
}
