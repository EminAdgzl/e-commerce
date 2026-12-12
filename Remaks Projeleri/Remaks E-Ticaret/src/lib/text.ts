const TR_MAP: Record<string, string> = {
  ç: "c", Ç: "c", ğ: "g", Ğ: "g", ı: "i", I: "i", İ: "i", ö: "o", Ö: "o", ş: "s", Ş: "s", ü: "u", Ü: "u",
};

/** "Köşe Koltuk" ve "kose koltuk" aynı sonucu versin diye metni sadeleştirir. */
export function normalizeTr(value: string): string {
  return value
    .replace(/[çÇğĞıIİöÖşŞüÜ]/g, (ch) => TR_MAP[ch] ?? ch)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Kupon kodu: "hoşgeldin", "hosgeldin" ve "HOSGELDİN" aynı koda karşılık gelir.
 * toLocaleUpperCase("tr") kullanılmaz: i harfini İ yapıp kodu bozar.
 */
export function normalizeCode(code: string): string {
  return normalizeTr(code).replace(/\s+/g, "").toUpperCase();
}

export function slugify(value: string): string {
  return normalizeTr(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
