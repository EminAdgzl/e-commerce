// İstemcide de kullanılır: veritabanına dokunmaz.

/** Birleşen ürünün önerilen adı: ana ürün adının sonundaki renk ekini atar ("Lyon Dolap - Beyaz" -> "Lyon Dolap"). */
export function suggestedMergeName(name: string, colors: string[]) {
  let result = name;
  for (const color of colors) {
    const escaped = color.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    result = result.replace(new RegExp(`[\\s,/-]*\\b${escaped}\\s*$`, "iu"), "");
  }
  return result.replace(/[\s,/-]+$/, "").trim() || name;
}
