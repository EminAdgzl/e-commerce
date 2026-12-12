// Panele düz metin olarak yazılan ürün açıklamasını okunur parçalara ayırır: başlık, paragraf, madde,
// "Etiket: değer" satırı. Metin değiştirilmez, yalnızca nasıl gösterileceği belirlenir.
// Pazaryerinden gelen açıklamalar çoğu zaman tek satırdır ("• a; • b", "-a; -b", "Başlık • X: y • Z");
// bunlar önce satırlara açılır, baştaki "yükseklik: 144 cm genişlik: 105 cm" gibi ölçüler ayrı bölüm olur.

export type DescriptionItem =
  | { kind: "paragraph"; text: string }
  | { kind: "bullet"; label: string | null; text: string }
  | { kind: "fact"; label: string; value: string };

export type DescriptionSection = { heading: string | null; items: DescriptionItem[] };

const BULLET = /^\s*(?:[•●▪◦·*✓✔-]|–)\s*/;
const LABELLED = /^([^:]{1,40}):\s*(.+)$/;

function isHeading(line: string) {
  return line.length <= 50 && !/[.!?:;,]$/.test(line) && !BULLET.test(line);
}

function itemOf(line: string): DescriptionItem {
  if (BULLET.test(line)) {
    const text = line.replace(BULLET, "");
    const labelled = text.match(LABELLED);
    return labelled ? { kind: "bullet", label: labelled[1].trim(), text: labelled[2].trim() } : { kind: "bullet", label: null, text };
  }
  const fact = line.match(LABELLED);
  if (fact && line.length <= 80) return { kind: "fact", label: fact[1].trim(), value: fact[2].trim() };
  return { kind: "paragraph", text: line };
}

// Büyük/küçük ve Türkçe harf farkı gözetmeyen kelime deseni: "YÜKSEKLİK", "yukseklik", "Yükseklik".
const VARIANTS: Record<string, string> = { i: "iIİı", ü: "üÜuU", ş: "şŞsS", ğ: "ğĞgG", ç: "çÇcC", ö: "öÖoO" };
const loose = (word: string) => [...word].map((ch) => `[${VARIANTS[ch] ?? ch + ch.toUpperCase()}]`).join("");
const DIMENSIONS: [string, string][] = [["Yükseklik", "yükseklik"], ["Genişlik", "genişlik"], ["Derinlik", "derinlik"]];
const DIMENSION = new RegExp(`(${DIMENSIONS.map(([, word]) => loose(word)).join("|")})\\s*:?\\s*(\\d+(?:[.,]\\d+)?)\\s*(cm|mm|CM|MM)\\b\\s*[-,;]?\\s*`, "gu");

/** Satır başındaki ölçüleri ayırır: ["Yükseklik: 144 cm", ...] ve kalan metin. En az iki ölçü yoksa dokunmaz. */
function takeDimensions(line: string) {
  const found: string[] = [];
  let rest = line;
  for (const match of line.matchAll(DIMENSION)) {
    const name = DIMENSIONS.find(([, word]) => new RegExp(`^${loose(word)}$`, "u").test(match[1]))?.[0] ?? match[1];
    found.push(`${name}: ${match[2]} ${match[3].toLowerCase()}`);
    rest = rest.replace(match[0], " ");
  }
  return found.length >= 2 ? { facts: found, rest: rest.replace(/^[\s\-;,.]+/, "").trim() } : { facts: [], rest: line };
}

/** "• a; • b", "-a; -b", "a.; b.", "a • b • c" gibi tek satıra sıkışmış listeyi parçalara ayırır. */
function splitInline(line: string) {
  const pieces = line
    .split(/\s*;\s*(?=[-•])|(?<=[.!?])\s*;[\s;]*|;(?=[A-ZÇĞİÖŞÜ])|\s+•\s+|^\s*•\s*|\s+-(?=[A-ZÇĞİÖŞÜ])|^-(?=\S)/u)
    .map((piece) => piece.replace(/^[\s\-•;]+|[\s;]+$/g, "").trim())
    .filter(Boolean);
  return pieces.length >= 3 ? pieces : null;
}

/** Açıklamayı, ayrıştırıcının anladığı satırlı biçime getirir. */
function unfold(text: string) {
  const blocks = text.replace(/\r\n?/g, "\n").split(/\n\s*\n/);
  return blocks
    .map((block) => {
      const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
      const headed = lines.length > 1 && isHeading(lines[0]);
      const out: string[] = [];
      lines.forEach((line, index) => {
        const { facts, rest } = takeDimensions(line);
        // Ölçüler kalan metnin arkasına ayrı bölüm olarak eklenir: giriş cümlesi başta kalır.
        const dimensions = facts.length ? ["", "Ölçüler", ...facts, ""] : [];
        const pieces = rest ? splitInline(rest) : null;
        if (!pieces) {
          if (rest) out.push(rest);
          out.push(...dimensions);
          return;
        }
        // Kısa, noktasız ilk parça kendi başlığıdır ("Ürün Özellikleri • Marka: Remaks • ...").
        const ownHeading = isHeading(pieces[0]) && !pieces[0].includes(":") ? pieces.shift() : null;
        const needsHeading = ownHeading ?? (headed && index > 0 ? null : "Özellikler");
        if (needsHeading) out.push("", needsHeading);
        out.push(...pieces.map((piece) => `• ${piece}`));
        if (needsHeading) out.push("");
        out.push(...dimensions);
      });
      return out.join("\n");
    })
    .join("\n\n");
}

export function parseDescription(text: string): DescriptionSection[] {
  const blocks = unfold(text)
    .split(/\n\s*\n/)
    .map((block) => block.split("\n").map((line) => line.trim()).filter(Boolean))
    .filter((lines) => lines.length > 0);

  return blocks.map((lines) => {
    // Altında içerik olan kısa, noktasız ilk satır başlıktır.
    if (lines.length > 1 && isHeading(lines[0])) return { heading: lines[0], items: lines.slice(1).map(itemOf) };
    return { heading: null, items: lines.map(itemOf) };
  });
}
