/**
 * Ürün arama. Eski arama her kelimeyi başlık + stok kodu + barkod metninde düz alt dize olarak arıyordu:
 * "3" neredeyse her barkodda, "-" her stok kodunda geçtiği için "3 raflı kitaplık - beyaz" süzmüyordu.
 *
 * Kurallar:
 * - Türkçe harfler katlanır (ı/i, ş/s, ğ/g, ü/u, ö/o, ç/c): "rafli" = "raflı", büyük/küçük fark etmez.
 * - Metin kelimelere bölünür; noktalama yok sayılır, rakam-harf sınırı da ayırır ("3raflı" = "3 raflı", "120x60" = "120 x 60").
 * - Sorgudaki her kelime ürünün bir kelimesiyle eşleşmeli (VE). Sayılar tam eşleşir ("3" "30"u bulmaz);
 *   yazılar kelime başından eşleşir ("kitap" → "kitaplık"); 5+ harfte tek harf yazım hatası tolere edilir.
 * - Barkod ve stok kodu ayrıca bütün olarak aranır: sorgu bir koda benziyorsa (4+ karakter, rakam ya da tire içerir)
 *   kodun içinde geçmesi yeter.
 * - Sonuçlar puana göre sıralanır: kod eşleşmesi > başlıkta sorgu aynen geçiyor > tam kelime > kelime başı > yazım hatası.
 * - Hiç tam sonuç yoksa bir kelimesi eksik kalan en yakın sonuçlar "yakın sonuç" olarak döner.
 */

const FOLD: Record<string, string> = { ı: 'i', ş: 's', ğ: 'g', ü: 'u', ö: 'o', ç: 'c', â: 'a', î: 'i', û: 'u' };

/** Harf harf katlar; uzunluk korunur (vurgulama için konumlar asıl metinle aynı kalır). */
export function fold(text: string): string {
  let out = '';
  for (const ch of text) {
    const lower = ch.toLocaleLowerCase('tr');
    const c = lower.length === 1 ? lower : ch.toLowerCase().slice(0, 1) || ch;
    out += FOLD[c] ?? c;
  }
  return out;
}

const isDigit = (c: string) => c >= '0' && c <= '9';
const isWordChar = (c: string) => /[\p{L}\p{N}]/u.test(c);

/** Katlanmış metni kelimelere böler; rakamla harf arasından da böler. */
export function words(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (const c of fold(text)) {
    if (!isWordChar(c)) {
      if (cur) out.push(cur);
      cur = '';
      continue;
    }
    if (cur && isDigit(c) !== isDigit(cur[cur.length - 1]!)) {
      out.push(cur);
      cur = '';
    }
    cur += c;
  }
  if (cur) out.push(cur);
  return out;
}

const compact = (text: string) => fold(text).replace(/[^\p{L}\p{N}]/gu, '');

export interface SearchDoc {
  /** Ürün adları ve diğer okunur metinler. */
  texts: string[];
  /** Stok kodu, barkod, ilan anahtarı gibi kodlar. */
  codes: string[];
}

interface Indexed<T> {
  item: T;
  words: string[];
  wordSet: Set<string>;
  phrase: string;
  codes: string[];
}

export interface SearchResult<T> {
  items: T[];
  /** Tam eşleşme yoktu; bir kelimesi eksik kalan yakın sonuçlar döndü. */
  partial: boolean;
  /** Vurgulanacak sorgu kelimeleri (katlanmış). */
  terms: string[];
}

/** En fazla bir harf farkı (ekleme, silme, değiştirme ya da yan yana iki harfin yer değiştirmesi). */
function withinOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** Bir sorgu kelimesinin üründeki en iyi eşleşme puanı (0 = eşleşmedi). */
function termScore(term: string, doc: Indexed<unknown>): number {
  if (doc.wordSet.has(term)) return 3;
  if (isDigit(term[0]!)) return 0;
  let best = 0;
  for (const w of doc.words) {
    if (w.startsWith(term)) best = Math.max(best, 2);
    else if (term.length >= 5 && w.includes(term)) best = Math.max(best, 1.5);
    else if (term.length >= 5 && best < 1) {
      // Yazım hatası: kelimenin kendisi ya da aynı uzunluktaki başı bir harf farklı ("kitaplk" → "kitaplık").
      if (withinOne(term, w) || (w.length > term.length && withinOne(term, w.slice(0, term.length)))) best = 1;
    }
    if (best === 2) break;
  }
  return best;
}

export function createSearch<T>(items: T[], describe: (item: T) => SearchDoc) {
  const index: Indexed<T>[] = items.map((item) => {
    const d = describe(item);
    const ws = d.texts.flatMap(words).concat(d.codes.flatMap(words));
    return { item, words: [...new Set(ws)], wordSet: new Set(ws), phrase: ` ${d.texts.map((t) => words(t).join(' ')).join(' | ')} `, codes: d.codes.map(compact).filter(Boolean) };
  });

  return function search(query: string): SearchResult<T> {
    const terms = words(query);
    const code = compact(query);
    if (!terms.length) return { items, partial: false, terms: [] };
    const looksLikeCode = code.length >= 4 && /[\d\-_./]/.test(query.trim()) && !/\s/.test(query.trim());
    const phrase = ` ${terms.join(' ')} `;

    const scored: Array<{ doc: Indexed<T>; score: number; missing: number }> = [];
    for (const doc of index) {
      let score = 0;
      let missing = 0;
      for (const t of terms) {
        const s = termScore(t, doc);
        if (s === 0) missing++;
        score += s;
      }
      let codeHit = 0;
      if (code.length >= 4) {
        for (const c of doc.codes) {
          if (c === code) codeHit = Math.max(codeHit, 100);
          else if (c.startsWith(code)) codeHit = Math.max(codeHit, 60);
          else if (looksLikeCode && c.includes(code)) codeHit = Math.max(codeHit, 40);
        }
      }
      if (codeHit) {
        scored.push({ doc, score: score + codeHit, missing: 0 });
        continue;
      }
      if (terms.length > 1 && doc.phrase.includes(phrase)) score += 20;
      else if (terms.length > 1 && doc.phrase.includes(` ${terms.join(' ')}`)) score += 12;
      scored.push({ doc, score, missing });
    }

    let hits = scored.filter((s) => s.missing === 0 && s.score > 0);
    let partial = false;
    if (hits.length === 0 && terms.length > 1) {
      // Yakın sonuç: tek kelimesi eksik olanlar; sayısal kelimesi eksik olanlar sona.
      hits = scored.filter((s) => s.missing === 1 && s.score > 0);
      partial = hits.length > 0;
    }
    hits.sort((a, b) => b.score - a.score);
    return { items: hits.map((h) => h.doc.item), partial, terms };
  };
}

/** Başlıkta vurgulanacak aralıklar: sorgu kelimesiyle başlayan kelime başları. */
export function highlightRanges(text: string, terms: string[]): Array<[number, number]> {
  if (!terms.length || !text) return [];
  const f = fold(text);
  const ranges: Array<[number, number]> = [];
  const chars = [...f];
  let i = 0;
  while (i < chars.length) {
    if (!isWordChar(chars[i]!)) {
      i++;
      continue;
    }
    // Kelime (rakam/harf sınırında biter)
    let j = i + 1;
    while (j < chars.length && isWordChar(chars[j]!) && isDigit(chars[j]!) === isDigit(chars[i]!)) j++;
    const w = chars.slice(i, j).join('');
    let len = 0;
    for (const t of terms) {
      if (isDigit(t[0]!) ? w === t : w.startsWith(t)) len = Math.max(len, isDigit(t[0]!) ? w.length : t.length);
    }
    if (len) ranges.push([i, i + len]);
    i = j;
  }
  return ranges;
}
