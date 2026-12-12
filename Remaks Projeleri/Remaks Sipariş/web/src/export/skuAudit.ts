import type { Workbook, Worksheet } from 'exceljs';
import type { Marketplace } from '../../../server/domain.ts';
import type { SkuAudit } from '../../../server/skuAudit.ts';
import { GROUP_LABEL, MARKETPLACE_NAME } from '../view.ts';
import { exportFileName, newWorkbook, saveBlob, styleHeader, workbookBlob } from './excel.ts';

const DATE_FORMAT = 'dd.mm.yyyy';
const ISTANBUL_OFFSET_MS = 3 * 3_600_000;
const BAND = 'FFF1F5F9';
const WARN = 'FFFEF3C7';

const excelDate = (ms: number | null) => (ms === null ? null : new Date(ms + ISTANBUL_OFFSET_MS));
const stores = (list: Marketplace[]) => list.map((m) => MARKETPLACE_NAME[m]).join(', ');

function setup(sheet: Worksheet, columns: Array<{ header: string; width: number }>): void {
  sheet.columns = columns.map((c) => ({ width: c.width }));
  sheet.addRow(columns.map((c) => c.header));
  styleHeader(sheet, 1, columns.length);
}

/** Aynı soruna ait satırlar aynı zemin rengini alır; sıradaki sorun diğer renge geçer. */
function band(sheet: Worksheet, from: number, to: number, columns: number, shaded: boolean): void {
  if (!shaded) return;
  for (let r = from; r <= to; r++) {
    for (let c = 1; c <= columns; c++) sheet.getRow(r).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAND } };
  }
}

export async function buildSkuAuditWorkbook(audit: SkuAudit): Promise<Workbook> {
  const workbook = await newWorkbook(audit.generatedAt);

  const about = workbook.addWorksheet('Açıklama');
  about.columns = [{ width: 28 }, { width: 100 }];
  about.addRow(['Stok kodu ve ürün adı kontrolü']).font = { bold: true, size: 14 };
  about.addRow(['Hazırlanma', excelDate(audit.generatedAt)]).getCell(2).numFmt = 'dd.mm.yyyy hh:mm';
  about.addRow([]);
  const rows: Array<[string, string]> = [
    ['Aynı kod, farklı ad', `${audit.codeConflicts.length} stok kodu birden çok ürün adıyla satılmış. Kod başka bir ürüne de verilmiş ya da ürün adı mağazalarda farklı yazılmış olabilir.`],
    ['Aynı ad, farklı kod', `${audit.nameConflicts.length} ürün adı birden çok stok koduyla satılmış. Aynı ürün farklı kodlarla listelenmiş olabilir.`],
    ['Kodu eksik veya hatalı', `${audit.badCodes.length} ürünün stok kodu boş, yalnızca Hepsiburada kodu, "merchantSku" yazısı ya da yalnızca rakam.`],
    ['Not sütunu', '"Aynı mağazada" yazanlar kesin hatadır: aynı mağazada aynı kod iki farklı ürüne verilmiş ya da aynı ürün iki kodla listelenmiş. Bunlar listenin başındadır.'],
    ['Karşılaştırma', 'Büyük/küçük harf, virgül, fazla boşluk ve Trendyol\'un eklediği "one size" fark sayılmaz. Panelde yapılan stok kodu eşlemesi değil, pazaryerinin gönderdiği kod kullanılır.'],
    ['Kapsam', 'Panelde kayıtlı tüm siparişler (Nisan 2026 sonrası), tüm statüler. Adet, o kod ve adla verilen sipariş adedidir.'],
  ];
  for (const [label, text] of rows) {
    const row = about.addRow([label, text]);
    row.getCell(1).font = { bold: true };
    row.alignment = { wrapText: true, vertical: 'top' };
  }

  const codes = workbook.addWorksheet('Aynı kod, farklı ad');
  const codeColumns = [
    { header: 'Stok kodu', width: 24 },
    { header: 'Üretim grubu', width: 12 },
    { header: 'Not', width: 22 },
    { header: 'Ad sayısı', width: 8 },
    { header: 'Ürün adı', width: 70 },
    { header: 'Mağazalar', width: 40 },
    { header: 'Adet', width: 8 },
    { header: 'Son sipariş', width: 12 },
    { header: 'Doğru ad / yapılacak', width: 36 },
  ];
  setup(codes, codeColumns);
  audit.codeConflicts.forEach((conflict, i) => {
    const first = codes.rowCount + 1;
    conflict.names.forEach((name, j) => {
      const row = codes.addRow([
        j === 0 ? conflict.code : '',
        j === 0 ? GROUP_LABEL[conflict.group] : '',
        j === 0 ? (conflict.sameStore ? 'Aynı mağazada' : 'Farklı mağazalarda') : '',
        j === 0 ? conflict.names.length : '',
        name.value,
        stores(name.marketplaces),
        name.qty,
        excelDate(name.lastOrderAt),
        '',
      ]);
      row.getCell(8).numFmt = DATE_FORMAT;
      row.alignment = { vertical: 'top', wrapText: true };
      if (j === 0) row.getCell(1).font = { bold: true };
      if (j === 0 && conflict.sameStore) row.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: WARN } };
    });
    band(codes, first, codes.rowCount, codeColumns.length - 1, i % 2 === 1);
  });

  const names = workbook.addWorksheet('Aynı ad, farklı kod');
  const nameColumns = [
    { header: 'Ürün adı', width: 60 },
    { header: 'Not', width: 22 },
    { header: 'Kod sayısı', width: 8 },
    { header: 'Stok kodu', width: 24 },
    { header: 'Üretim grubu', width: 12 },
    { header: 'Mağazalar', width: 40 },
    { header: 'Adet', width: 8 },
    { header: 'Son sipariş', width: 12 },
    { header: 'Doğru kod / yapılacak', width: 36 },
  ];
  setup(names, nameColumns);
  audit.nameConflicts.forEach((conflict, i) => {
    const first = names.rowCount + 1;
    conflict.codes.forEach((code, j) => {
      const row = names.addRow([
        j === 0 ? conflict.name : '',
        j === 0 ? (conflict.sameStore ? 'Aynı mağazada' : 'Farklı mağazalarda') : '',
        j === 0 ? conflict.codes.length : '',
        code.value,
        GROUP_LABEL[code.group],
        stores(code.marketplaces),
        code.qty,
        excelDate(code.lastOrderAt),
        '',
      ]);
      row.getCell(8).numFmt = DATE_FORMAT;
      row.alignment = { vertical: 'top', wrapText: true };
      if (j === 0) row.getCell(1).font = { bold: true };
      row.getCell(4).font = { bold: true };
      if (j === 0 && conflict.sameStore) row.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: WARN } };
    });
    band(names, first, names.rowCount, nameColumns.length - 1, i % 2 === 1);
  });

  const bad = workbook.addWorksheet('Kodu eksik veya hatalı');
  const badColumns = [
    { header: 'Mağaza', width: 22 },
    { header: 'Gelen stok kodu', width: 24 },
    { header: 'Sorun', width: 44 },
    { header: 'Ürün adı', width: 70 },
    { header: 'Adet', width: 8 },
    { header: 'Son sipariş', width: 12 },
    { header: 'Doğru kod', width: 24 },
  ];
  setup(bad, badColumns);
  for (const b of audit.badCodes) {
    const row = bad.addRow([MARKETPLACE_NAME[b.marketplace], b.code, b.problem, b.productName, b.qty, excelDate(b.lastOrderAt), '']);
    row.getCell(6).numFmt = DATE_FORMAT;
    row.alignment = { vertical: 'top', wrapText: true };
  }
  return workbook;
}

export async function downloadSkuAudit(audit: SkuAudit): Promise<void> {
  saveBlob(await workbookBlob(await buildSkuAuditWorkbook(audit)), exportFileName('xlsx', audit.generatedAt, 'remaks-stok-kodu-kontrolu'));
}
