import type { Workbook } from 'exceljs';
import type { ProductionPlan, SalesReport } from '../../../server/reports.ts';
import {
  bucketTitle,
  change,
  expectedSales,
  formatCount,
  formatDecimal,
  formatMoney,
  formatRange,
  formatShare,
  GRANULARITY_LABEL,
  HORIZONS,
  openQty,
  productionNeed,
  WEEKDAY_NAMES,
  type Horizon,
} from '../reportView.ts';
import { MARKETPLACE_NAME } from '../view.ts';
import { exportFileName, newWorkbook, saveBlob, styleHeader, workbookBlob } from './excel.ts';
import { downloadPdfDefinition, head, INK, MUTED, NAVY, pageDefinition, RED, tableLayout, type Node } from './pdf.ts';

const MONEY_FORMAT = '#,##0.00 "₺"';
const PERCENT_FORMAT = '0%';
const ASCII: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };
/** Dosya adında Türkçe karakter ve boşluk kalmasın: Modüler, moduler olur. */
const fileSlug = (text: string) =>
  text.toLocaleLowerCase('tr').replace(/[çğıöşü]/g, (c) => ASCII[c] ?? c).replace(/[^a-z0-9]+/g, '-');
const tl = (kurus: number) => Math.round(kurus) / 100;
/** Önceki dönem 0 ise oran boş bırakılır. */
const ratio = (current: number, previous: number) => (previous > 0 ? (current - previous) / previous : null);

/* Satış raporu */

export async function buildReportWorkbook(report: SalesReport, scope: string): Promise<Workbook> {
  const workbook = await newWorkbook(report.generatedAt);
  const title = `Satış raporu: ${formatRange(report.from, report.to)}`;

  const summary = workbook.addWorksheet('Özet');
  summary.columns = [{ width: 30 }, { width: 18 }, { width: 18 }, { width: 14 }];
  summary.addRow([title]).font = { bold: true, size: 14 };
  summary.addRow([scope]);
  summary.addRow([`Önceki dönem: ${formatRange(report.prevFrom, report.prevTo)}`]);
  const headerRow = summary.addRow(['', 'Bu dönem', 'Önceki dönem', 'Değişim']).number;
  styleHeader(summary, headerRow, 4);
  const avg = (t: SalesReport['totals']) => (t.orders > 0 ? t.revenueKurus / t.orders : 0);
  const rows: Array<[string, number, number, boolean]> = [
    ['Satılan adet', report.totals.qty, report.previous.qty, false],
    ['Ciro (KDV dahil)', report.totals.revenueKurus, report.previous.revenueKurus, true],
    ['Sipariş', report.totals.orders, report.previous.orders, false],
    ['Ortalama sipariş tutarı', avg(report.totals), avg(report.previous), true],
    ['Satılan farklı ürün', report.totals.products, report.previous.products, false],
  ];
  for (const [label, current, previous, money] of rows) {
    const row = summary.addRow([label, money ? tl(current) : current, money ? tl(previous) : previous, ratio(current, previous)]);
    if (money) {
      row.getCell(2).numFmt = MONEY_FORMAT;
      row.getCell(3).numFmt = MONEY_FORMAT;
    }
    row.getCell(4).numFmt = PERCENT_FORMAT;
  }
  summary.addRow([]);
  summary.addRow(['İptal edilen adet', report.totals.cancelQty]);
  summary.addRow(['İade edilen adet', report.totals.returnQty]);
  summary.addRow(['Fiyatı gelmeyen adet (ciroya eklenmedi)', report.totals.unpricedQty]);

  const markets = report.markets.map((m) => m.marketplace);
  const products = workbook.addWorksheet('Ürünler');
  const productColumns = [
    { header: 'Sıra', width: 6 },
    { header: 'Stok kodu', width: 24 },
    { header: 'Ürün', width: 46 },
    { header: 'Adet', width: 9 },
    { header: 'Ciro', width: 16 },
    { header: 'Sipariş', width: 9 },
    { header: 'Ortalama fiyat', width: 15 },
    { header: 'Önceki dönem adet', width: 12 },
    { header: 'Adet değişimi', width: 11 },
    { header: 'İptal', width: 8 },
    { header: 'İade', width: 8 },
    ...markets.map((m) => ({ header: MARKETPLACE_NAME[m], width: Math.max(12, MARKETPLACE_NAME[m].length + 2) })),
  ];
  products.columns = productColumns.map((c) => ({ width: c.width }));
  products.addRow(productColumns.map((c) => c.header));
  styleHeader(products, 1, productColumns.length);
  report.products
    .filter((p) => p.qty > 0 || p.cancelQty > 0 || p.returnQty > 0)
    .forEach((p, i) => {
      const row = products.addRow([
        i + 1,
        p.sku === 'KODSUZ' ? '' : p.sku,
        p.productName,
        p.qty,
        tl(p.revenueKurus),
        p.orders,
        p.qty > 0 ? tl(p.revenueKurus / p.qty) : null,
        p.prevQty,
        ratio(p.qty, p.prevQty),
        p.cancelQty,
        p.returnQty,
        ...markets.map((m) => p.byMarketplace[m]?.qty ?? 0),
      ]);
      row.getCell(5).numFmt = MONEY_FORMAT;
      row.getCell(7).numFmt = MONEY_FORMAT;
      row.getCell(9).numFmt = PERCENT_FORMAT;
    });

  const marketSheet = workbook.addWorksheet('Pazaryerleri');
  const marketColumns = ['Mağaza', 'Adet', 'Ciro', 'Sipariş', 'Adet payı', 'Önceki dönem adet', 'Adet değişimi', 'İptal', 'İade'];
  marketSheet.columns = [{ width: 22 }, { width: 9 }, { width: 16 }, { width: 9 }, { width: 10 }, { width: 12 }, { width: 11 }, { width: 8 }, { width: 8 }];
  marketSheet.addRow(marketColumns);
  styleHeader(marketSheet, 1, marketColumns.length);
  for (const m of report.markets) {
    const row = marketSheet.addRow([
      MARKETPLACE_NAME[m.marketplace],
      m.qty,
      tl(m.revenueKurus),
      m.orders,
      report.totals.qty > 0 ? m.qty / report.totals.qty : 0,
      m.prevQty,
      ratio(m.qty, m.prevQty),
      m.cancelQty,
      m.returnQty,
    ]);
    row.getCell(3).numFmt = MONEY_FORMAT;
    row.getCell(5).numFmt = PERCENT_FORMAT;
    row.getCell(7).numFmt = PERCENT_FORMAT;
  }

  const seriesSheet = workbook.addWorksheet(GRANULARITY_LABEL[report.granularity]);
  seriesSheet.columns = [{ width: 32 }, { width: 9 }, { width: 16 }, { width: 9 }];
  seriesSheet.addRow(['Dönem', 'Adet', 'Ciro', 'Sipariş']);
  styleHeader(seriesSheet, 1, 4);
  for (const p of report.series) {
    seriesSheet.addRow([bucketTitle(p, report.granularity), p.qty, tl(p.revenueKurus), p.orders]).getCell(3).numFmt = MONEY_FORMAT;
  }

  const weekdaySheet = workbook.addWorksheet('Haftanın günleri');
  weekdaySheet.columns = [{ width: 14 }, { width: 9 }, { width: 16 }, { width: 8 }, { width: 14 }];
  weekdaySheet.addRow(['Gün', 'Adet', 'Ciro', 'Gün sayısı', 'Günlük ortalama adet']);
  styleHeader(weekdaySheet, 1, 5);
  for (const w of report.weekdays) {
    weekdaySheet.addRow([WEEKDAY_NAMES[w.weekday], w.qty, tl(w.revenueKurus), w.days, w.days > 0 ? w.qty / w.days : 0]).getCell(3).numFmt = MONEY_FORMAT;
  }
  return workbook;
}

export function buildReportPdf(report: SalesReport, scope: string): Record<string, unknown> {
  const title = `Satış raporu: ${formatRange(report.from, report.to)}`;
  const kpi = (label: string, value: string, current: number, previous: number): Node => {
    const delta = change(current, previous);
    const sign = delta.direction === 'up' ? '+' : delta.direction === 'down' ? '−' : '';
    return {
      stack: [
        { text: label, color: MUTED },
        { text: value, fontSize: 16, bold: true, margin: [0, 2, 0, 2] },
        { text: delta.direction === 'up' || delta.direction === 'down' ? `${sign}${delta.text} önceki döneme göre` : delta.text, color: delta.direction === 'down' ? RED : MUTED, fontSize: 8 },
      ],
    };
  };
  const avg = (t: SalesReport['totals']) => (t.orders > 0 ? t.revenueKurus / t.orders : 0);

  const productBody: Node[][] = [[head('Sıra', 'center'), head('Stok kodu'), head('Ürün'), head('Adet', 'right'), head('Ciro', 'right'), head('Pay', 'right'), head('Önceki dönem', 'right')]];
  report.products
    .filter((p) => p.qty > 0)
    .slice(0, 100)
    .forEach((p, i) => {
      productBody.push([
        { text: String(i + 1), alignment: 'center' },
        { text: p.sku === 'KODSUZ' ? 'Stok kodu yok' : p.sku, bold: true },
        p.productName,
        { text: formatCount(p.qty), alignment: 'right', bold: true },
        { text: formatMoney(p.revenueKurus), alignment: 'right' },
        { text: formatShare(p.qty, report.totals.qty), alignment: 'right' },
        { text: formatCount(p.prevQty), alignment: 'right', color: MUTED },
      ]);
    });

  const marketBody: Node[][] = [[head('Mağaza'), head('Adet', 'right'), head('Ciro', 'right'), head('Sipariş', 'right'), head('Pay', 'right'), head('Önceki dönem', 'right')]];
  for (const m of report.markets) {
    marketBody.push([
      MARKETPLACE_NAME[m.marketplace],
      { text: formatCount(m.qty), alignment: 'right', bold: true },
      { text: formatMoney(m.revenueKurus), alignment: 'right' },
      { text: formatCount(m.orders), alignment: 'right' },
      { text: formatShare(m.qty, report.totals.qty), alignment: 'right' },
      { text: formatCount(m.prevQty), alignment: 'right', color: MUTED },
    ]);
  }

  return pageDefinition(title, report.generatedAt, [
    { text: title, fontSize: 18, bold: true },
    { text: `${scope}. Önceki dönem: ${formatRange(report.prevFrom, report.prevTo)}.`, color: MUTED, margin: [0, 2, 0, 12] },
    {
      columns: [
        kpi('Satılan adet', formatCount(report.totals.qty), report.totals.qty, report.previous.qty),
        kpi('Ciro', formatMoney(report.totals.revenueKurus), report.totals.revenueKurus, report.previous.revenueKurus),
        kpi('Sipariş', formatCount(report.totals.orders), report.totals.orders, report.previous.orders),
        kpi('Ortalama sipariş tutarı', formatMoney(avg(report.totals)), avg(report.totals), avg(report.previous)),
      ],
      columnGap: 16,
      margin: [0, 0, 0, 6],
    },
    {
      text: `İptal ${formatCount(report.totals.cancelQty)}, iade ${formatCount(report.totals.returnQty)} adet satışa dahil değil. Ciro KDV dahil, kargo hariç.${report.totals.unpricedQty > 0 ? ` Fiyatı gelmeyen ${formatCount(report.totals.unpricedQty)} adet ciroya eklenmedi.` : ''}`,
      color: MUTED,
      fontSize: 8,
      margin: [0, 0, 0, 14],
    },
    { text: 'Pazaryerlerine göre', fontSize: 13, bold: true, color: NAVY, margin: [0, 0, 0, 6] },
    { table: { headerRows: 1, widths: ['*', 60, 90, 60, 50, 70], body: marketBody }, layout: tableLayout, margin: [0, 0, 0, 16] },
    { text: report.products.filter((p) => p.qty > 0).length > 100 ? 'En çok satan 100 ürün' : 'En çok satan ürünler', fontSize: 13, bold: true, color: NAVY, margin: [0, 0, 0, 6] },
    { table: { headerRows: 1, dontBreakRows: true, widths: [30, 110, '*', 50, 90, 40, 70], body: productBody }, layout: tableLayout },
  ]);
}

export async function downloadReportExcel(report: SalesReport, scope: string): Promise<void> {
  saveBlob(await workbookBlob(await buildReportWorkbook(report, scope)), exportFileName('xlsx', report.generatedAt, 'remaks-satis-raporu'));
}

export async function downloadReportPdf(report: SalesReport, scope: string): Promise<void> {
  await downloadPdfDefinition(buildReportPdf(report, scope), exportFileName('pdf', report.generatedAt, 'remaks-satis-raporu'));
}

/* Üretim planı */

export async function buildProductionWorkbook(plan: ProductionPlan, withProcessing = true, groupLabel: string | null = null): Promise<Workbook> {
  const workbook = await newWorkbook(plan.generatedAt);
  const sheet = workbook.addWorksheet('Üretim planı');
  const columns = [
    { header: 'Stok kodu', width: 24 },
    { header: 'Ürün', width: 46 },
    { header: 'Günlük ortalama satış', width: 12 },
    { header: 'Son 7 gün ortalaması', width: 12 },
    { header: 'Onay bekliyor', width: 10 },
    { header: 'İşlemde', width: 10 },
    { header: 'Eldeki stok', width: 10 },
    ...HORIZONS.map((h) => ({ header: `Üretilecek (${h.label.toLocaleLowerCase('tr')})`, width: 13 })),
  ];
  sheet.columns = columns.map((c) => ({ width: c.width }));
  sheet.addRow([`Üretim planı${groupLabel ? ` (${groupLabel})` : ''}: ortalama satış ${formatRange(plan.basisFrom, plan.basisTo)} dönemine göre`]).font = { bold: true, size: 14 };
  sheet.addRow([
    `Üretilecek = ${withProcessing ? 'açık sipariş (onay bekliyor + işlemde)' : 'onay bekleyen sipariş'} + günlük ortalama × gün − eldeki stok (en az 0). Stoku girilmeyen ürünün stoku 0 sayılır.`,
  ]);
  const headerRow = sheet.addRow(columns.map((c) => c.header)).number;
  styleHeader(sheet, headerRow, columns.length);
  const sorted = [...plan.rows].sort((a, b) => productionNeed(b, 7, withProcessing) - productionNeed(a, 7, withProcessing) || a.sku.localeCompare(b.sku, 'tr'));
  for (const r of sorted) {
    const row = sheet.addRow([
      r.sku === 'KODSUZ' ? '' : r.sku,
      r.productName,
      Math.round(r.avgDaily * 10) / 10,
      Math.round(r.recentAvgDaily * 10) / 10,
      r.approvalQty,
      r.processingQty,
      r.stock,
      ...HORIZONS.map((h) => productionNeed(r, h.days, withProcessing)),
    ]);
    for (let c = columns.length - HORIZONS.length + 1; c <= columns.length; c++) row.getCell(c).font = { bold: true };
  }
  return workbook;
}

/** Atölyeye verilecek liste: yalnızca üretilecek ürünler, büyük yazı, işaretleme sütunu. */
export function buildProductionPdf(plan: ProductionPlan, horizon: Horizon, withProcessing = true, groupLabel: string | null = null): Record<string, unknown> {
  const label = HORIZONS.find((h) => h.days === horizon)!.label;
  const title = `${groupLabel ? `${groupLabel} üretim listesi` : 'Üretim listesi'} (${label.toLocaleLowerCase('tr')})`;
  const rows = plan.rows
    .map((r) => ({ r, need: productionNeed(r, horizon, withProcessing) }))
    .filter((x) => x.need > 0)
    .sort((a, b) => b.need - a.need || a.r.sku.localeCompare(b.r.sku, 'tr'));
  const total = rows.reduce((s, x) => s + x.need, 0);
  const body: Node[][] = [[head('Stok kodu'), head('Ürün'), head('Açık sipariş', 'right'), head('Beklenen satış', 'right'), head('Stok', 'right'), head('Üretilecek', 'right'), head('Tamam', 'center')]];
  for (const { r, need } of rows) {
    body.push([
      { text: r.sku === 'KODSUZ' ? 'Stok kodu yok' : r.sku, bold: true, fontSize: 11 },
      { text: r.productName, fontSize: 10 },
      { text: formatCount(openQty(r, withProcessing)), alignment: 'right', fontSize: 11 },
      { text: formatDecimal(expectedSales(r, horizon)), alignment: 'right', fontSize: 11, color: MUTED },
      { text: r.stock === null ? '–' : formatCount(r.stock), alignment: 'right', fontSize: 11, color: MUTED },
      { text: formatCount(need), alignment: 'right', fontSize: 14, bold: true, color: INK },
      { text: '☐', alignment: 'center', fontSize: 14 },
    ]);
  }
  return pageDefinition(title, plan.generatedAt, [
    { text: title, fontSize: 20, bold: true },
    {
      text: `Toplam ${formatCount(total)} adet, ${formatCount(rows.length)} ürün. Üretilecek = ${withProcessing ? 'açık sipariş' : 'onay bekleyen sipariş'} + günlük ortalama × ${horizon} gün − eldeki stok. Ortalama ${formatRange(plan.basisFrom, plan.basisTo)} satışlarından.`,
      color: MUTED,
      margin: [0, 2, 0, 12],
    },
    rows.length === 0
      ? { text: 'Bu süre için üretilecek ürün yok.', fontSize: 12 }
      : { table: { headerRows: 1, dontBreakRows: true, widths: [120, '*', 60, 70, 50, 70, 40], body }, layout: { ...tableLayout, paddingTop: () => 6, paddingBottom: () => 6 } },
  ]);
}

export async function downloadProductionExcel(plan: ProductionPlan, withProcessing: boolean, groupLabel: string | null): Promise<void> {
  const prefix = `remaks-uretim-plani${groupLabel ? `-${fileSlug(groupLabel)}` : ''}`;
  saveBlob(await workbookBlob(await buildProductionWorkbook(plan, withProcessing, groupLabel)), exportFileName('xlsx', plan.generatedAt, prefix));
}

export async function downloadProductionPdf(plan: ProductionPlan, horizon: Horizon, withProcessing: boolean, groupLabel: string | null): Promise<void> {
  const prefix = `remaks-uretim-listesi${groupLabel ? `-${fileSlug(groupLabel)}` : ''}`;
  await downloadPdfDefinition(buildProductionPdf(plan, horizon, withProcessing, groupLabel), exportFileName('pdf', plan.generatedAt, prefix));
}
