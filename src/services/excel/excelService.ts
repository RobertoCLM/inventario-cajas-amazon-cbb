import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import {
  AuditEntry,
  Box,
  Product,
  RotationTier,
  Sale,
} from '../../types/inventory';
import {
  computeBoxSummary,
  computeProductMetrics,
  createId,
  enforceProductBusinessRules,
  formatBsCompact,
  normalizeProductStatus,
  round2,
} from '../../utils/businessRules';
import { compressImageBlob } from '../../utils/imageCompressor';
import { IPhotoStorage, StoredPhotoRecord } from '../storage/interfaces';
import { buildCanonicalPhotoKey } from '../storage/indexedDbPhotos';

export interface ExcelImportResult {
  box: Box;
  products: Product[];
  photosExtracted: number;
  photoSavingsBytes: number;
  auditEntries: AuditEntry[];
  detectedFormat: 'caja01_base' | 'caja02_marketplace' | 'app_export';
}

function toNum(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const cleaned = val
      .replace(/Bs\.?/gi, '')
      .replace(/\s+/g, '')
      .replace(/\.(?=\d{3}(?:,|$))/g, '')
      .replace(',', '.');
    const parsed = parseFloat(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function toStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function normalizeHeader(h: unknown): string {
  return toStr(h)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Infers a rich semantic category for Caja 02-11 items (whose Excel `Cat.` column stores rotation tiers A/B, B, B/C, C).
 */
function inferSemanticCategory(nombre: string, notas: string): string {
  const text = `${nombre} ${notas}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (/(wifi|repeater|hdmi|usb|cable|teclado|audifon|iem|ps5|gaming|loop|bateria|jack)/.test(text)) {
    if (/(ps5|gaming|teclado)/.test(text)) return 'Gaming y Computación';
    return 'Audio y Electrónica';
  }
  if (/(cautin|soldador|makita|milwaukee|llave|extractor|ferreteria|taller|mecanica|lima|herramienta|precision|plomeria|destapador)/.test(text)) {
    return 'Herramientas';
  }
  if (/(salud|compresa|termica|fisioterapia|masaje|cabestrillo|pastillas|lactancia|elvie|antifaz|alcoholimetro)/.test(text)) {
    return 'Salud y Bienestar';
  }
  if (/(auto|automotor|pinchazos|vehicular|martillo de seguridad|puerta corrediza)/.test(text)) {
    return 'Accesorios Auto';
  }
  if (/(belleza|unas|cera|brochas|dyson|scrunchies|pestanas|bisuteria|joyeria|collar|aretes|estetica)/.test(text)) {
    return 'Belleza y Cuidado';
  }
  if (/(deporte|tobillera|proiron|compresion)/.test(text)) {
    return 'Deporte y Rehabilitación';
  }
  if (/(fotografia|tripode|panoramica|leftfoto)/.test(text)) {
    return 'Fotografía y Accesorios';
  }
  if (/(iluminacion|reflector|led)/.test(text)) {
    return 'Iluminación y Hogar';
  }
  if (/(hogar|quesos|vaso|vaporizador|batidor|reposteria|oficina|bandeja|canaleta|boligrafo|escritorio|soporte|brazo|acuario)/.test(text)) {
    return 'Hogar y Cocina';
  }
  return 'Accesorios y Varios';
}

function extractRotationTier(raw: string): RotationTier {
  const clean = raw.trim().toUpperCase();
  if (clean === 'A' || clean === 'A/B' || clean === 'B' || clean === 'B/C' || clean === 'C') {
    return clean;
  }
  return '';
}

/**
 * Extracts embedded drawing images from an .xlsx archive (ZIP) mapped by 0-based worksheet row index.
 */
async function extractEmbeddedPhotosByRow(
  arrayBuffer: ArrayBuffer,
  sheetIndex1Based: number
): Promise<Map<number, Blob>> {
  const rowToBlob = new Map<number, Blob>();
  try {
    const zip = await JSZip.loadAsync(arrayBuffer);

    // Find which drawing belongs to the target inventory sheet
    const sheetRelsPath = `xl/worksheets/_rels/sheet${sheetIndex1Based}.xml.rels`;
    const sheetRelsFile = zip.file(sheetRelsPath);
    let drawingPath = '';

    if (sheetRelsFile) {
      const relsXml = await sheetRelsFile.async('text');
      const match = relsXml.match(/Target="([^"]*drawings\/drawing\d+\.xml)"/i);
      if (match) {
        drawingPath = match[1].replace(/^(\.\.\/)+/, 'xl/').replace(/^\/+/, '');
        if (!drawingPath.startsWith('xl/')) drawingPath = `xl/${drawingPath}`;
      }
    }

    // Fallback: pick the largest drawing XML (typically the inventory photos drawing, not charts)
    if (!drawingPath) {
      const candidates = Object.keys(zip.files).filter((k) =>
        /^xl\/drawings\/drawing\d+\.xml$/i.test(k)
      );
      let bestLen = -1;
      for (const c of candidates) {
        const txt = await zip.file(c)!.async('text');
        if (txt.includes('blip') && txt.length > bestLen) {
          bestLen = txt.length;
          drawingPath = c;
        }
      }
    }

    if (!drawingPath || !zip.file(drawingPath)) return rowToBlob;

    const drawingFileName = drawingPath.split('/').pop()!;
    const drawingRelsPath = `xl/drawings/_rels/${drawingFileName}.rels`;
    const drawingRelsFile = zip.file(drawingRelsPath);
    if (!drawingRelsFile) return rowToBlob;

    const [drawingXml, drawingRelsXml] = await Promise.all([
      zip.file(drawingPath)!.async('text'),
      drawingRelsFile.async('text'),
    ]);

    const parser = new DOMParser();
    const relsDoc = parser.parseFromString(drawingRelsXml, 'application/xml');
    const relMap = new Map<string, string>();
    const relNodes = Array.from(relsDoc.getElementsByTagName('Relationship'));
    for (const node of relNodes) {
      const id = node.getAttribute('Id');
      const target = node.getAttribute('Target');
      if (id && target) {
        let resolved = target.replace(/^(\.\.\/)+/, 'xl/').replace(/^\/+/, '');
        if (!resolved.startsWith('xl/')) resolved = `xl/${resolved}`;
        relMap.set(id, resolved);
      }
    }

    const drawDoc = parser.parseFromString(drawingXml, 'application/xml');
    const anchors = [
      ...Array.from(drawDoc.getElementsByTagNameNS('*', 'oneCellAnchor')),
      ...Array.from(drawDoc.getElementsByTagNameNS('*', 'twoCellAnchor')),
    ];

    for (const anchor of anchors) {
      const fromEl = anchor.getElementsByTagNameNS('*', 'from')[0];
      const rowEl = fromEl?.getElementsByTagNameNS('*', 'row')[0];
      const blipEl = anchor.getElementsByTagNameNS('*', 'blip')[0];
      if (!rowEl || !blipEl) continue;

      const row0 = parseInt(rowEl.textContent ?? '-1', 10);
      const embedId =
        blipEl.getAttribute('r:embed') ??
        blipEl.getAttributeNS(
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
          'embed'
        );

      if (row0 < 0 || !embedId) continue;
      const mediaPath = relMap.get(embedId);
      if (!mediaPath) continue;
      const mediaFile = zip.file(mediaPath);
      if (!mediaFile) continue;

      // Skip tiny placeholder icons (< 400 bytes)
      const imgBuffer = await mediaFile.async('arraybuffer');
      if (imgBuffer.byteLength < 400) continue;

      const ext = mediaPath.split('.').pop()?.toLowerCase() ?? 'jpeg';
      const mime =
        ext === 'png'
          ? 'image/png'
          : ext === 'webp'
            ? 'image/webp'
            : ext === 'gif'
              ? 'image/gif'
              : 'image/jpeg';

      // Keep first image found per row (avoid overwriting if duplicate marker)
      if (!rowToBlob.has(row0)) {
        rowToBlob.set(row0, new Blob([imgBuffer], { type: mime }));
      }
    }
  } catch (err) {
    console.warn('No se pudieron extraer fotos incrustadas del Excel:', err);
  }
  return rowToBlob;
}

/**
 * Parses any of the user's real Excel files (Caja 01, Caja 02-11 v4, or exported files)
 * using SheetJS + JSZip photo extraction + browser compression + automatic business rule validation.
 */
export async function importExcelWorkbook(
  arrayBuffer: ArrayBuffer,
  fileName: string,
  options: {
    photoStorage: IPhotoStorage;
    overrideBoxCode?: string;
    overrideCostoBs?: number;
    maxImageDimensionPx?: number;
    imageQuality?: number;
  }
): Promise<ExcelImportResult> {
  const wb = XLSX.read(arrayBuffer, { type: 'array', cellFormula: true });
  const sheetNames = wb.SheetNames;
  const auditEntries: AuditEntry[] = [];

  // Identify inventory sheet & summary sheet
  const invSheetName =
    sheetNames.find((n) => /inventario/i.test(n)) ??
    sheetNames.find((n) => !/resumen|dashboard|comparativo|ventas|abonos/i.test(n)) ??
    sheetNames[0];

  const invSheetIdx1Based = sheetNames.indexOf(invSheetName) + 1;
  const invSheet = wb.Sheets[invSheetName];
  const rows: unknown[][] = XLSX.utils.sheet_to_json(invSheet, {
    header: 1,
    defval: '',
    raw: true,
  });

  // Locate header row (look for "codigo" or "producto" in first 12 rows)
  let headerRowIdx = 0;
  for (let r = 0; r < Math.min(12, rows.length); r++) {
    const normalizedCells = (rows[r] ?? []).map(normalizeHeader);
    if (
      normalizedCells.some((c) => c === 'codigo' || c === 'producto modelo' || c === 'producto') &&
      normalizedCells.some((c) => c.includes('cant') || c.includes('estado') || c.includes('precio'))
    ) {
      headerRowIdx = r;
      break;
    }
  }

  const headers = (rows[headerRowIdx] ?? []).map(normalizeHeader);

  // Detect format: Marketplace v4 (Caja 02-11) vs Base Caja 01 / App Export
  const isCaja02Format =
    headers.some((h) => h.includes('rapida min') || h.includes('face min')) &&
    !headers.includes('codigo');

  const detectedFormat: ExcelImportResult['detectedFormat'] = isCaja02Format
    ? 'caja02_marketplace'
    : sheetNames.some((n) => /ventas_y_abonos/i.test(n))
      ? 'app_export'
      : 'caja01_base';

  // Extract Box metadata from Summary/Dashboard sheet if present
  let boxCode = options.overrideBoxCode?.trim() || '';
  let boxName = '';
  let boxProvider = 'Liquidación Amazon (Cochabamba)';
  let boxDate = new Date().toISOString().slice(0, 10);
  let costoPagadoBs = options.overrideCostoBs ?? 1800;
  let tipoCambioBsUsd = 11.8;

  const summarySheetName = sheetNames.find((n) => /resumen|dashboard/i.test(n));
  if (summarySheetName) {
    const sumSheet = wb.Sheets[summarySheetName];
    const sumRows: unknown[][] = XLSX.utils.sheet_to_json(sumSheet, {
      header: 1,
      defval: '',
      raw: true,
    });

    if (detectedFormat === 'caja01_base' || detectedFormat === 'app_export') {
      // Scan label/value pairs in Resumen_Caja_01
      let excelIngresoProy = 0;
      let excelUtilidadRaw = 0;
      for (const r of sumRows) {
        for (let c = 0; c < r.length; c++) {
          const txt = normalizeHeader(r[c]);
          const nextVal = r[c + 2] !== '' && r[c + 2] !== undefined ? r[c + 2] : r[c + 1];
          if (txt.includes('codigo de lote') && !boxCode) {
            boxCode = toStr(nextVal) || toStr(r[3]);
          }
          if (txt.includes('fecha de adquisicion')) {
            const rawDate = toStr(nextVal) || toStr(r[3]);
            if (/^\d{4}-\d{2}-\d{2}/.test(rawDate)) boxDate = rawDate.slice(0, 10);
          }
          if (txt.includes('costo total pagado') && options.overrideCostoBs === undefined) {
            const parsed = toNum(nextVal) || toNum(r[3]);
            if (parsed > 0) costoPagadoBs = parsed;
          }
          if (txt.includes('tipo de cambio')) {
            const tc = toNum(nextVal) || toNum(r[3]);
            if (tc > 0) tipoCambioBsUsd = tc;
          }
          if (txt.includes('ingreso proyectado precio final')) {
            excelIngresoProy = toNum(r[c + 3]) || toNum(r[c + 2]) || toNum(r[c + 1]);
          }
          if (txt.includes('utilidad neta proyectada')) {
            excelUtilidadRaw = toNum(r[c + 3]) || toNum(r[c + 2]) || toNum(r[c + 1]);
          }
        }
      }

      // Regla #2 Audit Detection: Check if original Excel had Utilidad Neta == Ingreso Bruto
      if (
        excelIngresoProy > 0 &&
        costoPagadoBs > 0 &&
        Math.abs(excelUtilidadRaw - excelIngresoProy) < 1
      ) {
        const correctedProfit = round2(excelIngresoProy - costoPagadoBs);
        auditEntries.push({
          id: createId('aud'),
          timestamp: new Date().toISOString(),
          tipo: 'correccion_formula',
          mensaje: `Error de fórmula detectado y corregido en "${summarySheetName}": Utilidad Neta Proyectada figuraba igual al ingreso bruto (${formatBsCompact(excelUtilidadRaw)}).`,
          detalle: `Recalculada automáticamente como Ingreso Proyectado Precio Final (${formatBsCompact(excelIngresoProy)}) − Costo Caja (${formatBsCompact(costoPagadoBs)}) = ${formatBsCompact(correctedProfit)}.`,
        });
      }
    } else if (detectedFormat === 'caja02_marketplace') {
      // Parse Dashboard title & subtitle from Caja 02-11
      const flatText = sumRows
        .slice(0, 5)
        .flat()
        .map(toStr)
        .join(' | ');
      const codeMatch = flatText.match(/CAJA\s*0?(\d+)\s*[-_]\s*(\d+)/i);
      if (codeMatch && !boxCode) {
        boxCode = `CAJA-${codeMatch[1].padStart(2, '0')}-${codeMatch[2]}`;
      }
      const costMatch = flatText.match(/costo\s+base\s+caja[:\s]+([\d.,]+)/i);
      if (costMatch && options.overrideCostoBs === undefined) {
        const parsed = toNum(costMatch[1]);
        if (parsed > 0) costoPagadoBs = parsed;
      }
      boxProvider = 'Lote Amazon Marketplace Cochabamba';
      boxDate = '2026-12-20';
    }
  }

  // Fallback boxCode from filename
  if (!boxCode) {
    const fnMatch = fileName.match(/caja[\s_-]*(\d+(?:[\s_-]+\d+)?)/i);
    if (fnMatch) {
      boxCode = `CAJA-${fnMatch[1].replace(/[\s_]+/g, '-').toUpperCase()}`;
    } else {
      boxCode = `CAJA-${Math.floor(10 + Math.random() * 89)}`;
    }
  }

  if (!boxName) {
    boxName =
      boxCode === 'CAJA-01'
        ? 'Caja 01 — Mixta Hogar, Electrónica y Herramientas'
        : boxCode === 'CAJA-02-11'
          ? 'Caja 02-11 — Lote FB Marketplace (64 ítems)'
          : `Lote ${boxCode} (${fileName})`;
  }

  // Read Comparativo_Cajas for provider info if available
  const compSheetName = sheetNames.find((n) => /comparativo/i.test(n));
  if (compSheetName) {
    const compRows: unknown[][] = XLSX.utils.sheet_to_json(wb.Sheets[compSheetName], {
      header: 1,
      defval: '',
    });
    for (const r of compRows) {
      if (toStr(r[1]).toUpperCase() === boxCode.toUpperCase() && toStr(r[2])) {
        boxProvider = toStr(r[2]);
        break;
      }
    }
  }

  const boxId = `box-${boxCode.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const box: Box = {
    id: boxId,
    codigo: boxCode.toUpperCase(),
    nombre: boxName,
    proveedor: boxProvider,
    fechaCompra: boxDate,
    costoPagadoBs: round2(costoPagadoBs),
    tipoCambioBsUsd: round2(tipoCambioBsUsd),
    estadoLote: 'Activa',
    notas: `Importado desde ${fileName}`,
    createdAt: new Date().toISOString(),
  };

  // Extract embedded photos from workbook ZIP
  const embeddedPhotosByRow = await extractEmbeddedPhotosByRow(arrayBuffer, invSheetIdx1Based);

  const products: Product[] = [];
  let autoFixedStatusCount = 0;
  let personalWithSoldWarningCount = 0;
  let photosExtracted = 0;
  let photoSavingsBytes = 0;

  // Helper to locate column index by multiple aliases
  const findCol = (aliases: string[]): number => {
    for (const alias of aliases) {
      const idx = headers.findIndex((h) => h === alias || h.includes(alias));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const prefixCode = boxCode
    .replace(/^CAJA-/i, 'C')
    .replace(/[^A-Z0-9]/gi, '')
    .slice(0, 5)
    .toUpperCase();

  // Detect 1-based vs 0-based Excel drawing anchor row offset automatically.
  // E.g. Control_Inventario_Ventas_Caja_01 anchors product photos at Excel row 5..44
  // while SheetJS 0-based product rows are 4..43 -> photoRowOffset = 1.
  let firstProductRow = -1;
  let lastProductRow = -1;
  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const firstCell = toStr(row[0]);
    const secondCell = toStr(row[1]);
    const thirdCell = toStr(row[2]);
    if (
      /^(total|sumaria|resumen)/i.test(firstCell) ||
      /^(total|sumaria)/i.test(secondCell) ||
      (!firstCell && !secondCell && !thirdCell)
    ) {
      continue;
    }
    if (firstProductRow === -1) firstProductRow = r;
    lastProductRow = r;
  }

  const photoRowOffset =
    firstProductRow !== -1 &&
    lastProductRow !== -1 &&
    !embeddedPhotosByRow.has(firstProductRow) &&
    embeddedPhotosByRow.has(firstProductRow + 1) &&
    embeddedPhotosByRow.has(lastProductRow + 1)
      ? 1
      : 0;

  const importNowIso = new Date().toISOString();

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const firstCell = toStr(row[0]);
    const secondCell = toStr(row[1]);
    const thirdCell = toStr(row[2]);

    // Stop at total / sumaria rows
    if (
      /^(total|sumaria|resumen)/i.test(firstCell) ||
      /^(total|sumaria)/i.test(secondCell) ||
      (!firstCell && !secondCell && !thirdCell)
    ) {
      continue;
    }

    let product: Product | null = null;

    if (isCaja02Format) {
      // Format B: Inventario_Caja_02_11_Cochabamba-v4.xlsx
      // # | Producto | Cat. | Cant. | Imagen | Rápida Mín. | Rápida Máx. | Rápida Prom. | Rango | Face Mín. | Face Máx. | Face Prom. | Precio Final (Tú) | Precio Efectivo | Estado | Notas
      const colNum = findCol(['#']) !== -1 ? findCol(['#']) : 0;
      const colProd = findCol(['producto']) !== -1 ? findCol(['producto']) : 1;
      const colCat = findCol(['cat']) !== -1 ? findCol(['cat']) : 2;
      const colCant = findCol(['cant']) !== -1 ? findCol(['cant']) : 3;
      const colRapMin = findCol(['rapida min']) !== -1 ? findCol(['rapida min']) : 5;
      const colRapMax = findCol(['rapida max']) !== -1 ? findCol(['rapida max']) : 6;
      const colRapProm = findCol(['rapida prom']) !== -1 ? findCol(['rapida prom']) : 7;
      const colFaceMin = findCol(['face min']) !== -1 ? findCol(['face min']) : 9;
      const colFaceMax = findCol(['face max']) !== -1 ? findCol(['face max']) : 10;
      const colFaceProm = findCol(['face prom']) !== -1 ? findCol(['face prom']) : 11;
      const colPrecioFinalTu = findCol(['precio final']) !== -1 ? findCol(['precio final']) : 12;
      const colPrecioEfectivo = findCol(['precio efectivo']) !== -1 ? findCol(['precio efectivo']) : 13;
      const colEstado = findCol(['estado']) !== -1 ? findCol(['estado']) : 14;
      const colNotas = findCol(['notas']) !== -1 ? findCol(['notas']) : 15;

      const nombre = toStr(row[colProd]);
      if (!nombre) continue;

      const itemNum = Math.max(1, Math.round(toNum(row[colNum]) || products.length + 1));
      const codigo = `C02-${String(itemNum).padStart(3, '0')}`;
      const rotacionTier = extractRotationTier(toStr(row[colCat]));
      const notas = toStr(row[colNotas]);
      const categoria = inferSemanticCategory(nombre, notas);
      const cantidad = toNum(row[colCant]) || 1;

      const rapMin = toNum(row[colRapMin]);
      const rapMax = toNum(row[colRapMax]);
      const rapPromRaw = toNum(row[colRapProm]);
      const precioVentaRapida = round2(
        rapPromRaw > 0 ? rapPromRaw : rapMin > 0 || rapMax > 0 ? (rapMin + rapMax) / 2 : 0
      );

      const faceMin = toNum(row[colFaceMin]);
      const faceMax = toNum(row[colFaceMax]);
      const facePromRaw = toNum(row[colFaceProm]);
      const precioFace = round2(
        facePromRaw > 0 ? facePromRaw : faceMin > 0 || faceMax > 0 ? (faceMin + faceMax) / 2 : 0
      );

      const precioFinalTu = toNum(row[colPrecioFinalTu]);
      const precioEfectivo = toNum(row[colPrecioEfectivo]);
      const precioFinal = round2(
        precioFinalTu > 0 ? precioFinalTu : precioEfectivo > 0 ? precioEfectivo : precioVentaRapida
      );

      const rawStatus = normalizeProductStatus(toStr(row[colEstado]));

      product = {
        id: `${boxId}-${codigo.toLowerCase()}`,
        boxId,
        codigo,
        nombre,
        especificaciones: [
          notas,
          rotacionTier ? `Rotación: ${rotacionTier}` : '',
          rapMin || rapMax ? `Rápida: ${rapMin}–${rapMax} Bs` : '',
          faceMin || faceMax ? `Face: ${faceMin}–${faceMax} Bs` : '',
        ]
          .filter(Boolean)
          .join(' • '),
        categoria,
        rotacionTier,
        cantidad,
        precioMenor: precioVentaRapida,
        precioMayor: precioFace,
        precioVentaRapida,
        precioFace,
        precioFinal,
        estado: rawStatus,
        precioVendidoReal: rawStatus === 'Vendido (100% pagado)' ? round2(precioFinal * cantidad) : 0,
        ventaId: null,
        notas,
      };
    } else {
      // Format A (Caja 01) or App Export (13 base columns)
      const colCodigo = findCol(['codigo']);
      const colFoto = findCol(['foto producto', 'foto']);
      const colProd = findCol(['producto modelo', 'producto']);
      const colSpec = findCol(['especificaciones y detalles', 'especificaciones']);
      const colCat = findCol(['categoria']);
      const colCant = findCol(['cant']);
      const colPMenor = findCol(['precio menor']);
      const colPMayor = findCol(['precio mayor']);
      const colPFinal = findCol(['precio final']);
      const colEstado = findCol(['estado']);
      const colPVendido = findCol(['precio vendido real', 'vendido real']);

      const nombre = toStr(colProd !== -1 ? row[colProd] : row[2]);
      const rawCodigo = toStr(colCodigo !== -1 ? row[colCodigo] : row[0]);
      if (!nombre && !rawCodigo) continue;

      const codigo = rawCodigo || `${prefixCode}-${String(products.length + 1).padStart(3, '0')}`;
      const categoria = toStr(colCat !== -1 ? row[colCat] : '') || inferSemanticCategory(nombre, toStr(row[colSpec]));
      const cantidad = colCant !== -1 ? toNum(row[colCant]) : 1;
      const precioMenor = round2(colPMenor !== -1 ? toNum(row[colPMenor]) : 0);
      const precioMayor = round2(colPMayor !== -1 ? toNum(row[colPMayor]) : 0);
      const precioFinal = round2(
        colPFinal !== -1 ? toNum(row[colPFinal]) : precioMenor > 0 ? precioMenor : precioMayor
      );
      const rawStatus = normalizeProductStatus(colEstado !== -1 ? toStr(row[colEstado]) : '');
      const precioVendidoReal = round2(colPVendido !== -1 ? toNum(row[colPVendido]) : 0);
      const fotoNombre = colFoto !== -1 ? toStr(row[colFoto]) : '';

      if (rawStatus === 'Regalo' && precioVendidoReal > 0) {
        personalWithSoldWarningCount++;
      }

      product = {
        id: `${boxId}-${codigo.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        boxId,
        codigo,
        fotoNombre: fotoNombre || undefined,
        nombre: nombre || `Artículo ${codigo}`,
        especificaciones: colSpec !== -1 ? toStr(row[colSpec]) : '',
        categoria,
        rotacionTier: '',
        cantidad,
        precioMenor,
        precioMayor,
        precioVentaRapida: precioMenor,
        precioFace: precioMayor,
        precioFinal,
        estado: rawStatus,
        precioVendidoReal,
        ventaId: null,
      };
    }

    if (!product) continue;

    // Enforce Mandatory Business Rule #2 on import
    const { product: enforced, autoFixedReason } = enforceProductBusinessRules({
      ...product,
      updatedAt: importNowIso,
    });
    if (autoFixedReason) {
      autoFixedStatusCount++;
    }

    // Attach & compress embedded Excel photo for this exact row (auto-corrected for 1-based anchors)
    const rawBlob = embeddedPhotosByRow.get(r + photoRowOffset);
    if (rawBlob) {
      try {
        const compressed = await compressImageBlob(rawBlob, {
          maxDimension: options.maxImageDimensionPx ?? 720,
          quality: options.imageQuality ?? 0.76,
        });
        const photoKey = buildCanonicalPhotoKey(box.codigo, enforced.codigo);
        const photoRecord: StoredPhotoRecord = {
          key: photoKey,
          boxCode: box.codigo,
          productCode: enforced.codigo,
          fileName: `${enforced.codigo}.webp`,
          dataUrl: compressed.dataUrl,
          sizeBytes: compressed.compressedSizeBytes,
          width: compressed.width,
          height: compressed.height,
          updatedAt: new Date().toISOString(),
        };
        await options.photoStorage.savePhoto(photoRecord);
        enforced.fotoKey = photoKey;
        enforced.fotoNombre = photoRecord.fileName;
        photosExtracted++;
        photoSavingsBytes += Math.max(0, compressed.originalSizeBytes - compressed.compressedSizeBytes);
      } catch (imgErr) {
        console.warn(`No se pudo comprimir foto de ${enforced.codigo}:`, imgErr);
      }
    }

    products.push(enforced);
  }

  if (autoFixedStatusCount > 0) {
    auditEntries.push({
      id: createId('aud'),
      timestamp: new Date().toISOString(),
      tipo: 'correccion_estado',
      mensaje: `Regla de consistencia aplicada en ${box.codigo}: ${autoFixedStatusCount} ítems tenían Precio Vendido Real > 0 marcados como "Disponible".`,
      detalle:
        'Todos fueron actualizados automáticamente a "Vendido (100% pagado)" para reflejar correctamente el avance real de ventas.',
    });
  }

  if (personalWithSoldWarningCount > 0) {
    auditEntries.push({
      id: createId('aud'),
      timestamp: new Date().toISOString(),
      tipo: 'advertencia',
      mensaje: `${personalWithSoldWarningCount} ítem(s) en ${box.codigo} tienen estado "Regalo" con monto en Precio Vendido Real.`,
      detalle:
        'Se mantuvo el estado "Regalo" y el monto vendido se fijó en Bs 0 (descuenta su costo prorrateado en negativo).',
    });
  }

  auditEntries.push({
    id: createId('aud'),
    timestamp: new Date().toISOString(),
    tipo: 'importacion',
    mensaje: `Excel "${fileName}" importado como ${box.codigo}: ${products.length} ítems y ${photosExtracted} fotos incrustadas comprimidas.`,
  });

  return {
    box,
    products,
    photosExtracted,
    photoSavingsBytes,
    auditEntries,
    detectedFormat,
  };
}

/**
 * Builds the Excel (.xlsx) workbook as a Blob + fileName (used for BOTH local downloads
 * and direct uploads to Google Drive's Exportables/ folder).
 */
export function buildInventoryExcelBlob(params: {
  boxes: Box[];
  products: Product[];
  sales: Sale[];
  selectedBoxId: string | 'ALL';
}): { blob: Blob; fileName: string; workbook: XLSX.WorkBook } {
  const { boxes, products, sales, selectedBoxId } = params;
  const wb = XLSX.utils.book_new();

  const targetBoxes =
    selectedBoxId === 'ALL' ? boxes : boxes.filter((b) => b.id === selectedBoxId);
  const targetBoxIds = new Set(targetBoxes.map((b) => b.id));
  const targetProducts = products
    .filter((p) => targetBoxIds.has(p.boxId))
    .sort(
      (a, b) =>
        a.nombre.trim().localeCompare(b.nombre.trim(), 'es', { sensitivity: 'base', numeric: true }) ||
        a.codigo.localeCompare(b.codigo, 'es', { numeric: true })
    );

  const boxMap = new Map<string, Box>(boxes.map((b) => [b.id, b]));
  const salesMap = new Map<string, Sale>(sales.map((s) => [s.id, s]));

  const unitsByBox = new Map<string, number>();
  for (const p of products) {
    unitsByBox.set(p.boxId, (unitsByBox.get(p.boxId) ?? 0) + Math.max(0, p.cantidad));
  }

  // 1. Resumen Sheet (corrected formulas & financial summary)
  const summary = computeBoxSummary(boxes, products, sales, selectedBoxId);
  const resumenRows = [
    ['CONTROL DE INVENTARIO, VENTAS Y RENTABILIDAD — Amazing.Goldstore (COCHABAMBA, Bs)'],
    [`Generado el ${new Date().toLocaleString('es-BO')}`],
    [],
    ['1. PARÁMETROS DE INVERSIÓN', '', '2. PROYECCIÓN Y RECUPERACIÓN REAL (LÓGICA CORREGIDA)', ''],
    ['Código de Lote / Caja:', summary.boxCodigo, 'Proyección Venta Rápida (Bs):', summary.proyeccionVentaRapida],
    ['Nombre / Descripción:', summary.boxNombre, 'Proyección Publicado Face (Bs):', summary.proyeccionFace],
    ['Costo Total Pagado por la Caja (Bs):', summary.costoBaseCaja, 'Ingreso Proyectado Precio Final (Bs):', summary.proyeccionPrecioFinal],
    ['Equivalente Inversión en Dólares ($):', summary.costoBaseUsd, 'Utilidad Neta Proyectada (Precio Final - Costo):', summary.utilidadNetaProyectada],
    ['Total de Ítems:', summary.totalItems, 'ROI Proyectado (%):', `${summary.roiProyectadoPct}%`],
    ['Total de Unidades:', summary.totalUnidades, 'Ingreso Cobrado Real en Mano (Bs):', summary.ingresoCobradoReal],
    ['Costo Promedio Unitario Prorrateado (Bs):', summary.costoUnitarioPromedio, 'Por Cobrar en la Calle / Saldos (Bs):', summary.porCobrarCalle],
    ['Valor Uso Personal (Incluido en Vendido, Bs):', summary.valorUsoPersonal, '% Recuperación Real de la Caja:', `${summary.porcentajeRecuperacionReal}%`],
    ['Costo de Regalos Descontado (Bs):', round2(-summary.costoRegalos), 'Valor P. Final Regalos (Bs):', summary.valorRegalosPrecioFinal],
  ];
  const wsResumen = XLSX.utils.aoa_to_sheet(resumenRows);
  wsResumen['!cols'] = [{ wch: 40 }, { wch: 24 }, { wch: 44 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsResumen, 'Resumen_Caja');

  // 2. Inventario Sheet — STRICTLY the 13 mandatory base columns in exact order
  const invHeaders = [
    'Código',
    'Foto Producto',
    'Producto / Modelo',
    'Especificaciones',
    'Categoría',
    'Cant.',
    'Precio Menor (Bs)',
    'Precio Mayor (Bs)',
    'Precio Final (Bs)',
    'Estado',
    'Precio Vendido Real (Bs)',
    'Costo Prorrateado (Bs)',
    'Ganancia Neta Ítem (Bs)',
  ];

  const invDataRows = targetProducts.map((p) => {
    const box = boxMap.get(p.boxId);
    const m = computeProductMetrics(p, box, unitsByBox.get(p.boxId) ?? 0, salesMap);
    return [
      p.codigo,
      p.fotoKey ? `${p.fotoKey}.webp` : p.fotoNombre || '',
      p.nombre,
      p.especificaciones,
      p.categoria,
      p.cantidad,
      p.precioMenor,
      p.precioMayor,
      p.precioFinal,
      p.estado,
      p.precioVendidoReal,
      m.costoProrrateado,
      m.gananciaNetaItem,
    ];
  });

  const wsInv = XLSX.utils.aoa_to_sheet([invHeaders, ...invDataRows]);
  wsInv['!cols'] = [
    { wch: 12 },
    { wch: 22 },
    { wch: 42 },
    { wch: 48 },
    { wch: 24 },
    { wch: 8 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 24 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, wsInv, 'Inventario');

  // 3. Ventas_y_Abonos Sheet
  const salesHeaders = [
    'ID Venta',
    'Tipo',
    'Fecha',
    'Próx. Fecha Pago',
    'Cliente',
    'Teléfono',
    'Ítems / Lote Incluido',
    'Total Venta (Bs)',
    'Total Pagado (Bs)',
    'Saldo Pendiente (Bs)',
    'Cant. Pagos',
    'Entregado',
    'Estado de Pago',
    'Notas',
  ];
  const filteredSales =
    selectedBoxId === 'ALL'
      ? sales
      : sales.filter(
          (s) =>
            s.items.some((i) => i.boxId === selectedBoxId) ||
            (s.items.length === 0 && s.boxId === selectedBoxId)
        );

  const salesRows = filteredSales.map((s) => {
    const isLote = s.tipoVenta === 'lote_libre' || s.items.length === 0;
    const desc = isLote
      ? `[LOTE] ${s.loteDescripcion || 'Lote para cliente'}${s.loteCantidadAprox ? ` (~${s.loteCantidadAprox} pzas)` : ''}`
      : s.items.map((i) => `${i.codigo} (${i.nombre})`).join(' | ');
    return [
      s.id,
      isLote ? 'Lote Cliente' : s.items.length > 1 ? 'Combo' : 'Individual',
      s.fecha,
      s.fechaProximoPago || '',
      s.cliente,
      s.telefono,
      desc,
      s.totalVenta,
      s.totalPagado,
      s.saldoPendiente,
      s.abonos.length,
      s.entregado ? 'Sí' : 'No',
      s.estadoPago,
      s.notas,
    ];
  });
  const wsSales = XLSX.utils.aoa_to_sheet([salesHeaders, ...salesRows]);
  wsSales['!cols'] = [
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
    { wch: 16 },
    { wch: 24 },
    { wch: 16 },
    { wch: 48 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
    { wch: 11 },
    { wch: 10 },
    { wch: 16 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSales, 'Ventas_y_Abonos');

  // 4. Historial_Abonos Sheet
  const abonoHeaders = ['ID Venta', 'Cliente', 'Fecha Abono', 'Monto (Bs)', 'Método', 'Nota'];
  const abonoRows = filteredSales.flatMap((s) =>
    s.abonos.map((a) => [s.id, s.cliente, a.fecha, a.montoBs, a.metodo, a.nota])
  );
  const wsAbonos = XLSX.utils.aoa_to_sheet([abonoHeaders, ...abonoRows]);
  wsAbonos['!cols'] = [
    { wch: 12 },
    { wch: 24 },
    { wch: 14 },
    { wch: 14 },
    { wch: 16 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(wb, wsAbonos, 'Historial_Abonos');

  // 5. Comparativo_Cajas Sheet
  const compHeaders = [
    'Código Lote',
    'Nombre / Tipo Caja',
    'Fecha Compra',
    'Costo Base (Bs)',
    'Cant. Ítems',
    'Proyección Rápida (Bs)',
    'Proyección Face (Bs)',
    'Proyección Final (Bs)',
    'Utilidad Neta Proyectada (Bs)',
    'Cobrado Real (Bs)',
    'Por Cobrar (Bs)',
    '% Recuperación Real',
  ];
  const compRows = boxes.map((b) => {
    const k = computeBoxSummary(boxes, products, sales, b.id);
    return [
      b.codigo,
      b.nombre,
      b.fechaCompra,
      k.costoBaseCaja,
      k.totalItems,
      k.proyeccionVentaRapida,
      k.proyeccionFace,
      k.proyeccionPrecioFinal,
      k.utilidadNetaProyectada,
      k.ingresoCobradoReal,
      k.porCobrarCalle,
      `${k.porcentajeRecuperacionReal}%`,
    ];
  });
  const wsComp = XLSX.utils.aoa_to_sheet([compHeaders, ...compRows]);
  wsComp['!cols'] = compHeaders.map(() => ({ wch: 20 }));
  XLSX.utils.book_append_sheet(wb, wsComp, 'Comparativo_Cajas');

  const safeCode = summary.boxCodigo.replace(/[^a-zA-Z0-9_-]/g, '_');
  const today = new Date().toISOString().slice(0, 10);
  const fileName = `Inventario_${safeCode}_${today}.xlsx`;
  const arrayOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const blob = new Blob([arrayOut], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  return { blob, fileName, workbook: wb };
}

/**
 * Exports Excel (.xlsx) directly to the user's device.
 */
export function exportInventoryToExcel(params: {
  boxes: Box[];
  products: Product[];
  sales: Sale[];
  selectedBoxId: string | 'ALL';
}) {
  const { workbook, fileName } = buildInventoryExcelBlob(params);
  XLSX.writeFile(workbook, fileName);
}
