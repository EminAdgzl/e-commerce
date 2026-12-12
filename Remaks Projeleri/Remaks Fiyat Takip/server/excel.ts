import ExcelJS from 'exceljs';
import type { DatabaseSync } from 'node:sqlite';
import type { CatalogRow } from './catalog.ts';
import { GROUP_LABEL, skuKey, STORES, storeLabel, type Store } from './domain.ts';

const center: Partial<ExcelJS.Alignment> = { horizontal: 'center', vertical: 'middle', wrapText: true };
const tl = (k: number | null) => (k === null ? null : k / 100);

function styleSheet(ws: ExcelJS.Worksheet): void {
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF111111' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.eachRow((row) => row.eachCell((cell) => (cell.alignment = center)));
}

/** Fiyat tablosu: ürün başına bir satır, mağaza başına bir fiyat sütunu; ikinci sayfada bütün ilanlar. */
export async function catalogWorkbook(rows: CatalogRow[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const used = STORES.filter((s) => rows.some((r) => r.listings.some((l) => l.store === s)));
  const grid = wb.addWorksheet('Fiyatlar');
  grid.columns = [
    { header: 'Stok kodu', key: 'sku', width: 24 },
    { header: 'Ürün', key: 'title', width: 50 },
    { header: 'Grup', key: 'group', width: 12 },
    { header: 'Maliyet', key: 'cost', width: 12 },
    { header: 'Taban', key: 'min', width: 12 },
    { header: 'En düşük', key: 'minSale', width: 12 },
    { header: 'En yüksek', key: 'maxSale', width: 12 },
    ...used.map((s) => ({ header: storeLabel(s), key: s, width: 16 })),
  ];
  for (const r of rows) {
    const values: Record<string, unknown> = {
      sku: r.sku,
      title: r.title,
      group: GROUP_LABEL[r.group],
      cost: tl(r.cost),
      min: tl(r.minPrice),
      minSale: tl(r.minSale),
      maxSale: tl(r.maxSale),
    };
    for (const s of used) values[s] = tl(r.listings.find((l) => l.store === s)?.salePrice ?? null);
    grid.addRow(values);
  }
  grid.getColumn('title').alignment = { ...center, horizontal: 'left' };
  for (let c = 4; c <= 7 + used.length; c++) grid.getColumn(c).numFmt = '#,##0.00';
  styleSheet(grid);

  const detail = wb.addWorksheet('İlanlar');
  detail.columns = [
    { header: 'Stok kodu', key: 'sku', width: 24 },
    { header: 'Mağaza', key: 'store', width: 20 },
    { header: 'Pazaryeri stok kodu', key: 'code', width: 24 },
    { header: 'Barkod / SKU', key: 'key', width: 22 },
    { header: 'Satış fiyatı', key: 'sale', width: 14 },
    { header: 'Liste fiyatı', key: 'list', width: 14 },
    { header: 'Stok', key: 'qty', width: 10 },
    { header: 'Durum', key: 'status', width: 16 },
    { header: 'Komisyon %', key: 'comm', width: 12 },
    { header: 'Buybox sırası', key: 'rank', width: 12 },
    { header: 'Buybox fiyatı', key: 'bb', width: 14 },
  ];
  for (const r of rows) {
    for (const l of r.listings) {
      detail.addRow({
        sku: r.sku,
        store: storeLabel(l.store),
        code: l.stockCode,
        key: l.key,
        sale: tl(l.salePrice),
        list: tl(l.listPrice),
        qty: l.quantity,
        status: l.status,
        comm: l.commissionRate,
        rank: l.buybox?.rank ?? null,
        bb: tl(l.buybox?.buyboxPrice ?? null),
      });
    }
  }
  for (const c of ['sale', 'list', 'bb']) detail.getColumn(c).numFmt = '#,##0.00';
  styleSheet(detail);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const PRODUCT_HEADERS = ['Stok kodu', 'Ürün', 'Maliyet', 'Taban fiyat', 'Tavan fiyat', 'Not'];

export async function productTemplate(rows: CatalogRow[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Maliyet ve taban');
  ws.columns = PRODUCT_HEADERS.map((h, i) => ({ header: h, width: i === 1 ? 50 : i === 5 ? 30 : 16 }));
  for (const r of rows) ws.addRow([r.sku, r.title, tl(r.cost), tl(r.minPrice), tl(r.maxPrice), r.note]);
  for (const c of [3, 4, 5]) ws.getColumn(c).numFmt = '#,##0.00';
  styleSheet(ws);
  ws.getColumn(2).alignment = { ...center, horizontal: 'left' };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export interface ProductImport {
  updated: number;
  errors: string[];
}

const cellNumber = (v: ExcelJS.CellValue): number | null | 'hata' => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  if (typeof v === 'object' && v !== null && 'result' in v) return cellNumber((v as { result: ExcelJS.CellValue }).result);
  const n = Number(String(v).trim().replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 'hata';
};

/**
 * Maliyet / taban / tavan yükleme. Boş hücre o alanı değiştirmez. Tek bir hatalı satır varsa hiçbir şey yazılmaz.
 */
export async function importProducts(db: DatabaseSync, data: Buffer, user: string, nowMs: number): Promise<ProductImport> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) return { updated: 0, errors: ['Dosyada sayfa yok'] };
  const header = (ws.getRow(1).values as ExcelJS.CellValue[]).map((v) => String(v ?? '').trim());
  const col = (name: string) => header.indexOf(name);
  const [cSku, cCost, cMin, cMax, cNote] = [col('Stok kodu'), col('Maliyet'), col('Taban fiyat'), col('Tavan fiyat'), col('Not')];
  if (cSku < 0) return { updated: 0, errors: ['"Stok kodu" sütunu bulunamadı. Paneldeki şablonu kullanın.'] };
  const updates: Array<{ sku: string; cost?: number | null; min?: number | null; max?: number | null; note?: string }> = [];
  const errors: string[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const sku = skuKey(String(row.getCell(cSku).value ?? ''));
    if (!sku) return;
    const u: (typeof updates)[number] = { sku };
    for (const [c, field, label] of [[cCost, 'cost', 'Maliyet'], [cMin, 'min', 'Taban'], [cMax, 'max', 'Tavan']] as const) {
      if (c < 0) continue;
      const v = cellNumber(row.getCell(c).value);
      if (v === 'hata' || (typeof v === 'number' && (v < 0 || v > 10_000_000))) errors.push(`Satır ${n}: ${label} geçersiz`);
      else if (v !== null) u[field] = Math.round(v * 100);
    }
    if (cNote >= 0 && row.getCell(cNote).value) u.note = String(row.getCell(cNote).value).trim().slice(0, 300);
    if (u.min != null && u.max != null && u.min > u.max) errors.push(`Satır ${n}: taban tavandan büyük`);
    updates.push(u);
  });
  if (errors.length) return { updated: 0, errors: errors.slice(0, 50) };
  const upsert = db.prepare(`
    INSERT INTO products (sku, cost, min_price, max_price, note, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (sku) DO UPDATE SET
      cost = COALESCE(?, products.cost), min_price = COALESCE(?, products.min_price), max_price = COALESCE(?, products.max_price),
      note = COALESCE(?, products.note), updated_at = excluded.updated_at, updated_by = excluded.updated_by
  `);
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const u of updates) {
      upsert.run(u.sku, u.cost ?? null, u.min ?? null, u.max ?? null, u.note ?? '', nowMs, user, u.cost ?? null, u.min ?? null, u.max ?? null, u.note ?? null);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { updated: updates.length, errors: [] };
}

export const storesInCatalog = (rows: CatalogRow[]): Store[] => STORES.filter((s) => rows.some((r) => r.listings.some((l) => l.store === s)));
