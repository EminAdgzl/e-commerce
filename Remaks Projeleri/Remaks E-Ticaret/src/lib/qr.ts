// QR kod üreticisi (ISO/IEC 18004): bayt kipi, M hata düzeltme seviyesi, sürüm 1-10 (en fazla 213 bayt).
// Dış paket kullanmaz; çıktı SVG'dir. Yapı Nayuki'nin açık kaynak QR kütüphanesindeki adımları izler.

type Block = { count: number; data: number }[];

// M seviyesi: [toplam kod sözcüğü, blok başına hata düzeltme sözcüğü, bloklar (adet x veri sözcüğü)]
const VERSIONS: { ec: number; blocks: Block }[] = [
  { ec: 10, blocks: [{ count: 1, data: 16 }] },
  { ec: 16, blocks: [{ count: 1, data: 28 }] },
  { ec: 26, blocks: [{ count: 1, data: 44 }] },
  { ec: 18, blocks: [{ count: 2, data: 32 }] },
  { ec: 24, blocks: [{ count: 2, data: 43 }] },
  { ec: 16, blocks: [{ count: 4, data: 27 }] },
  { ec: 18, blocks: [{ count: 4, data: 31 }] },
  { ec: 22, blocks: [{ count: 2, data: 38 }, { count: 2, data: 39 }] },
  { ec: 22, blocks: [{ count: 3, data: 36 }, { count: 2, data: 37 }] },
  { ec: 26, blocks: [{ count: 4, data: 43 }, { count: 1, data: 44 }] },
];

const ALIGNMENT: number[][] = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

// GF(256), indirgeme polinomu x^8 + x^4 + x^3 + x^2 + 1 (0x11D).
function gfMultiply(x: number, y: number) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

function rsDivisor(degree: number) {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = gfMultiply(result[j], root);
      if (j + 1 < result.length) result[j] ^= result[j + 1];
    }
    root = gfMultiply(root, 0x02);
  }
  return result;
}

/** Reed-Solomon hata düzeltme sözcükleri. */
export function rsRemainder(data: number[], degree: number) {
  const divisor = rsDivisor(degree);
  const result = new Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ (result.shift() as number);
    result.push(0);
    divisor.forEach((coef, i) => (result[i] ^= gfMultiply(coef, factor)));
  }
  return result;
}

/** Biçim bilgisi (M seviyesi + maske), BCH(15,5) ile. */
export function formatBits(mask: number) {
  const data = (0 << 3) | mask; // M seviyesinin kodu 00
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

function versionBits(version: number) {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | rem;
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Metni QR modül matrisine çevirir (true = koyu). */
export function encodeQr(text: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)];
  let version = 0;
  for (let v = 1; v <= VERSIONS.length; v++) {
    const capacityBits = VERSIONS[v - 1].blocks.reduce((sum, b) => sum + b.count * b.data, 0) * 8;
    const needed = 4 + (v < 10 ? 8 : 16) + bytes.length * 8;
    if (needed <= capacityBits) {
      version = v;
      break;
    }
  }
  if (!version) throw new Error("QR için metin çok uzun");
  const spec = VERSIONS[version - 1];
  const dataCapacity = spec.blocks.reduce((sum, b) => sum + b.count * b.data, 0);

  // Bit akışı: kip (0100), uzunluk, baytlar, sonlandırıcı, dolgu.
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) push(byte, 8);
  push(0, Math.min(4, dataCapacity * 8 - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((acc, bit) => (acc << 1) | bit, 0));
  for (let pad = 0xec; data.length < dataCapacity; pad ^= 0xec ^ 0x11) data.push(pad);

  // Bloklara böl, her bloğa hata düzeltme ekle, sözcükleri iç içe diz.
  const blocks: { data: number[]; ec: number[] }[] = [];
  let offset = 0;
  for (const group of spec.blocks) {
    for (let i = 0; i < group.count; i++) {
      const chunk = data.slice(offset, offset + group.data);
      offset += group.data;
      blocks.push({ data: chunk, ec: rsRemainder(chunk, spec.ec) });
    }
  }
  const codewords: number[] = [];
  const maxData = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < maxData; i++) for (const block of blocks) if (i < block.data.length) codewords.push(block.data[i]);
  for (let i = 0; i < spec.ec; i++) for (const block of blocks) codewords.push(block.ec[i]);

  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const reserved = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean) => {
    modules[y][x] = dark;
    reserved[y][x] = true;
  };

  // Zamanlama çizgileri
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  // Konum (köşe) desenleri ve ayırıcıları
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, dist !== 2 && dist !== 4);
      }
    }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  // Hizalama desenleri
  const align = ALIGNMENT[version - 1];
  align.forEach((ay, i) =>
    align.forEach((ax, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }),
  );
  // Biçim ve sürüm bilgisi için yer ayır (değerleri maske seçilince yazılır).
  const drawFormat = (mask: number) => {
    const f = formatBits(mask);
    const bit = (i: number) => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  drawFormat(0);
  if (version >= 7) {
    const v = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((v >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, dark);
      set(b, a, dark);
    }
  }

  // Veri sözcüklerini zikzak yerleştir.
  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!reserved[y][x] && bitIndex < codewords.length * 8) {
          modules[y][x] = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex++;
        }
      }
    }
  }

  // En az cezalı maskeyi seç.
  const base = modules.map((row) => [...row]);
  let best: boolean[][] = modules;
  let bestPenalty = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) modules[y][x] = reserved[y][x] ? modules[y][x] : base[y][x] !== MASKS[mask](x, y);
    drawFormat(mask);
    const score = penalty(modules);
    if (score < bestPenalty) {
      bestPenalty = score;
      best = modules.map((row) => [...row]);
    }
  }
  return best;
}

function penalty(m: boolean[][]) {
  const size = m.length;
  let score = 0;
  // Kural 1: aynı renkte 5+ ardışık modül; Kural 3: köşe desenine benzeyen dizi.
  const lines: boolean[][] = [];
  for (let i = 0; i < size; i++) {
    lines.push(m[i]);
    lines.push(m.map((row) => row[i]));
  }
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    const text = line.map((d) => (d ? "1" : "0")).join("");
    score += 40 * ((text.match(/(?=10111010000|00001011101)/g) ?? []).length);
  }
  // Kural 2: 2x2 aynı renk blok.
  for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
  // Kural 4: koyu oranı %50'den uzaklaştıkça.
  const dark = m.reduce((sum, row) => sum + row.filter(Boolean).length, 0);
  score += Math.floor(Math.abs((dark * 20) / (size * size) - 10)) * 10;
  return score;
}

/** SVG çıktısı: 4 modül boşluklu, ölçeklenebilir. */
export function qrSvg(text: string, { color = "#1c1917", background = "#ffffff" } = {}) {
  const m = encodeQr(text);
  const size = m.length + 8;
  let path = "";
  m.forEach((row, y) => row.forEach((dark, x) => (path += dark ? `M${x + 4} ${y + 4}h1v1h-1z` : "")));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="${background}"/><path d="${path}" fill="${color}"/></svg>`;
}
