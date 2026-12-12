import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import type { BoardGroup, BoardLine } from '../../../server/board.ts';
import { applyFilters, describeFilters, DUE_NOW, INITIAL_FILTERS, urgencySetOrders, matchesLineDetail, orderTotals, restrictToMarketplaces, statusTotals, urgencyOrderTotals, type SearchField } from '../view.ts';
import JSZip from 'jszip';
import { buildExcelBlob, buildWorkbook, exportFileName, storesFileLabel, type ExportInput } from './excel.ts';
import { buildPdfDefinition } from './pdf.ts';

const NOW = Date.parse('2026-11-06T12:00:00+03:00');
const DEADLINE = Date.parse('2026-11-06T09:30:00+03:00');

function line(overrides: Partial<BoardLine> = {}): BoardLine {
  return {
    marketplace: 'trendyol',
    packageId: 'P1',
    lineId: 'L1',
    orderNumber: 'SIP-1',
    rawStockCode: 'RMK-1',
    productName: 'Şık Koltuk İğne Ağaç',
    displayName: null,
    customerName: 'İpek Şahin',
    cargoCompany: 'Aras Kargo',
    cargoCode: '7330012345678901',
    quantity: 2,
    rawStatus: 'Created',
    panelStatus: 'ONAY_BEKLIYOR',
    deadlineAt: DEADLINE,
    extensionDeadlineAt: null,
    orderDate: null,
    urgency: 'GECIKMIS',
    stale: false,
    ...overrides,
  };
}

test('müşteri adıyla aranır, yalnızca o müşterinin kalemi kalır ve grup açık gelir', () => {
  const group: BoardGroup = {
    sku: 'RMK-9',
    productName: 'Koltuk',
    displayName: null,
    needsMapping: false,
    approvalQty: 3,
    processingQty: 0,
    otherQty: 0,
    qtyByMarketplace: { trendyol: 3 },
    worstUrgency: 'GECIKMIS',
    nearestDeadline: DEADLINE,
    lines: [line({ lineId: 'A' }), line({ lineId: 'B', packageId: 'P2', customerName: 'Ali Veli', quantity: 1 })],
  };
  const found = applyFilters([group], { ...INITIAL_FILTERS, query: 'ipek' });
  assert.deepEqual(found[0]?.lines.map((l) => l.lineId), ['A']);
  assert.equal(found[0]?.approvalQty, 2);
  assert.equal(matchesLineDetail(group, 'ipek'), true);
  assert.equal(matchesLineDetail(group, 'RMK-9'), false);
  assert.equal(matchesLineDetail(group, ''), false);
});

test('arama alanı seçilince yalnızca o alanda aranır', () => {
  const group = (sku: string, name: string, lines: BoardLine[]): BoardGroup => ({
    sku,
    productName: name,
    displayName: null,
    needsMapping: false,
    approvalQty: lines.length,
    processingQty: 0,
    otherQty: 0,
    qtyByMarketplace: { trendyol: lines.length },
    worstUrgency: 'GECIKMIS',
    nearestDeadline: DEADLINE,
    lines,
  });
  const groups = [
    // 1499 stok kodunda.
    group('RMKM-1P-1499', 'Kitaplık', [line({ lineId: 'A', rawStockCode: 'RMKM-1P-1499', orderNumber: '7001' })]),
    // 1499 ürün adında.
    group('RMKM-1P-0001', 'Raf 1499 Model', [line({ lineId: 'B', rawStockCode: 'RMKM-1P-0001', orderNumber: '7002' })]),
    // 1499 sipariş numarasında ve kargo kodunda.
    group('RMKM-1P-0002', 'Masa', [line({ lineId: 'C', rawStockCode: 'RMKM-1P-0002', orderNumber: '881499', cargoCode: '73300001499', cargoCompany: 'Yurtiçi Kargo' })]),
  ];
  const skus = (searchField: SearchField, query = '1499') => applyFilters(groups, { ...INITIAL_FILTERS, query, searchField }).map((g) => g.sku);

  assert.deepEqual(skus('hepsi').sort(), ['RMKM-1P-0001', 'RMKM-1P-0002', 'RMKM-1P-1499']);
  assert.deepEqual(skus('stok'), ['RMKM-1P-1499']);
  assert.deepEqual(skus('urun'), ['RMKM-1P-0001']);
  assert.deepEqual(skus('siparis'), ['RMKM-1P-0002']);
  assert.deepEqual(skus('kargoKodu'), ['RMKM-1P-0002']);
  assert.deepEqual(skus('kargoFirma', 'yurtiçi'), ['RMKM-1P-0002']);
  assert.equal(skus('musteri', 'ipek').length, 3);
  assert.deepEqual(skus('musteri', '1499'), []);
  // Sipariş numarasıyla bulunan grup açık gelir; stok koduyla bulunan zaten görünür.
  assert.equal(matchesLineDetail(groups[2]!, '1499', 'siparis'), true);
  assert.equal(matchesLineDetail(groups[0]!, '1499', 'stok'), false);
});

test('Excel kalem sayfasında müşteri ve kargo firması var', async () => {
  const group: BoardGroup = {
    sku: 'RMK-9',
    productName: 'Koltuk',
    displayName: null,
    needsMapping: false,
    approvalQty: 2,
    processingQty: 0,
    otherQty: 0,
    qtyByMarketplace: { trendyol: 2 },
    worstUrgency: 'GECIKMIS',
    nearestDeadline: DEADLINE,
    lines: [line()],
  };
  const { workbook } = await buildWorkbook({ groups: [group], marketplaces: ['trendyol'], title: 'T', filterText: 'F', now: NOW });
  const sheet = workbook.getWorksheet('Sipariş kalemleri')!;
  const headers = sheet.getRow(1).values as unknown[];
  const values = sheet.getRow(2).values as unknown[];
  assert.equal(values[headers.indexOf('Müşteri')], 'İpek Şahin');
  assert.equal(values[headers.indexOf('Kargo firması')], 'Aras Kargo');
});

const groups: BoardGroup[] = [
  {
    sku: 'RMK-1',
    productName: 'Şık Koltuk İğne Ağaç',
    displayName: null,
    needsMapping: false,
    approvalQty: 2,
    processingQty: 3,
    otherQty: 0,
    qtyByMarketplace: { trendyol: 2, n11: 3 },
    worstUrgency: 'GECIKMIS',
    nearestDeadline: DEADLINE,
    lines: [
      line(),
      line({ marketplace: 'n11', packageId: 'N1', lineId: 'NL', orderNumber: 'SIP-2', quantity: 3, panelStatus: 'ISLEMDE', rawStatus: 'Picking', urgency: 'BUGUN', deadlineAt: NOW + 3_600_000 }),
    ],
  },
  {
    sku: 'KODSUZ',
    // Excel'de formül gibi çalışmamalı
    productName: '=HYPERLINK("http://kotu.test","tikla")',
    displayName: null,
    needsMapping: true,
    approvalQty: 1,
    processingQty: 0,
    otherQty: 0,
    qtyByMarketplace: { hepsiburada: 1 },
    worstUrgency: 'YARIN',
    nearestDeadline: null,
    lines: [line({ marketplace: 'hepsiburada', packageId: '', lineId: 'H1', orderNumber: 'SIP-3', rawStockCode: '', quantity: 1, urgency: 'YARIN', deadlineAt: null })],
  },
];

const input: ExportInput = {
  groups,
  marketplaces: ['trendyol', 'hepsiburada', 'n11'],
  title: 'Remaks sipariş listesi',
  filterText: 'Pazaryeri: Tümü',
  now: NOW,
};

async function readBack(data: ExportInput) {
  const blob = await buildExcelBlob(data);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  return workbook;
}

test('Excel yalnızca sipariş kalemleri sayfasıdır (kullanıcı kararı 2026-12-02)', async () => {
  const workbook = await readBack(input);
  assert.deepEqual(workbook.worksheets.map((s) => s.name), ['Sipariş kalemleri']);
  assert.equal(workbook.getWorksheet('Sipariş kalemleri')!.getRow(3).getCell(2).value, 'SIP-2');
});

test('kalem sayfasında "Son tarih"in solunda İsim sütunu var; ismi olmayan kod "Yok" yazılır', async () => {
  const named = [{ ...groups[0]!, lines: [line({ displayName: 'Plus Portmanto Meşe' }), groups[0]!.lines[1]!] }, groups[1]!];
  const lines = (await readBack({ ...input, groups: named })).getWorksheet('Sipariş kalemleri')!;
  const lineHeader = lines.getRow(1).values as unknown[];
  // Kullanıcı kararı: kalem sayfasında bu sütunlar yok.
  for (const removed of ['Paket no', 'Ana stok kodu', 'Statü', 'Pazaryeri statüsü']) assert.ok(!lineHeader.includes(removed), removed);
  assert.deepEqual(lineHeader.slice(1, 12), ['Pazaryeri', 'Sipariş no', 'Pazaryeri stok kodu', 'Ürün', 'Adet', 'Müşteri', 'Kargo firması', 'Kargo kodu', 'İsim', 'Son tarih', 'Durum']);
  const first = lines.getRow(2);
  assert.equal(first.getCell(9).value, 'Plus Portmanto Meşe');
  assert.equal(first.getCell(10).numFmt, 'dd.mm.yyyy hh:mm');
  assert.equal(first.getCell(11).value, 'Gecikmiş');
  assert.equal(lines.getRow(3).getCell(9).value, 'Yok');
});

test('kalemlerin sağında İsim → Adet pivot tablosu var; dosyada gerçek pivot tanımı bulunur', async () => {
  const named = [{ ...groups[0]!, lines: [line({ displayName: 'Plus Portmanto Meşe' }), groups[0]!.lines[1]!] }, groups[1]!];
  const blob = await buildExcelBlob({ ...input, groups: named });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  const sheet = workbook.getWorksheet('Sipariş kalemleri')!;
  const pivot = (row: number) => [sheet.getRow(row).getCell(13).value, sheet.getRow(row).getCell(14).value];
  assert.deepEqual(pivot(1), ['İsim', 'Toplam Adet']);
  assert.deepEqual(pivot(2), ['Plus Portmanto Meşe', 2]);
  assert.deepEqual(pivot(3), ['Yok', 4]);
  assert.deepEqual(pivot(4), ['Genel Toplam', 6]);

  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const table = await zip.file('xl/pivotTables/pivotTable1.xml')!.async('string');
  assert.match(table, /<location ref="M1:N4"/);
  assert.match(table, /<rowFields count="1"><field x="8"\/><\/rowFields>/);
  assert.match(table, /<dataField name="Toplam Adet" fld="4"/);
  const cache = await zip.file('xl/pivotCache/pivotCacheDefinition1.xml')!.async('string');
  assert.match(cache, /<worksheetSource ref="A1:K4" sheet="Sipariş kalemleri"\/>/);
  assert.match(cache, /<s v="Plus Portmanto Meşe"\/><s v="Yok"\/>/);
  assert.match(await zip.file('xl/workbook.xml')!.async('string'), /<pivotCaches><pivotCache cacheId="1" r:id="rIdPivotCache1"\/><\/pivotCaches>/);
  assert.match(await zip.file('xl/worksheets/_rels/sheet1.xml.rels')!.async('string'), /pivotTables\/pivotTable1\.xml/);
  assert.match(await zip.file('[Content_Types].xml')!.async('string'), /pivotTable\+xml/);
});

test('her Excel sayfasında hücreler yatay ve dikey ortalı', async () => {
  const workbook = await readBack(input);
  for (const sheet of workbook.worksheets) {
    sheet.eachRow((row) =>
      row.eachCell((cell) => {
        assert.equal(cell.alignment?.horizontal, 'center', `${sheet.name} ${cell.address}`);
        assert.equal(cell.alignment?.vertical, 'middle', `${sheet.name} ${cell.address}`);
      }),
    );
  }
});

test('dosya adı seçilen mağazalardan kurulur', () => {
  assert.equal(storesFileLabel(['trendyol', 'trendyol_modaks']), 'TY-modaks-remaks');
  assert.equal(storesFileLabel(['trendyol_modaks']), 'TY-modaks');
  assert.equal(storesFileLabel(['hepsiburada_violet', 'trendyol', 'hepsiburada']), 'TY-remaks_HB-remaks-violet');
  assert.equal(storesFileLabel(['n11', 'pttavm']), 'N11-remaks_PTTAVM-remaks');
  assert.equal(storesFileLabel([]), 'remaks-siparisler');
  assert.equal(exportFileName('xlsx', NOW, storesFileLabel(['trendyol', 'trendyol_modaks'])), 'TY-modaks-remaks-20261106-1200.xlsx');
});

test('indirmede seçilen pazaryerleri kalır, adetler yeniden hesaplanır', () => {
  const only = restrictToMarketplaces(groups, new Set(['n11', 'hepsiburada'] as const));
  assert.deepEqual(only.map((g) => g.sku), ['RMK-1', 'KODSUZ']);
  assert.deepEqual(only[0]!.qtyByMarketplace, { n11: 3 });
  assert.equal(only[0]!.approvalQty, 0);
  assert.equal(only[0]!.processingQty, 3);
  assert.equal(restrictToMarketplaces(groups, new Set(['pazarama'] as const)).length, 0);
});

test('ürünler ve kalemler her zaman en çoktan en aza sıralanır', () => {
  const urgentSmall: BoardGroup = { ...groups[1]!, sku: 'AZ-AMA-ACIL', approvalQty: 1, worstUrgency: 'GECIKMIS', lines: [line({ lineId: 'X', rawStockCode: 'AZ', quantity: 1, urgency: 'GECIKMIS' })] };
  const big: BoardGroup = {
    ...groups[0]!,
    sku: 'COK',
    worstUrgency: 'SONRA',
    lines: [
      line({ lineId: 'A', rawStockCode: 'COK', quantity: 1, urgency: 'SONRA' }),
      line({ lineId: 'B', rawStockCode: 'COK', quantity: 9, urgency: 'SONRA' }),
    ],
  };
  const sorted = applyFilters([urgentSmall, big], INITIAL_FILTERS);
  assert.deepEqual(sorted.map((g) => g.sku), ['COK', 'AZ-AMA-ACIL']);
  assert.deepEqual(sorted[0]?.lines.map((l) => l.quantity), [9, 1]);
});

test('son tarih düğmeleri sipariş sayar, aynı paketin iki kalemi bir sayılır', () => {
  const two: BoardGroup = {
    ...groups[0]!,
    lines: [line({ lineId: 'A' }), line({ lineId: 'B' }), line({ packageId: 'P2', lineId: 'C', urgency: 'BUGUN' })],
  };
  const totals = urgencyOrderTotals([two], INITIAL_FILTERS);
  assert.equal(totals.GECIKMIS, 1);
  assert.equal(totals.BUGUN, 1);
});

test('gecikmiş ve bugün birlikte seçilince ikisi de listelenir, yarın dışarıda kalır', () => {
  const mixed: BoardGroup = {
    ...groups[0]!,
    lines: [
      line({ lineId: 'A', urgency: 'GECIKMIS' }),
      line({ packageId: 'P2', lineId: 'B', urgency: 'BUGUN' }),
      line({ packageId: 'P3', lineId: 'C', urgency: 'YARIN' }),
    ],
  };
  const filters = { ...INITIAL_FILTERS, urgency: DUE_NOW };
  const found = applyFilters([mixed], filters);
  assert.deepEqual(found[0]?.lines.map((l) => l.lineId), ['A', 'B']);
  assert.equal(urgencySetOrders([mixed], INITIAL_FILTERS, DUE_NOW), 2);
  assert.match(describeFilters({ ...INITIAL_FILTERS, urgency: ['BUGUN', 'GECIKMIS'] }), /Son tarih: Gecikmiş \+ Bugün/);
  assert.match(describeFilters(INITIAL_FILTERS), /Son tarih: Tümü/);
});

test('Excel tarihi gerçek tarih hücresidir ve İstanbul saatini gösterir', async () => {
  const sheet = (await readBack(input)).getWorksheet('Sipariş kalemleri')!;
  const cell = sheet.getRow(2).getCell(10);
  assert.ok(cell.value instanceof Date);
  // Excel saat dilimi tutmadığı için hücredeki saat 09:30 olmalı
  assert.equal((cell.value as Date).toISOString().slice(11, 16), '09:30');
  assert.equal(cell.numFmt, 'dd.mm.yyyy hh:mm');
});

test('Excel ürün adını formül olarak çalıştırmaz', async () => {
  const sheet = (await readBack({ ...input, groups: [{ ...groups[1]!, lines: [line({ productName: '=HYPERLINK("http://kotu.test","tikla")' })] }] })).getWorksheet('Sipariş kalemleri')!;
  const cell = sheet.getRow(2).getCell(4);
  assert.equal(cell.type, ExcelJS.ValueType.String);
  assert.equal(cell.formula, undefined);
});

test('tek pazaryeri seçiliyse yalnızca onun kalemleri iner', async () => {
  const filtered = applyFilters(groups, { ...INITIAL_FILTERS, marketplace: 'n11' });
  const workbook = await readBack({ ...input, groups: filtered, marketplaces: ['n11'] });
  assert.deepEqual(workbook.worksheets.map((s) => s.name), ['Sipariş kalemleri']);
  assert.equal(workbook.getWorksheet('Sipariş kalemleri')!.getRow(2).getCell(1).value, 'n11 Remaks');
  assert.equal(workbook.getWorksheet('Sipariş kalemleri')!.getRow(3).getCell(1).value, null);
});

test('dosya adı İstanbul saatini kullanır', () => {
  assert.equal(exportFileName('xlsx', NOW), 'remaks-siparisler-20261106-1200.xlsx');
});

test('PDF tanımı filtreli adetleri ve pazaryeri bölümlerini içerir, logo yoksa da üretilir', () => {
  const definition = buildPdfDefinition(input);
  const text = JSON.stringify(definition.content);
  assert.match(text, /Onay bekliyor: 3 adet/);
  assert.match(text, /İşlemde: 3 adet/);
  assert.match(text, /Gecikmiş: 2 adet/);
  assert.match(text, /Toplam: 3 sipariş/);
  assert.match(text, /Trendyol Remaks: 1 sipariş, 2 adet/);
  assert.match(text, /Hepsiburada Remaks: 1 sipariş, 1 adet/);
  assert.match(text, /n11 Remaks: 1 sipariş, 3 adet/);
  assert.match(text, /Sipariş sayısı/);
  assert.match(text, /gecikti/);
  assert.deepEqual(definition.images, {});
});

test('PDF pazaryeri başlığı kısa listede tablosundan ayrılmaz, uzun listede sayfa bölünebilir', () => {
  const content = buildPdfDefinition(input).content as Array<Record<string, unknown>>;
  assert.ok(content.filter((node) => node.unbreakable === true).length === 3);

  const lines = Array.from({ length: 21 }, (_, i) => line({ lineId: `L${i}`, orderNumber: `SIP-${i}` }));
  const long = buildPdfDefinition({ ...input, marketplaces: ['trendyol'], groups: [{ ...groups[0]!, lines }] });
  assert.ok(!(long.content as Array<Record<string, unknown>>).some((node) => node.unbreakable === true));
});

test('PDF kullanılan logoları tanımlar', () => {
  const definition = buildPdfDefinition(input, { trendyol: 'data:image/png;base64,AAAA' });
  assert.deepEqual(Object.keys(definition.images as object), ['trendyol']);
});

test('sipariş sayısı paket başına bir sayılır, adetten bağımsızdır', () => {
  const twoLines: BoardGroup = {
    ...groups[0]!,
    lines: [
      line({ lineId: 'A', quantity: 5 }),
      line({ lineId: 'B', quantity: 2 }),
      line({ packageId: 'P2', lineId: 'C', quantity: 1 }),
      line({ marketplace: 'hepsiburada', packageId: '', orderNumber: 'H-1', lineId: 'D' }),
      line({ marketplace: 'hepsiburada', packageId: '', orderNumber: 'H-1', lineId: 'E' }),
    ],
  };
  const orders = orderTotals([twoLines], INITIAL_FILTERS);
  assert.equal(orders.onay, 3);
  assert.equal(statusTotals([twoLines], INITIAL_FILTERS).onay, 12);
});

test('statü sekmesi sayıları seçili statüden etkilenmez', () => {
  const totals = statusTotals(groups, { ...INITIAL_FILTERS, status: 'islemde' });
  assert.deepEqual(totals, { hepsi: 6, onay: 3, islemde: 3, odeme: 0, tanimsiz: 0 });
});
