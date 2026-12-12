import type { Workbook } from 'exceljs';
import { productionGroup } from '../../../server/domain.ts';
import type { ProductionPlan } from '../../../server/reports.ts';
import { GROUP_LABEL } from '../view.ts';
import { exportFileName, newWorkbook, saveBlob, styleHeader, workbookBlob } from './excel.ts';

/**
 * Stokun Excel'le toplu girişi. Şablon üretim planındaki ürünleri ve kayıtlı stoku içerir; kullanıcı
 * "Eldeki stok" sütununu doldurup geri yükler. Boş bırakılan stok hücresi değiştirilmez.
 */

export interface StockRow {
  sku: string;
  quantity: number;
}

export interface StockProblem {
  row: number;
  sku: string;
  error: string;
}

const norm = (value: unknown) =>
  String(value ?? '')
    .toLocaleLowerCase('tr')
    .replace(/\s+/g, ' ')
    .trim();

/** Excel hücresi metin, sayı, formül sonucu ya da zengin metin olabilir. */
function cellValue(value: unknown): unknown {
  if (value && typeof value === 'object') {
    const v = value as { result?: unknown; richText?: Array<{ text: string }>; text?: string };
    if (v.result !== undefined) return v.result;
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('');
    if (typeof v.text === 'string') return v.text;
  }
  return value;
}

const STOCK_HEADERS = ['eldeki stok', 'stok', 'stok adedi', 'mevcut stok', 'adet'];

/**
 * Satırlardan stok listesini çıkarır. Başlık satırı "Stok kodu" sütununu içeren ilk satırdır; stok sütunu
 * "Eldeki stok", "Stok", "Stok adedi", "Mevcut stok" ya da "Adet" başlığıdır. Satır numaraları Excel'deki gibi 1'den başlar.
 */
export function readStockRows(rows: unknown[][]): { items: StockRow[]; problems: StockProblem[]; empty: number } {
  const headerIndex = rows.findIndex((row) => row.some((cell) => norm(cellValue(cell)) === 'stok kodu'));
  if (headerIndex < 0) return { items: [], problems: [{ row: 0, sku: '', error: '"Stok kodu" başlıklı sütun bulunamadı' }], empty: 0 };
  const header = rows[headerIndex]!.map((cell) => norm(cellValue(cell)));
  const skuCol = header.indexOf('stok kodu');
  const stockCol = header.findIndex((h) => STOCK_HEADERS.includes(h));
  if (stockCol < 0) return { items: [], problems: [{ row: headerIndex + 1, sku: '', error: '"Eldeki stok" başlıklı sütun bulunamadı' }], empty: 0 };

  const items: StockRow[] = [];
  const problems: StockProblem[] = [];
  const seen = new Map<string, number>();
  let empty = 0;
  rows.slice(headerIndex + 1).forEach((row, i) => {
    const excelRow = headerIndex + 2 + i;
    const sku = String(cellValue(row[skuCol]) ?? '').trim();
    const raw = cellValue(row[stockCol]);
    if (!sku) return;
    if (raw === null || raw === undefined || String(raw).trim() === '') {
      empty++;
      return;
    }
    const quantity = typeof raw === 'number' ? raw : Number(String(raw).trim().replace(/\./g, '').replace(',', '.'));
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 1_000_000) {
      problems.push({ row: excelRow, sku, error: `Stok tam sayı olmalı (yazılan: ${String(raw)})` });
      return;
    }
    if (seen.has(sku)) {
      problems.push({ row: excelRow, sku, error: `Aynı stok kodu ${seen.get(sku)}. satırda da var` });
      return;
    }
    seen.set(sku, excelRow);
    items.push({ sku, quantity });
  });
  return { items, problems, empty };
}

export async function parseStockFile(buffer: ArrayBuffer): Promise<ReturnType<typeof readStockRows>> {
  const workbook = await newWorkbook(Date.now());
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { items: [], problems: [{ row: 0, sku: '', error: 'Dosyada sayfa yok' }], empty: 0 };
  const rows: unknown[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row) => {
    // ExcelJS satır değerlerini 1'den başlatır; 0. eleman boştur.
    rows.push((row.values as unknown[]).slice(1));
  });
  return readStockRows(rows);
}

export async function buildStockTemplate(plan: ProductionPlan): Promise<Workbook> {
  const workbook = await newWorkbook(plan.generatedAt);
  const sheet = workbook.addWorksheet('Stok');
  const columns = [
    { header: 'Stok kodu', width: 26 },
    { header: 'Ürün', width: 60 },
    { header: 'Üretim grubu', width: 14 },
    { header: 'Eldeki stok', width: 14 },
  ];
  sheet.columns = columns.map((c) => ({ width: c.width }));
  sheet.addRow(columns.map((c) => c.header));
  styleHeader(sheet, 1, columns.length);
  const rows = plan.rows
    .filter((r) => r.sku !== 'KODSUZ')
    .sort((a, b) => productionGroup(a.sku).localeCompare(productionGroup(b.sku)) || a.sku.localeCompare(b.sku, 'tr'));
  for (const r of rows) {
    const row = sheet.addRow([r.sku, r.productName, GROUP_LABEL[productionGroup(r.sku)], r.stock]);
    row.getCell(4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF9C3' } };
  }
  return workbook;
}

export async function downloadStockTemplate(plan: ProductionPlan): Promise<void> {
  saveBlob(await workbookBlob(await buildStockTemplate(plan)), exportFileName('xlsx', plan.generatedAt, 'remaks-stok-sablonu'));
}
