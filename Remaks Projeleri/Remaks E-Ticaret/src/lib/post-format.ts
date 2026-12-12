// Rehber yazılarının basit biçimi (istemci ve sunucuda ortak, HTML üretmez):
//   ## Ara başlık        ### Küçük başlık        - madde        > alıntı / ipucu
//   **kalın**  [bağlantı yazısı](https://... ya da /urun/...)
//   [urun:urun-adresi]                 tek ürün kartı
//   [urunler:adres-1,adres-2,adres-3]  ürün kartları sırası
//   [gorsel:dosya.webp Açıklama]       yüklenen görsel
// Boş satır paragrafları ayırır.

export type Inline = { kind: "text" | "bold"; text: string } | { kind: "link"; text: string; href: string };
export type PostBlock =
  | { type: "h2" | "h3" | "p" | "quote"; inline: Inline[]; id?: string }
  | { type: "list"; items: Inline[][] }
  | { type: "products"; slugs: string[] }
  | { type: "image"; path: string; caption: string };

const SLUG = /^[a-z0-9-]{1,120}$/;
const IMAGE = /^[a-f0-9]{32}\.webp$/;

/** Yalnızca site içi yollar ve http(s) bağlantılar; javascript: gibi adresler düz yazı kalır. */
function safeHref(href: string) {
  if (/^\/(?!\/)[^\s]*$/.test(href)) return href;
  try {
    const url = new URL(href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const pattern = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) out.push({ kind: "text", text: text.slice(last, match.index) });
    if (match[1]) out.push({ kind: "bold", text: match[1] });
    else {
      const href = safeHref(match[3]);
      out.push(href ? { kind: "link", text: match[2], href } : { kind: "text", text: match[0] });
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

const headingId = (text: string) =>
  text
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ş/g, "s").replace(/ö/g, "o").replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

export function parsePost(body: string): PostBlock[] {
  const blocks: PostBlock[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: "p", inline: parseInline(paragraph.join(" ")) });
    if (list.length) blocks.push({ type: "list", items: list.map(parseInline) });
    paragraph = [];
    list = [];
  };
  for (const raw of body.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const product = /^\[urunler?:([^\]]+)\]$/.exec(line);
    const image = /^\[gorsel:(\S+)(?:\s+([^\]]*))?\]$/.exec(line);
    if (product) {
      flush();
      const slugs = product[1].split(",").map((s) => s.trim()).filter((s) => SLUG.test(s)).slice(0, 8);
      if (slugs.length) blocks.push({ type: "products", slugs });
    } else if (image && IMAGE.test(image[1])) {
      flush();
      blocks.push({ type: "image", path: image[1], caption: (image[2] ?? "").trim() });
    } else if (line.startsWith("### ")) {
      flush();
      blocks.push({ type: "h3", inline: parseInline(line.slice(4)) });
    } else if (line.startsWith("## ")) {
      flush();
      blocks.push({ type: "h2", inline: parseInline(line.slice(3)), id: headingId(line.slice(3)) });
    } else if (line.startsWith("> ")) {
      flush();
      blocks.push({ type: "quote", inline: parseInline(line.slice(2)) });
    } else if (/^[-*] /.test(line)) {
      if (paragraph.length) {
        blocks.push({ type: "p", inline: parseInline(paragraph.join(" ")) });
        paragraph = [];
      }
      list.push(line.slice(2));
    } else {
      if (list.length) {
        blocks.push({ type: "list", items: list.map(parseInline) });
        list = [];
      }
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}

export const postProductSlugs = (blocks: PostBlock[]) => [...new Set(blocks.flatMap((block) => (block.type === "products" ? block.slugs : [])))];

/** Okuma süresi (dakika): dakikada ~200 kelime. */
export const readingMinutes = (body: string) => Math.max(1, Math.round(body.split(/\s+/).filter(Boolean).length / 200));
