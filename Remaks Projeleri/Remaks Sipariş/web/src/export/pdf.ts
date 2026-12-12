import type { BoardLine } from '../../../server/board.ts';
import { MARKETPLACES, type Marketplace } from '../../../server/domain.ts';
import {
  countOrders,
  formatDeadline,
  formatFull,
  groupOrderCount,
  groupTotal,
  MARKETPLACE_NAME,
  storeLabel,
  STATUS_LABEL,
  URGENCY_LABEL,
} from '../view.ts';
import type { ExportInput } from './excel.ts';

export const NAVY = '#1E40AF';
export const INK = '#0F172A';
export const MUTED = '#475569';
export const RED = '#B91C1C';
const STRIPE = '#F1F5F9';
const MAX_UNBROKEN_ROWS = 20;

export type Node = Record<string, unknown> | string;

export const head = (text: string, alignment = 'left'): Node => ({
  text,
  bold: true,
  color: '#FFFFFF',
  fillColor: NAVY,
  alignment,
  margin: [0, 3, 0, 3],
});

export const tableLayout = {
  hLineWidth: (i: number) => (i === 0 ? 0 : 0.5),
  vLineWidth: () => 0,
  hLineColor: () => '#CBD5E1',
  paddingLeft: () => 5,
  paddingRight: () => 5,
  paddingTop: () => 3,
  paddingBottom: () => 3,
  fillColor: (rowIndex: number) => (rowIndex > 0 && rowIndex % 2 === 0 ? STRIPE : null),
};

const isActive = (line: BoardLine) => line.panelStatus === 'ONAY_BEKLIYOR' || line.panelStatus === 'ISLEMDE';

function summaryTable(input: ExportInput, logos: Partial<Record<Marketplace, string>>): Node {
  // Çok sütunda adlar sığmaz; logo kalır, altındaki bölümlerde pazaryerinin adı yazar.
  const compact = input.marketplaces.length > 4;
  // Tüm mağazalar dolu olduğunda ürün adına yer kalsın diye sütunlar ve boşluklar daralır.
  const dense = input.marketplaces.length > 8;
  const marketHeads = input.marketplaces.map((m): Node =>
    logos[m]
      ? {
          stack: [
            { image: m, width: 14, alignment: 'center' },
            { text: compact ? storeLabel(m) : MARKETPLACE_NAME[m], color: '#FFFFFF', fontSize: dense ? 5 : compact ? 6 : 7, alignment: 'center', margin: [0, 1, 0, 0] },
          ],
          fillColor: NAVY,
        }
      : { ...(head(MARKETPLACE_NAME[m], 'center') as Record<string, unknown>), fontSize: compact ? 6 : 9 },
  );
  const body: Node[][] = [
    [head('Stok kodu'), head('Ürün'), ...marketHeads, head('Onay bekliyor', 'center'), head('İşlemde', 'center'), head('Toplam adet', 'center'), head('Sipariş sayısı', 'center'), head('En yakın son tarih')],
  ];
  for (const group of input.groups) {
    const active = group.approvalQty + group.processingQty > 0;
    const overdue = active && group.worstUrgency === 'GECIKMIS';
    body.push([
      { text: group.sku === 'KODSUZ' ? 'Stok kodu yok' : group.sku, bold: true },
      group.productName,
      ...input.marketplaces.map((m): Node => ({ text: String(group.qtyByMarketplace[m] ?? '-'), alignment: 'center' })),
      { text: String(group.approvalQty || '-'), alignment: 'center' },
      { text: String(group.processingQty || '-'), alignment: 'center' },
      { text: String(groupTotal(group)), alignment: 'center', bold: true },
      { text: String(groupOrderCount(group)), alignment: 'center' },
      active
        ? { text: `${formatDeadline(group.nearestDeadline, input.now)}${overdue ? ' (gecikti)' : ''}`, color: overdue ? RED : INK, bold: overdue }
        : { text: 'Toplanmıyor', color: MUTED },
    ]);
  }
  return {
    table: {
      headerRows: 1,
      dontBreakRows: true,
      widths: dense
        ? [84, '*', ...input.marketplaces.map(() => 22), 36, 32, 30, 34, 76]
        : [110, '*', ...input.marketplaces.map(() => (compact ? 28 : 46)), 44, 40, 38, 40, 96],
      body,
    },
    layout: dense ? { ...tableLayout, paddingLeft: () => 2, paddingRight: () => 2 } : tableLayout,
  };
}

function marketplaceSection(marketplace: Marketplace, input: ExportInput, logos: Partial<Record<Marketplace, string>>): Node[] {
  const entries = input.groups
    .flatMap((group) => group.lines.filter((l) => l.marketplace === marketplace).map((line) => ({ sku: group.sku, line })));
  if (entries.length === 0) return [];

  const quantity = entries.reduce((sum, e) => sum + e.line.quantity, 0);
  const orderCount = countOrders(entries.map((e) => e.line));
  const title: Node = {
    columns: [
      ...(logos[marketplace] ? [{ image: marketplace, width: 18 }] : []),
      { text: `${MARKETPLACE_NAME[marketplace]}: ${orderCount} sipariş, ${quantity} adet`, fontSize: 13, bold: true, margin: [6, 2, 0, 0] },
    ],
    margin: [0, 16, 0, 6],
  };
  const body: Node[][] = [[head('Sipariş no'), head('Müşteri'), head('Kargo'), head('Stok kodu'), head('Ürün'), head('Adet', 'center'), head('Statü'), head('Son tarih')]];
  for (const { sku, line } of entries) {
    const overdue = isActive(line) && line.urgency === 'GECIKMIS';
    body.push([
      line.orderNumber,
      line.customerName,
      line.cargoCode ? { stack: [line.cargoCompany, { text: line.cargoCode, fontSize: 7, color: MUTED }] } : line.cargoCompany,
      { text: sku === 'KODSUZ' ? 'Stok kodu yok' : sku, bold: true },
      line.productName,
      { text: String(line.quantity), alignment: 'center' },
      STATUS_LABEL[line.panelStatus],
      { text: `${formatDeadline(line.deadlineAt, input.now)}${overdue ? ' (gecikti)' : ''}`, color: overdue ? RED : INK, bold: overdue },
    ]);
  }
  const table: Node = {
    table: { headerRows: 1, dontBreakRows: true, widths: [80, 90, 82, 100, '*', 28, 62, 86], body },
    layout: tableLayout,
  };
  // Başlık tablosundan ayrı sayfada kalmasın. Bir sayfaya sığmayacak uzun listeler bölünebilir.
  return entries.length <= MAX_UNBROKEN_ROWS ? [{ stack: [title, table], unbreakable: true }] : [title, table];
}

/** Müşteri adı ve kargo firması yazılır; adres ve telefon bulunmaz. */
export function buildPdfDefinition(input: ExportInput, logos: Partial<Record<Marketplace, string>> = {}): Record<string, unknown> {
  const approval = input.groups.reduce((sum, g) => sum + g.approvalQty, 0);
  const processing = input.groups.reduce((sum, g) => sum + g.processingQty, 0);
  const overdue = input.groups.reduce(
    (sum, g) => sum + g.lines.filter((l) => isActive(l) && l.urgency === 'GECIKMIS').reduce((s, l) => s + l.quantity, 0),
    0,
  );
  const usedLogos = Object.fromEntries(MARKETPLACES.filter((m) => logos[m]).map((m) => [m, logos[m]!]));

  return {
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [28, 28, 28, 34],
    info: { title: input.title },
    defaultStyle: { font: 'Roboto', fontSize: 9, color: INK },
    images: usedLogos,
    footer: (page: number, pages: number) => ({
      columns: [
        { text: `Oluşturulma: ${formatFull(input.now)}`, color: MUTED, fontSize: 8, margin: [28, 8, 0, 0] },
        { text: `Sayfa ${page} / ${pages}`, alignment: 'right', color: MUTED, fontSize: 8, margin: [0, 8, 28, 0] },
      ],
    }),
    content: [
      { text: input.title, fontSize: 18, bold: true },
      { text: input.filterText, color: MUTED, margin: [0, 2, 0, 8] },
      {
        text: [
          { text: `Toplam: ${countOrders(input.groups.flatMap((g) => g.lines))} sipariş    `, bold: true },
          { text: `Onay bekliyor: ${approval} adet    `, bold: true },
          { text: `İşlemde: ${processing} adet    `, bold: true },
          { text: `${URGENCY_LABEL.GECIKMIS}: ${overdue} adet`, bold: true, color: overdue > 0 ? RED : INK },
        ],
        margin: [0, 0, 0, 10],
      },
      summaryTable(input, logos),
      ...input.marketplaces.flatMap((m) => marketplaceSection(m, input, logos)),
    ],
  };
}

/** Yatay A4, panelin yazı tipi ve alt bilgisiyle; içerik çağırandan gelir. */
export function pageDefinition(title: string, now: number, content: Node[], images: Record<string, string> = {}, orientation = 'landscape'): Record<string, unknown> {
  return {
    pageSize: 'A4',
    pageOrientation: orientation,
    pageMargins: [28, 28, 28, 34],
    info: { title },
    defaultStyle: { font: 'Roboto', fontSize: 9, color: INK },
    images,
    footer: (page: number, pages: number) => ({
      columns: [
        { text: `Oluşturulma: ${formatFull(now)}`, color: MUTED, fontSize: 8, margin: [28, 8, 0, 0] },
        { text: `Sayfa ${page} / ${pages}`, alignment: 'right', color: MUTED, fontSize: 8, margin: [0, 8, 28, 0] },
      ],
    }),
    content,
  };
}

export async function downloadPdfDefinition(definition: Record<string, unknown>, fileName: string): Promise<void> {
  const [{ default: pdfMake }, { default: fonts }] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('pdfmake/build/vfs_fonts'),
  ]);
  const maker = pdfMake as unknown as {
    addVirtualFileSystem(vfs: unknown): void;
    createPdf(definition: unknown): { download(name: string): Promise<void> };
  };
  maker.addVirtualFileSystem(fonts);
  await maker.createPdf(definition).download(fileName);
}

export async function loadLogo(marketplace: Marketplace): Promise<string | null> {
  try {
    const response = await fetch(`/logos/${marketplace}.png`);
    if (!response.ok) return null;
    const blob = await response.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function downloadPdf(input: ExportInput, fileName: string): Promise<void> {
  // Logo yüklenemezse belge yine üretilir, başlıklarda pazaryeri adı yazar.
  const logos: Partial<Record<Marketplace, string>> = {};
  await Promise.all(
    input.marketplaces.map(async (m) => {
      const logo = await loadLogo(m);
      if (logo) logos[m] = logo;
    }),
  );
  await downloadPdfDefinition(buildPdfDefinition(input, logos), fileName);
}
