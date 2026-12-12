import ExcelJS from "exceljs";
import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { categories, priceHistory, products, stockMovements, variants } from "@/db/schema";
import { parseTlToKurus } from "@/lib/money";
import { normalizeTr } from "@/lib/text";
import { changeVariantPrice, changeVariantStock, uniqueSlug } from "./service";

const MAX_ROWS = 10_000;

const COLUMNS = [
  { key: "sku", label: "Stok kodu", aliases: ["stok kodu", "sku", "urun kodu", "stokkodu"], width: 22 },
  { key: "barcode", label: "Barkod", aliases: ["barkod", "barcode", "gtin"], width: 18 },
  { key: "name", label: "Ürün adı", aliases: ["urun adi", "urun ismi", "ad", "baslik"], width: 44 },
  { key: "modelCode", label: "Model kodu", aliases: ["model kodu", "model"], width: 16 },
  { key: "category", label: "Kategori", aliases: ["kategori", "kategori adi"], width: 22 },
  { key: "colorName", label: "Renk", aliases: ["renk", "ana renk"], width: 14 },
  { key: "sizeLabel", label: "Ölçü", aliases: ["olcu", "beden", "boyut", "boyut/ebat", "ebat"], width: 12 },
  { key: "price", label: "Fiyat", aliases: ["fiyat", "satis fiyati", "trendyol satis fiyati", "price"], width: 12 },
  { key: "stock", label: "Stok", aliases: ["stok", "stok adedi", "urun stok adedi", "adet"], width: 10 },
  { key: "vatRate", label: "KDV (%)", aliases: ["kdv (%)", "kdv", "kdv orani", "kdv yuzdesi"], width: 9 },
  { key: "stockShipDays", label: "Stoktan kargo (iş günü)", aliases: ["stoktan kargo (is gunu)", "stoktan kargo", "kargoya verilme suresi"], width: 14 },
  { key: "productionDays", label: "Üretim süresi (iş günü)", aliases: ["uretim suresi (is gunu)", "uretim suresi", "termin", "termin suresi"], width: 14 },
  { key: "material", label: "Malzeme", aliases: ["malzeme"], width: 24 },
  { key: "description", label: "Açıklama", aliases: ["aciklama", "urun aciklamasi"], width: 40 },
  { key: "status", label: "Durum", aliases: ["durum"], width: 12 },
] as const;

type ColumnKey = (typeof COLUMNS)[number]["key"];
export type ImportCells = Partial<Record<ColumnKey, string>>;
export type ImportRow = { rowNumber: number; cells: ImportCells };

export class ExcelRejected extends Error {}

const STATUS_NAMES: Record<string, "draft" | "active" | "archived"> = {
  yayinda: "active", satista: "active", aktif: "active", taslak: "draft", pasif: "draft", arsivde: "archived", arsiv: "archived",
};
const STATUS_LABEL = { active: "Yayında", draft: "Taslak", archived: "Arşivde" } as const;

const COLOR_HEX: Record<string, string> = {
  beyaz: "#F1EFEA", siyah: "#1F1F1F", antrasit: "#3D4347", cam: "#C08A4E", mese: "#B59A6E", ceviz: "#6F4A2E", gri: "#8F9498", krem: "#E2DAC8", bej: "#CDBFA6",
  cordoba: "#8B5A3C", "atlantik cam": "#C9A27A", kahverengi: "#7B5136", "safir mese": "#A88B63", safirmese: "#A88B63", sonoma: "#C4A67E", mavi: "#3B6EA5", pembe: "#E8A3B5", yesil: "#5D8A5E", sari: "#E6C34A", kirmizi: "#B83A3A", lila: "#B9A3D0", turuncu: "#E0843A", gold: "#C9A23F", renkli: "#C9A23F", "cok renkli": "#C9A23F",
};

/** Renk adından renk kodu. "Meşe - Beyaz" gibi iki renkli adlarda ilk renk kullanılır. */
export function colorHexOf(colorName: string) {
  const name = normalizeTr(colorName);
  return COLOR_HEX[name] ?? COLOR_HEX[name.split(/s*[-/]s*/)[0]] ?? COLOR_HEX[name.split(" ")[0]] ?? "#8F9498";
}

export async function workbookFromRows(rows: ImportCells[]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Ürünler");
  sheet.columns = COLUMNS.map((column) => ({ header: column.label, key: column.key, width: column.width }));
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  for (const row of rows) sheet.addRow(row);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function cellText(cell: ExcelJS.Cell) {
  const value = cell.value;
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return String(value);
  return String(cell.text ?? "").trim();
}

/** Başlıklar Türkçe karakter ve büyük-küçük harften bağımsız eşleşir; bilinmeyen sütunlar yok sayılır. */
export async function parseWorkbook(buffer: Buffer): Promise<{ rows: ImportRow[]; recognized: string[] }> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new ExcelRejected("Dosya okunamadı. Excel (.xlsx) dosyası yükle.");
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new ExcelRejected("Dosyada sayfa bulunamadı.");

  const columnOf = new Map<number, ColumnKey>();
  sheet.getRow(1).eachCell((cell, colNumber) => {
    const header = normalizeTr(cellText(cell));
    const column = COLUMNS.find((c) => (c.aliases as readonly string[]).includes(header));
    if (column && ![...columnOf.values()].includes(column.key)) columnOf.set(colNumber, column.key);
  });
  if (![...columnOf.values()].includes("sku")) throw new ExcelRejected('"Stok kodu" sütunu bulunamadı. Şablonu indirip başlıkları karşılaştır.');
  if (sheet.rowCount > MAX_ROWS + 1) throw new ExcelRejected(`Tek seferde en fazla ${MAX_ROWS} satır yüklenebilir.`);

  const rows: ImportRow[] = [];
  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
    const row = sheet.getRow(rowNumber);
    const cells: ImportCells = {};
    for (const [colNumber, key] of columnOf) {
      const text = cellText(row.getCell(colNumber));
      if (text) cells[key] = text.slice(0, key === "description" ? 10_000 : 300);
    }
    if (Object.keys(cells).length > 0) rows.push({ rowNumber, cells });
  }
  return { rows, recognized: COLUMNS.filter((c) => [...columnOf.values()].includes(c.key)).map((c) => c.label) };
}

function parseCount(value: string | undefined) {
  if (value === undefined) return undefined;
  const number = Number(value.replace(",", "."));
  return Number.isInteger(number) && number >= 0 && number <= 1_000_000 ? number : null;
}

function parsePrice(value: string | undefined) {
  if (value === undefined) return undefined;
  // Excel sayıyı 1234.5 biçiminde verir.
  const kurus = parseTlToKurus(/^\d+\.\d+$/.test(value) ? Number(value).toFixed(2) : value);
  return kurus && kurus > 0 ? kurus : null;
}

export type PlanLine = {
  rowNumber: number;
  sku: string;
  kind: "update" | "create" | "unchanged" | "error";
  message: string;
};

type VariantRow = typeof variants.$inferSelect;
type ProductRow = typeof products.$inferSelect;

type Conn = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

/** Satırları denetler, ne olacağını söyler. Önizleme ve uygulama aynı kuralı kullanır. */
async function buildPlan(rows: ImportRow[], conn: Conn) {
  const skus = rows.flatMap((row) => (row.cells.sku ? [row.cells.sku] : []));
  const barcodes = rows.flatMap((row) => (row.cells.barcode ? [row.cells.barcode] : []));
  const existing = skus.length
    ? await conn
        .select({ variant: variants, product: products })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .where(inArray(variants.sku, skus))
    : [];
  const bySku = new Map(existing.map((row) => [row.variant.sku, row]));
  const barcodeOwners = barcodes.length
    ? await conn.select({ sku: variants.sku, barcode: variants.barcode }).from(variants).where(inArray(variants.barcode, barcodes))
    : [];
  const categoryRows = await conn.select().from(categories).orderBy(asc(categories.parentId));
  const categoryByName = new Map(categoryRows.map((c) => [normalizeTr(c.name), c]));

  const seenSku = new Set<string>();
  const seenBarcode = new Set<string>();
  const lines: (PlanLine & { apply?: Applied })[] = [];

  for (const { rowNumber, cells } of rows) {
    const sku = cells.sku ?? "";
    const fail = (message: string) => lines.push({ rowNumber, sku, kind: "error", message });
    if (!sku) { fail("Stok kodu boş."); continue; }
    if (seenSku.has(sku)) { fail("Bu stok kodu dosyada birden fazla kez var."); continue; }
    seenSku.add(sku);

    const price = parsePrice(cells.price);
    const stock = parseCount(cells.stock);
    const stockShipDays = parseCount(cells.stockShipDays);
    const productionDays = parseCount(cells.productionDays);
    const vatRate = parseCount(cells.vatRate);
    if (price === null) { fail(`Fiyat geçersiz: ${cells.price}`); continue; }
    if (stock === null) { fail(`Stok geçersiz: ${cells.stock}`); continue; }
    if (stockShipDays === null || (stockShipDays ?? 0) > 365) { fail("Stoktan kargo süresi geçersiz."); continue; }
    if (productionDays === null || (productionDays ?? 0) > 365) { fail("Üretim süresi geçersiz."); continue; }
    if (vatRate === null || (vatRate ?? 0) > 100) { fail(`KDV geçersiz: ${cells.vatRate}. 0 ile 100 arasında tam sayı yaz.`); continue; }
    const status = cells.status ? STATUS_NAMES[normalizeTr(cells.status)] : undefined;
    if (cells.status && !status) { fail(`Durum geçersiz: ${cells.status}. Yayında, Taslak veya Arşivde yaz.`); continue; }

    if (cells.barcode) {
      if (seenBarcode.has(cells.barcode)) { fail("Bu barkod dosyada birden fazla kez var."); continue; }
      const owner = barcodeOwners.find((b) => b.barcode === cells.barcode);
      if (owner && owner.sku !== sku) { fail(`Barkod ${owner.sku} stok koduna ait.`); continue; }
      seenBarcode.add(cells.barcode);
    }

    const current = bySku.get(sku);
    if (current) {
      const changes: string[] = [];
      if (price !== undefined && price !== current.variant.priceKurus) changes.push("fiyat");
      if (stock !== undefined && stock !== current.variant.stock) changes.push("stok");
      if (cells.barcode && cells.barcode !== current.variant.barcode) changes.push("barkod");
      if (stockShipDays !== undefined && stockShipDays !== current.product.stockShipDays) changes.push("stoktan kargo süresi");
      if (productionDays !== undefined && productionDays !== current.product.productionDays) changes.push("üretim süresi");
      if (vatRate !== undefined && vatRate !== current.product.vatRate) changes.push("KDV");
      if (status && status !== current.product.status) changes.push("durum");
      lines.push({
        rowNumber,
        sku,
        kind: changes.length ? "update" : "unchanged",
        message: changes.length ? `Değişecek: ${changes.join(", ")}` : "Değişiklik yok",
        apply: changes.length ? { type: "update", current: current.variant, product: current.product, price, stock, barcode: cells.barcode, stockShipDays, productionDays, vatRate, status } : undefined,
      });
      continue;
    }

    if (!cells.name) { fail("Yeni ürün için ürün adı gerekli."); continue; }
    if (price === undefined) { fail("Yeni ürün için fiyat gerekli."); continue; }
    const category = cells.category ? categoryByName.get(normalizeTr(cells.category)) : undefined;
    if (!category) { fail(cells.category ? `Kategori bulunamadı: ${cells.category}` : "Yeni ürün için kategori gerekli."); continue; }
    lines.push({
      rowNumber,
      sku,
      kind: "create",
      message: `Yeni ürün: ${cells.name}`,
      apply: { type: "create", cells, categoryId: category.id, artKind: category.artKind, price, stock: stock ?? 0, stockShipDays, productionDays, vatRate, status },
    });
  }
  return lines;
}

type Applied =
  | {
      type: "update";
      current: VariantRow;
      product: ProductRow;
      price?: number;
      stock?: number;
      barcode?: string;
      stockShipDays?: number;
      productionDays?: number;
      vatRate?: number;
      status?: "draft" | "active" | "archived";
    }
  | {
      type: "create";
      cells: ImportCells;
      categoryId: number;
      artKind: string;
      price: number;
      stock: number;
      stockShipDays?: number;
      productionDays?: number;
      vatRate?: number;
      status?: "draft" | "active" | "archived";
    };

export async function previewImport(rows: ImportRow[]) {
  const lines = await buildPlan(rows, db);
  return lines.map(({ apply: _apply, ...line }) => line);
}

/** Hatalı satırlar atlanır, geçerliler tek işlemde uygulanır. Aynı dosya tekrar yüklenirse değişiklik olmaz. */
export async function applyImport(rows: ImportRow[]) {
  return db.transaction(async (tx) => {
    const skus = rows.flatMap((row) => (row.cells.sku ? [row.cells.sku] : []));
    if (skus.length) await tx.select({ id: variants.id }).from(variants).where(inArray(variants.sku, skus)).orderBy(asc(variants.id)).for("update");
    const lines = await buildPlan(rows, tx);

    // Yeni satırlar model koduna, yoksa ürün adına göre tek üründe toplanır.
    const groupProduct = new Map<string, number>();
    let updated = 0;
    let created = 0;

    for (const line of lines) {
      const plan = line.apply;
      if (!plan) continue;

      if (plan.type === "update") {
        if (plan.price !== undefined) await changeVariantPrice(tx, plan.current, plan.price);
        if (plan.stock !== undefined) await changeVariantStock(tx, plan.current, plan.stock, "Excel ile güncelleme");
        if (plan.barcode) await tx.update(variants).set({ barcode: plan.barcode }).where(eq(variants.id, plan.current.id));
        const productChange = {
          ...(plan.stockShipDays !== undefined ? { stockShipDays: plan.stockShipDays } : {}),
          ...(plan.productionDays !== undefined ? { productionDays: plan.productionDays } : {}),
          ...(plan.vatRate !== undefined ? { vatRate: plan.vatRate } : {}),
          ...(plan.status ? { status: plan.status } : {}),
        };
        if (Object.keys(productChange).length) {
          await tx.update(products).set({ ...productChange, updatedAt: new Date() }).where(eq(products.id, plan.product.id));
        }
        updated++;
        continue;
      }

      const { cells } = plan;
      const groupKey = cells.modelCode ? `m:${cells.modelCode}` : `a:${normalizeTr(cells.name!)}`;
      let productId = groupProduct.get(groupKey);
      if (!productId && cells.modelCode) {
        const [sameModel] = await tx.select({ id: products.id }).from(products).where(eq(products.modelCode, cells.modelCode)).limit(1);
        productId = sameModel?.id;
      }
      if (!productId) {
        const [product] = await tx
          .insert(products)
          .values({
            categoryId: plan.categoryId,
            name: cells.name!,
            modelCode: cells.modelCode ?? null,
            slug: await uniqueSlug(tx, cells.name!),
            description: cells.description ?? "",
            artKind: plan.artKind,
            material: cells.material ?? "",
            // Görselsiz ve eksik ürün yanlışlıkla satışa çıkmasın: varsayılan taslak.
            status: plan.status ?? "draft",
            ...(plan.stockShipDays !== undefined ? { stockShipDays: plan.stockShipDays } : {}),
            ...(plan.productionDays !== undefined ? { productionDays: plan.productionDays } : {}),
            ...(plan.vatRate !== undefined ? { vatRate: plan.vatRate } : {}),
            searchText: normalizeTr(`${cells.name} ${cells.modelCode ?? ""} ${cells.material ?? ""} ${line.sku} ${cells.barcode ?? ""}`),
          })
          .returning({ id: products.id });
        productId = product.id;
      }
      groupProduct.set(groupKey, productId);

      const colorName = cells.colorName ?? "Standart";
      const [variant] = await tx
        .insert(variants)
        .values({
          productId,
          sku: line.sku,
          barcode: cells.barcode ?? null,
          colorName,
          colorHex: colorHexOf(colorName),
          sizeLabel: cells.sizeLabel ?? null,
          priceKurus: plan.price,
          stock: plan.stock,
        })
        .returning({ id: variants.id });
      await tx.insert(priceHistory).values({ variantId: variant.id, priceKurus: plan.price });
      if (plan.stock > 0) await tx.insert(stockMovements).values({ variantId: variant.id, delta: plan.stock, reason: "Excel ile ilk giriş" });
      created++;
    }

    return {
      updated,
      created,
      unchanged: lines.filter((line) => line.kind === "unchanged").length,
      errors: lines.filter((line) => line.kind === "error").map(({ apply: _apply, ...line }) => line),
    };
  });
}

/** Ürün listesini yeniden yüklenebilir biçimde dışa aktarır. */
export function exportCells(row: {
  sku: string; barcode: string | null; name: string; modelCode: string | null; categoryName: string; colorName: string; sizeLabel: string | null;
  priceKurus: number; stock: number; stockShipDays: number; productionDays: number; vatRate: number; material: string; description: string; status: "draft" | "active" | "archived";
}): ImportCells {
  const guard = (value: string | null) => (value && /^[=+\-@\t\r]/.test(value) ? `'${value}` : (value ?? ""));
  return {
    sku: guard(row.sku),
    barcode: guard(row.barcode),
    name: guard(row.name),
    modelCode: guard(row.modelCode),
    category: row.categoryName,
    colorName: guard(row.colorName),
    sizeLabel: guard(row.sizeLabel),
    price: (row.priceKurus / 100).toFixed(2).replace(".", ","),
    stock: String(row.stock),
    stockShipDays: String(row.stockShipDays),
    productionDays: String(row.productionDays),
    vatRate: String(row.vatRate),
    material: guard(row.material),
    description: guard(row.description),
    status: STATUS_LABEL[row.status],
  };
}
