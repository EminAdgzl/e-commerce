import type { LabelFile } from '../../server/domain.ts';

/** Ekranda ve yazıcıda gösterilecek etiket: resim (ZPL de resme çevrilir) ya da ayrı açılacak PDF. */
export type RenderedLabel =
  | { kind: 'image'; src: string; widthMm: number; heightMm: number }
  | { kind: 'pdf'; url: string };

/** 203 dpi termal yazıcı: 8 nokta = 1 mm. Kargo etiketlerinin çoğu bu çözünürlükte hazırlanır. */
const DPMM = 8;
const DEFAULT_MM = 100;

/**
 * ZPL etiketin boyutu (mm). ^PW genişlik, ^LL uzunluk (nokta cinsinden). Belirtilmemişse yaygın 100 × 100 mm
 * kargo etiketi varsayılır; çizici etiketin dışını boş bırakır, kırpmaz.
 */
export function zplSize(zpl: string, dpmm = DPMM): { widthMm: number; heightMm: number } {
  const width = Number(/\^PW(\d+)/i.exec(zpl)?.[1]);
  const height = Number(/\^LL(\d+)/i.exec(zpl)?.[1]);
  const mm = (dots: number) => (dots >= 80 && dots <= 2400 ? Math.round((dots / dpmm) * 10) / 10 : DEFAULT_MM);
  return { widthMm: mm(width), heightMm: mm(height) };
}

/** Bir yanıtta birden çok etiket (her koliye bir ^XA...^XZ) gelebilir; her biri ayrı sayfa olur. */
export function splitZpl(zpl: string): string[] {
  const parts = zpl.match(/\^XA[\s\S]*?\^XZ/gi);
  return parts && parts.length > 0 ? parts : [zpl];
}

type Renderer = (zpl: string, widthMm: number, heightMm: number) => Promise<string>;
let renderer: Promise<Renderer> | null = null;

/** Çizici (7 MB) yalnızca etiket hazırlanırken bir kez yüklenir; dışarıya istek atmaz, panelin kendi dosyasıdır. */
function loadRenderer(): Promise<Renderer> {
  renderer ??= (async () => {
    const [{ init, zplToBase64Async }, { default: wasmUrl }] = await Promise.all([
      import('zpl-renderer-js/external'),
      import('zpl-renderer-js/wasm?url'),
    ]);
    await init({ wasmUrl });
    const render: Renderer = (zpl, widthMm, heightMm) => zplToBase64Async(zpl, widthMm, heightMm, DPMM, { grayscaleOutput: false });
    return render;
  })().catch((error: unknown) => {
    renderer = null;
    throw error;
  });
  return renderer;
}

const base64Blob = (base64: string, type: string): Blob => {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
};

/** Pazaryerinden gelen etiketleri ekranda gösterilecek ve yazdırılacak hale getirir. */
export async function renderLabels(files: LabelFile[]): Promise<RenderedLabel[]> {
  const out: RenderedLabel[] = [];
  for (const file of files) {
    if (file.kind === 'zpl') {
      const render = await loadRenderer();
      for (const part of splitZpl(file.data)) {
        const size = zplSize(part);
        out.push(await trimmed(`data:image/png;base64,${await render(part, size.widthMm, size.heightMm)}`));
      }
    } else if (file.kind === 'pdf') {
      out.push({ kind: 'pdf', url: URL.createObjectURL(base64Blob(file.base64, 'application/pdf')) });
    } else {
      out.push(await trimmed(`data:image/${file.kind === 'jpg' ? 'jpeg' : 'png'};base64,${file.base64}`));
    }
  }
  return out;
}

/** Kırpılan kenara bırakılan boşluk (nokta): barkodun sessiz bölgesi korunur. */
const TRIM_MARGIN = 16;

/**
 * Etiketin çevresindeki boş alanı kırpar. Hepsiburada etiketi 1500 × 1500 noktalık sayfanın alt bölümünde geliyor;
 * kırpılmazsa kağıda sığdırılırken çok küçülür. Boyut 203 dpi (8 nokta = 1 mm) varsayılarak hesaplanır.
 */
async function trimmed(src: string): Promise<Extract<RenderedLabel, { kind: 'image' }>> {
  const img = new Image();
  img.src = src;
  await img.decode().catch(() => undefined);
  const { naturalWidth: w, naturalHeight: h } = img;
  const fallback = { kind: 'image' as const, src, widthMm: Math.round((w / DPMM) * 10) / 10 || DEFAULT_MM, heightMm: Math.round((h / DPMM) * 10) / 10 || DEFAULT_MM };
  if (!w || !h) return fallback;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return fallback;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0);
  const box = inkBox(ctx.getImageData(0, 0, w, h).data, w, h);
  if (!box) return fallback;
  const x = Math.max(0, box.left - TRIM_MARGIN);
  const y = Math.max(0, box.top - TRIM_MARGIN);
  const cw = Math.min(w, box.right + TRIM_MARGIN + 1) - x;
  const ch = Math.min(h, box.bottom + TRIM_MARGIN + 1) - y;
  // Neredeyse tüm sayfa doluysa kırpmaya gerek yok.
  if (cw * ch > w * h * 0.9) return fallback;
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  const octx = out.getContext('2d')!;
  octx.drawImage(canvas, x, y, cw, ch, 0, 0, cw, ch);
  // Termal yazıcı gri basamaz; gri kenarlar bulanık çıkar. Her nokta tam siyah ya da tam beyaz yapılır.
  const pixels = octx.getImageData(0, 0, cw, ch);
  blackAndWhite(pixels.data);
  octx.putImageData(pixels, 0, 0);
  return { kind: 'image', src: out.toDataURL('image/png'), widthMm: Math.round((cw / DPMM) * 10) / 10, heightMm: Math.round((ch / DPMM) * 10) / 10 };
}

/** Her pikseli parlaklığına göre tam siyah ya da tam beyaz yapar. */
export function blackAndWhite(rgba: Uint8ClampedArray): void {
  for (let i = 0; i < rgba.length; i += 4) {
    const light = 0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!;
    const v = light < 170 ? 0 : 255;
    rgba[i] = v;
    rgba[i + 1] = v;
    rgba[i + 2] = v;
    rgba[i + 3] = 255;
  }
}

/** Koyu (mürekkepli) piksellerin kapladığı alan; boş sayfada null. */
export function inkBox(rgba: Uint8ClampedArray, width: number, height: number): { left: number; top: number; right: number; bottom: number } | null {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      const i = row + x * 4;
      if (rgba[i]! < 160 || rgba[i + 1]! < 160 || rgba[i + 2]! < 160) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  return right < 0 ? null : { left, top, right, bottom };
}

export function releaseLabels(labels: RenderedLabel[]): void {
  for (const label of labels) if (label.kind === 'pdf') URL.revokeObjectURL(label.url);
}

/** Yazıcıdaki etiket kağıdı. "auto": her etiket kendi ölçüsünde basılır. */
export const LABEL_PAPERS = [
  { key: '150x100', label: '150 × 100 mm (yatay)', widthMm: 150, heightMm: 100 },
  { key: '100x100', label: '100 × 100 mm', widthMm: 100, heightMm: 100 },
  { key: '100x150', label: '100 × 150 mm', widthMm: 100, heightMm: 150 },
  { key: 'auto', label: 'Etiketin kendi ölçüsü', widthMm: 0, heightMm: 0 },
] as const;
export type LabelPaper = (typeof LABEL_PAPERS)[number]['key'];

/** Kağıda sığdırılmış ölçü: oran korunur, kağıttan taşmaz. */
export function fitToPaper(label: { widthMm: number; heightMm: number }, paper: LabelPaper): { widthMm: number; heightMm: number } {
  const p = LABEL_PAPERS.find((x) => x.key === paper)!;
  if (paper === 'auto') return { widthMm: label.widthMm, heightMm: label.heightMm };
  const scale = Math.min(p.widthMm / label.widthMm, p.heightMm / label.heightMm);
  return { widthMm: Math.floor(label.widthMm * scale * 10) / 10, heightMm: Math.floor(label.heightMm * scale * 10) / 10 };
}

/**
 * Etiketi basılacağı ölçüde, yazıcının nokta çözünürlüğünde (203 dpi, 8 nokta/mm) yeniden çizer ve tam siyah-beyaza
 * çevirir. Yazıcı sürücüsü resmi kendisi büyütürse gri ve bulanık basıyor; böylece her nokta bire bir gider.
 */
export async function toPrinterDots(src: string, widthMm: number, heightMm: number): Promise<string> {
  const img = new Image();
  img.src = src;
  await img.decode().catch(() => undefined);
  const w = Math.max(1, Math.round(widthMm * DPMM));
  const h = Math.max(1, Math.round(heightMm * DPMM));
  if (!img.naturalWidth) return src;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return src;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h);
  blackAndWhite(pixels.data);
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Etiket resimlerini yazdırır: her etiket ayrı sayfa, kenar boşluğu yok. Seçilen kağıtta etiket oranı korunarak
 * sığdırılır ve ortalanır. Panelin geri kalanı yazdırmada gizlenir.
 */
export async function printLabels(labels: Array<Extract<RenderedLabel, { kind: 'image' }>>, paper: LabelPaper): Promise<void> {
  if (labels.length === 0) return;
  const first = labels[0]!;
  const sheet = LABEL_PAPERS.find((x) => x.key === paper)!;
  const pageW = paper === 'auto' ? first.widthMm : sheet.widthMm;
  const pageH = paper === 'auto' ? first.heightMm : sheet.heightMm;
  const root = document.createElement('div');
  root.className = 'label-print-root';
  const style = document.createElement('style');
  style.textContent = `@page { size: ${pageW}mm ${pageH}mm; margin: 0; } .label-print-page { width: ${pageW}mm; height: ${pageH}mm; }`;
  for (const label of labels) {
    const page = document.createElement('div');
    page.className = 'label-print-page';
    const img = document.createElement('img');
    const size = fitToPaper(label, paper);
    img.src = await toPrinterDots(label.src, size.widthMm, size.heightMm);
    img.alt = '';
    img.style.width = `${size.widthMm}mm`;
    img.style.height = `${size.heightMm}mm`;
    page.append(img);
    root.append(page);
  }
  document.head.append(style);
  document.body.append(root);
  document.body.classList.add('printing-labels');
  await Promise.all([...root.querySelectorAll('img')].map((img) => img.decode().catch(() => undefined)));
  const cleanup = () => {
    if (!root.isConnected) return;
    document.body.classList.remove('printing-labels');
    root.remove();
    style.remove();
  };
  window.addEventListener('afterprint', cleanup, { once: true });
  // Chrome ve Edge'de print() yazdırma penceresi kapanana kadar bekler; afterprint gelmezse yine temizlenir.
  window.print();
  setTimeout(cleanup, 1_000);
}
