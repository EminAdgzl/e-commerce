import JSZip from 'jszip';

/**
 * ExcelJS pivot tablo yazamıyor; Excel dosyasına gerçek bir pivot tablo (Özet Tablo) burada elle eklenir.
 * Önbellek kayıtsız yazılır (saveData=0) ve "açılışta yenile" işaretlenir: Excel dosyayı açınca pivotu sayfadaki
 * veriden kendisi kurar. Pivotun görünen hücreleri ayrıca dosyaya yazılır; Excel'den başka bir programda
 * açılsa da özet okunur.
 */

export interface PivotSpec {
  /** Hem verinin hem pivotun durduğu sayfa. */
  sheetName: string;
  /** Verinin 1. satırdaki başlıkları, soldan sağa. */
  headers: string[];
  /** Verinin son satırı (başlık 1. satır). */
  lastRow: number;
  /** Satır alanı (İsim) ve toplanan alan (Adet), 0'dan başlayan sütun sırası. */
  rowField: number;
  dataField: number;
  /** Satır alanındaki farklı değerler, pivotta görüneceği sırayla. */
  items: string[];
  /** Adet sütununun en küçük ve en büyük değeri. */
  minValue: number;
  maxValue: number;
  /** Pivotun sol üst hücresi, 1'den başlar. */
  anchor: { col: number; row: number };
  rowCaption: string;
  dataCaption: string;
  name: string;
}

const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CACHE_REL_TYPE = `${REL_NS}/pivotCacheDefinition`;
const TABLE_REL_TYPE = `${REL_NS}/pivotTable`;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 1 → A, 27 → AA */
export function columnLetter(col: number): string {
  let s = '';
  for (let n = col; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

export function cacheDefinitionXml(spec: PivotSpec): string {
  const ref = `A1:${columnLetter(spec.headers.length)}${spec.lastRow}`;
  const fields = spec.headers
    .map((header, i) => {
      if (i === spec.rowField) {
        const items = spec.items.map((v) => `<s v="${esc(v)}"/>`).join('');
        return `<cacheField name="${esc(header)}" numFmtId="0"><sharedItems count="${spec.items.length}">${items}</sharedItems></cacheField>`;
      }
      if (i === spec.dataField) {
        return (
          `<cacheField name="${esc(header)}" numFmtId="0"><sharedItems containsSemiMixedTypes="0" containsString="0" ` +
          `containsNumber="1" containsInteger="1" minValue="${spec.minValue}" maxValue="${spec.maxValue}"/></cacheField>`
        );
      }
      return `<cacheField name="${esc(header)}" numFmtId="0"><sharedItems/></cacheField>`;
    })
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<pivotCacheDefinition xmlns="${MAIN_NS}" xmlns:r="${REL_NS}" saveData="0" refreshOnLoad="1" ` +
    `createdVersion="6" refreshedVersion="6" minRefreshableVersion="3" recordCount="0">` +
    `<cacheSource type="worksheet"><worksheetSource ref="${ref}" sheet="${esc(spec.sheetName)}"/></cacheSource>` +
    `<cacheFields count="${spec.headers.length}">${fields}</cacheFields></pivotCacheDefinition>`
  );
}

export function pivotTableXml(spec: PivotSpec, cacheId: number): string {
  const k = spec.items.length;
  const left = columnLetter(spec.anchor.col);
  const right = columnLetter(spec.anchor.col + 1);
  // Başlık satırı + her isim bir satır + genel toplam.
  const ref = `${left}${spec.anchor.row}:${right}${spec.anchor.row + k + 1}`;
  const pivotFields = spec.headers
    .map((_, i) => {
      if (i === spec.rowField) {
        const items = spec.items.map((_, x) => `<item x="${x}"/>`).join('');
        return `<pivotField axis="axisRow" showAll="0" sortType="ascending"><items count="${k + 1}">${items}<item t="default"/></items></pivotField>`;
      }
      if (i === spec.dataField) return `<pivotField dataField="1" showAll="0"/>`;
      return `<pivotField showAll="0"/>`;
    })
    .join('');
  const rowItems = spec.items.map((_, x) => (x === 0 ? '<i><x/></i>' : `<i><x v="${x}"/></i>`)).join('') + '<i t="grand"><x/></i>';
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<pivotTableDefinition xmlns="${MAIN_NS}" name="${esc(spec.name)}" cacheId="${cacheId}" applyNumberFormats="0" ` +
    `applyBorderFormats="0" applyFontFormats="0" applyPatternFormats="0" applyAlignmentFormats="0" applyWidthHeightFormats="1" ` +
    `dataCaption="Değerler" updatedVersion="6" minRefreshableVersion="3" useAutoFormatting="1" itemPrintTitles="1" ` +
    `createdVersion="6" indent="0" outline="1" outlineData="1" multipleFieldFilters="0" rowHeaderCaption="${esc(spec.rowCaption)}">` +
    `<location ref="${ref}" firstHeaderRow="1" firstDataRow="1" firstDataCol="1"/>` +
    `<pivotFields count="${spec.headers.length}">${pivotFields}</pivotFields>` +
    `<rowFields count="1"><field x="${spec.rowField}"/></rowFields>` +
    `<rowItems count="${k + 1}">${rowItems}</rowItems>` +
    `<colItems count="1"><i/></colItems>` +
    `<dataFields count="1"><dataField name="${esc(spec.dataCaption)}" fld="${spec.dataField}" baseField="0" baseItem="0"/></dataFields>` +
    `<pivotTableStyleInfo name="PivotStyleMedium9" showRowHeaders="1" showColHeaders="1" showRowStripes="0" showColStripes="0" showLastColumn="1"/>` +
    `</pivotTableDefinition>`
  );
}

/** İlişki dosyasına yeni bir ilişki ekler; dosya yoksa oluşturur. Kullanılan kimliği döndürür. */
function addRelationship(xml: string | null, id: string, type: string, target: string): string {
  const rel = `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`;
  if (!xml) return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${PKG_REL_NS}">${rel}</Relationships>`;
  return xml.replace('</Relationships>', `${rel}</Relationships>`);
}

function addOverride(xml: string, part: string, contentType: string): string {
  return xml.replace('</Types>', `<Override PartName="${part}" ContentType="${contentType}"/></Types>`);
}

export async function addPivotTable(buffer: ArrayBuffer | Uint8Array, spec: PivotSpec): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(buffer);
  const read = async (path: string) => (zip.file(path) ? await zip.file(path)!.async('string') : null);

  const workbook = await read('xl/workbook.xml');
  const workbookRels = await read('xl/_rels/workbook.xml.rels');
  const types = await read('[Content_Types].xml');
  if (!workbook || !workbookRels || !types) throw new Error('Excel dosyası beklenen yapıda değil');

  // Sayfanın dosyası: workbook.xml'deki r:id → workbook.xml.rels'teki hedef.
  const sheetTag = [...workbook.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]).find((tag) => tag.includes(`name="${esc(spec.sheetName)}"`));
  const sheetRelId = sheetTag && /r:id="([^"]+)"/.exec(sheetTag)?.[1];
  const sheetTarget = sheetRelId && new RegExp(`<Relationship[^>]*Id="${sheetRelId}"[^>]*Target="([^"]+)"`).exec(workbookRels)?.[1];
  if (!sheetTarget) throw new Error('Pivot için sayfa bulunamadı');
  const sheetPath = `xl/${sheetTarget.replace(/^\/?xl\//, '')}`;
  const sheetFile = sheetPath.split('/').pop()!;
  const sheetRelsPath = `${sheetPath.slice(0, -sheetFile.length)}_rels/${sheetFile}.rels`;

  const cacheId = 1;
  zip.file('xl/pivotCache/pivotCacheDefinition1.xml', cacheDefinitionXml(spec));
  zip.file('xl/pivotTables/pivotTable1.xml', pivotTableXml(spec, cacheId));
  zip.file('xl/pivotTables/_rels/pivotTable1.xml.rels', addRelationship(null, 'rId1', CACHE_REL_TYPE, '../pivotCache/pivotCacheDefinition1.xml'));
  zip.file(sheetRelsPath, addRelationship(await read(sheetRelsPath), 'rIdPivotTable1', TABLE_REL_TYPE, '../pivotTables/pivotTable1.xml'));
  zip.file('xl/_rels/workbook.xml.rels', addRelationship(workbookRels, 'rIdPivotCache1', CACHE_REL_TYPE, 'pivotCache/pivotCacheDefinition1.xml'));

  // Şemada pivotCaches, calcPr'den sonra gelir.
  const caches = `<pivotCaches><pivotCache cacheId="${cacheId}" r:id="rIdPivotCache1"/></pivotCaches>`;
  const calc = /<calcPr\b[^>]*\/>|<calcPr\b[^>]*>.*?<\/calcPr>/s.exec(workbook);
  zip.file(
    'xl/workbook.xml',
    calc ? workbook.replace(calc[0], calc[0] + caches) : workbook.replace('</workbook>', `${caches}</workbook>`),
  );

  let ct = addOverride(types, '/xl/pivotCache/pivotCacheDefinition1.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheDefinition+xml');
  ct = addOverride(ct, '/xl/pivotTables/pivotTable1.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.pivotTable+xml');
  zip.file('[Content_Types].xml', ct);

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
