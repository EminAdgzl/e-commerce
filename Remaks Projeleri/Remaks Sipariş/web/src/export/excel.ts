import type { Workbook, Worksheet } from 'exceljs';
import type { BoardGroup, BoardLine } from '../../../server/board.ts';
import { baseMarketplace, MARKETPLACES, storeOf, type BaseMarketplace, type Marketplace } from '../../../server/domain.ts';
import { MARKETPLACE_NAME, URGENCY_LABEL } from '../view.ts';

export interface ExportInput {
  groups: BoardGroup[];
  /** Tabloda gösterilecek pazaryerleri; tek pazaryeri seçiliyse yalnızca o. */
  marketplaces: Marketplace[];
  title: string;
  filterText: string;
  now: number;
}

const HEADER_FILL = 'FF1E40AF';
const OVERDUE_TEXT = 'FFB91C1C';
const DATE_FORMAT = 'dd.mm.yyyy hh:mm';
const ISTANBUL_OFFSET_MS = 3 * 3_600_000;

/** Excel saat dilimi bilmez; hücrede İstanbul saati görünsün diye tarih o saate kaydırılır. */
const excelDate = (ms: number | null) => (ms === null ? null : new Date(ms + ISTANBUL_OFFSET_MS));

export function styleHeader(sheet: Worksheet, headerRow: number, columnCount: number): void {
  const row = sheet.getRow(headerRow);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.alignment = { vertical: 'middle', wrapText: true };
  row.height = 32;
  for (let c = 1; c <= columnCount; c++) {
    row.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
  }
  sheet.views = [{ state: 'frozen', ySplit: headerRow }];
  sheet.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow, column: columnCount } };
}

interface FlatLine {
  sku: string;
  line: BoardLine;
}

/** Panelle aynı sıra: en çok adetli ürün üstte, aynı ürünün kalemleri alt alta. */
function flatten(groups: BoardGroup[]): FlatLine[] {
  return groups.flatMap((g) => g.lines.map((line) => ({ sku: g.sku, line })));
}

/** "Ürün isimleri"nde tanımlı olmayan stok kodunun Excel'deki ismi. */
export const MISSING_NAME = 'Yok';
export const LINES_SHEET = 'Sipariş kalemleri';
const NAME_HEADER = 'İsim';
const QTY_HEADER = 'Adet';
const PIVOT_DATA_CAPTION = 'Toplam Adet';

/** Pivotun satırları: her isim ve toplam adedi, ada göre sıralı (Excel'in kendi pivot sırası). */
export function namePivotRows(lines: BoardLine[]): Array<{ name: string; qty: number }> {
  const totals = new Map<string, number>();
  for (const line of lines) {
    const name = line.displayName ?? MISSING_NAME;
    totals.set(name, (totals.get(name) ?? 0) + line.quantity);
  }
  return [...totals].map(([name, qty]) => ({ name, qty })).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
}

interface LinesSheetInfo {
  headers: string[];
  lastRow: number;
  pivot: ReturnType<typeof namePivotRows>;
  pivotCol: number;
}

/**
 * Kullanıcı kararı (2026-12-02): Excel'de yalnızca sipariş kalemleri; "Son tarih"in solunda "İsim" sütunu
 * (eskiden elle DÜŞEYARA ile ekleniyordu) ve verinin sağında İsim → Adet pivot tablosu.
 */
function addLinesSheet(workbook: Workbook, lines: FlatLine[]): LinesSheetInfo {
  const sheet = workbook.addWorksheet(LINES_SHEET);
  const columns = [
    { header: 'Pazaryeri', width: 14 },
    { header: 'Sipariş no', width: 20 },
    { header: 'Pazaryeri stok kodu', width: 26 },
    { header: 'Ürün', width: 46 },
    { header: QTY_HEADER, width: 7 },
    { header: 'Müşteri', width: 24 },
    { header: 'Kargo firması', width: 18 },
    { header: 'Kargo kodu', width: 20 },
    { header: NAME_HEADER, width: 34 },
    { header: 'Son tarih', width: 19 },
    { header: 'Durum', width: 14 },
  ];
  // Pivot, veriden bir boş sütun sonra başlar.
  const pivotCol = columns.length + 2;
  sheet.columns = [...columns.map((c) => ({ width: c.width })), { width: 3 }, { width: 40 }, { width: 13 }];
  sheet.addRow(columns.map((c) => c.header));
  styleHeader(sheet, 1, columns.length);

  const dateColumn = columns.length - 1;
  for (const { line } of lines) {
    const active = line.panelStatus === 'ONAY_BEKLIYOR' || line.panelStatus === 'ISLEMDE';
    const row = sheet.addRow([
      MARKETPLACE_NAME[line.marketplace],
      line.orderNumber,
      line.rawStockCode,
      line.productName,
      line.quantity,
      line.customerName,
      line.cargoCompany,
      // Metin olarak yazılır; sayı olursa Excel 16 haneli kodun sonunu sıfırlar.
      line.cargoCode,
      line.displayName ?? MISSING_NAME,
      excelDate(line.deadlineAt),
      active ? URGENCY_LABEL[line.urgency] : 'Toplanmıyor',
    ]);
    row.getCell(dateColumn).numFmt = DATE_FORMAT;
    if (!line.displayName) row.getCell(dateColumn - 1).font = { color: { argb: OVERDUE_TEXT } };
    if (active && line.urgency === 'GECIKMIS') {
      row.getCell(dateColumn + 1).font = { color: { argb: OVERDUE_TEXT }, bold: true };
    }
  }

  // Pivotun görünen hücreleri: Excel açılışta pivotu yeniden kurar, başka programlar bu değerleri gösterir.
  const pivot = namePivotRows(lines.map((l) => l.line));
  const put = (row: number, values: Array<string | number>, bold = false) => {
    values.forEach((value, i) => {
      const cell = sheet.getRow(row).getCell(pivotCol + i);
      cell.value = value;
      if (bold) cell.font = { bold: true };
    });
  };
  put(1, [NAME_HEADER, PIVOT_DATA_CAPTION], true);
  pivot.forEach((p, i) => put(i + 2, [p.name, p.qty]));
  put(pivot.length + 2, ['Genel Toplam', pivot.reduce((sum, p) => sum + p.qty, 0)], true);

  return { headers: columns.map((c) => c.header), lastRow: lines.length + 1, pivot, pivotCol };
}

export async function newWorkbook(now: number): Promise<Workbook> {
  const module = (await import('exceljs')) as unknown as { Workbook?: typeof Workbook; default?: { Workbook: typeof Workbook } };
  const WorkbookClass = module.Workbook ?? module.default!.Workbook;
  const workbook = new WorkbookClass();
  workbook.creator = 'Remaks sipariş paneli';
  workbook.created = new Date(now);
  return workbook;
}

/**
 * Kullanıcı kararı: her Excel'de hücreler yatay ve dikey ortalı. Tek hücrelik başlık ve açıklama satırları
 * tablonun genişliği kadar birleştirilir; yoksa ortalanan uzun yazı A sütununda kesilirdi.
 */
export function centerAllCells(workbook: Workbook): void {
  for (const sheet of workbook.worksheets) {
    const width = sheet.columnCount;
    sheet.eachRow({ includeEmpty: false }, (row) => {
      if (width > 1 && row.actualCellCount === 1 && row.getCell(1).value !== null && !row.getCell(1).isMerged) {
        sheet.mergeCells(row.number, 1, row.number, width);
      }
      row.eachCell({ includeEmpty: false }, (cell) => {
        cell.alignment = { ...cell.alignment, horizontal: 'center', vertical: 'middle' };
      });
    });
  }
}

export async function workbookBlob(workbook: Workbook): Promise<Blob> {
  centerAllCells(workbook);
  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export async function buildWorkbook(input: ExportInput): Promise<{ workbook: Workbook; lines: LinesSheetInfo }> {
  const workbook = await newWorkbook(input.now);
  const lines = addLinesSheet(workbook, flatten(input.groups));
  return { workbook, lines };
}

/** Sipariş Excel'i: kalemler sayfası ve yanında gerçek (Excel'de açılıp değiştirilebilen) pivot tablo. */
export async function buildExcelBytes(input: ExportInput): Promise<Uint8Array> {
  const { workbook, lines } = await buildWorkbook(input);
  centerAllCells(workbook);
  const buffer = (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
  if (lines.pivot.length === 0) return new Uint8Array(buffer);
  const quantities = input.groups.flatMap((g) => g.lines.map((l) => l.quantity));
  const { addPivotTable } = await import('./pivot.ts');
  return addPivotTable(buffer, {
    sheetName: LINES_SHEET,
    headers: lines.headers,
    lastRow: lines.lastRow,
    rowField: lines.headers.indexOf(NAME_HEADER),
    dataField: lines.headers.indexOf(QTY_HEADER),
    items: lines.pivot.map((p) => p.name),
    minValue: Math.min(...quantities),
    maxValue: Math.max(...quantities),
    anchor: { col: lines.pivotCol, row: 1 },
    rowCaption: NAME_HEADER,
    dataCaption: PIVOT_DATA_CAPTION,
    name: 'İsim özeti',
  });
}

export async function buildExcelBlob(input: ExportInput): Promise<Blob> {
  const bytes = await buildExcelBytes(input);
  return new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** Dosya adındaki pazaryeri kısaltmaları. */
const BASE_SHORT: Record<BaseMarketplace, string> = {
  trendyol: 'TY',
  hepsiburada: 'HB',
  n11: 'N11',
  idefix: 'IDEFIX',
  pazarama: 'PAZARAMA',
  koctas: 'KOCTAS',
  pttavm: 'PTTAVM',
};

/**
 * İndirilen dosyanın adı seçilen mağazalardan kurulur: Trendyol Modaks ve Remaks → "TY-modaks-remaks";
 * birden çok pazaryeri alt çizgiyle ayrılır: "TY-remaks_HB-remaks-violet".
 */
export function storesFileLabel(marketplaces: readonly Marketplace[]): string {
  const byBase = new Map<BaseMarketplace, string[]>();
  for (const m of MARKETPLACES) {
    if (!marketplaces.includes(m)) continue;
    const base = baseMarketplace(m);
    byBase.set(base, [...(byBase.get(base) ?? []), storeOf(m)]);
  }
  if (byBase.size === 0) return 'remaks-siparisler';
  return [...byBase].map(([base, stores]) => [BASE_SHORT[base], ...stores.sort()].join('-')).join('_');
}

export function exportFileName(extension: string, now: number, prefix = 'remaks-siparisler'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${prefix}-${get('year')}${get('month')}${get('day')}-${get('hour')}${get('minute')}.${extension}`;
}

export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
