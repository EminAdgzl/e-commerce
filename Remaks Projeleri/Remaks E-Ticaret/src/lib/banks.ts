/**
 * Türk bankalarını IBAN'daki banka kodundan tanır (TRkk + 5 haneli banka kodu).
 * Gerçek logo dosyası public/bankalar/<slug>.svg (veya .png) olarak konursa o gösterilir;
 * yoksa bankanın kendi rengiyle yazılı bir işaret çizilir.
 */
export type BankBrand = { slug: string; name: string; color: string; ink: string; mark: string };

const BANKS: Record<string, BankBrand> = {
  "00010": { slug: "ziraat", name: "Ziraat Bankası", color: "#E30A17", ink: "#fff", mark: "Ziraat" },
  "00012": { slug: "halkbank", name: "Halkbank", color: "#004B8D", ink: "#fff", mark: "Halkbank" },
  "00015": { slug: "vakifbank", name: "VakıfBank", color: "#FDB913", ink: "#1a1a1a", mark: "VakıfBank" },
  "00032": { slug: "teb", name: "TEB", color: "#00A650", ink: "#fff", mark: "TEB" },
  "00046": { slug: "akbank", name: "Akbank", color: "#DC0005", ink: "#fff", mark: "Akbank" },
  "00059": { slug: "sekerbank", name: "Şekerbank", color: "#00843D", ink: "#fff", mark: "Şekerbank" },
  "00062": { slug: "garanti", name: "Garanti BBVA", color: "#00854A", ink: "#fff", mark: "Garanti BBVA" },
  "00064": { slug: "isbank", name: "Türkiye İş Bankası", color: "#0B3F8C", ink: "#fff", mark: "İşbank" },
  "00067": { slug: "yapikredi", name: "Yapı Kredi", color: "#004A98", ink: "#fff", mark: "Yapı Kredi" },
  "00099": { slug: "ing", name: "ING", color: "#FF6200", ink: "#fff", mark: "ING" },
  "00111": { slug: "qnb", name: "QNB", color: "#5B2C83", ink: "#fff", mark: "QNB" },
  "00123": { slug: "hsbc", name: "HSBC", color: "#DB0011", ink: "#fff", mark: "HSBC" },
  "00134": { slug: "denizbank", name: "DenizBank", color: "#0067B1", ink: "#fff", mark: "DenizBank" },
  "00203": { slug: "albaraka", name: "Albaraka Türk", color: "#00843D", ink: "#fff", mark: "Albaraka" },
  "00205": { slug: "kuveytturk", name: "Kuveyt Türk", color: "#00A651", ink: "#fff", mark: "Kuveyt Türk" },
  "00206": { slug: "turkiyefinans", name: "Türkiye Finans", color: "#00A19A", ink: "#fff", mark: "Türkiye Finans" },
  "00209": { slug: "ziraatkatilim", name: "Ziraat Katılım", color: "#E30A17", ink: "#fff", mark: "Ziraat Katılım" },
  "00210": { slug: "vakifkatilim", name: "Vakıf Katılım", color: "#FDB913", ink: "#1a1a1a", mark: "Vakıf Katılım" },
  "00211": { slug: "emlakkatilim", name: "Emlak Katılım", color: "#00539F", ink: "#fff", mark: "Emlak Katılım" },
};

export const compactIban = (iban: string) => iban.replace(/\s+/g, "").toUpperCase();

/** TR12 0006 2000 ... biçiminde dörtlü gruplar. */
export const formatIban = (iban: string) => compactIban(iban).replace(/(.{4})(?=.)/g, "$1 ");

export function bankOf(iban: string, typedName: string): BankBrand {
  const code = compactIban(iban).slice(4, 9);
  const known = compactIban(iban).startsWith("TR") ? BANKS[code] : undefined;
  if (known) return known;
  const name = typedName.trim() || "Banka";
  return { slug: "", name, color: "#3d3a36", ink: "#fff", mark: name };
}
