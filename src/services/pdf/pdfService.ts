import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Box, Product, Sale } from '../../types/inventory';
import { StoredPhotoRecord } from '../storage/interfaces';
import {
  computeBoxSummary,
  computeProductMetrics,
  formatBs,
  formatBsCompact,
  formatPct,
  round2,
} from '../../utils/businessRules';

export type PdfReportType = 'completo' | 'catalogo' | 'cobranza';

export interface GeneratedPdfResult {
  blob: Blob;
  fileName: string;
}

/**
 * Converts a stored WebP/PNG/JPEG data URL to a lightweight JPEG data URL
 * so jsPDF embeds product thumbnails reliably across all browsers.
 */
async function dataUrlToJpeg(dataUrl: string, sizePx = 120): Promise<string | null> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = dataUrl;
    });

    const canvas = document.createElement('canvas');
    const scale = Math.min(1, sizePx / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    canvas.width = Math.max(1, Math.round((img.naturalWidth || sizePx) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || sizePx) * scale));

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch {
    return null;
  }
}

/**
 * Generates a print-ready US Letter Portrait (Tamaño Carta Vertical: 215.9 x 279.4 mm) PDF.
 */
export async function generateInventoryPdfBlob(params: {
  boxes: Box[];
  products: Product[];
  sales: Sale[];
  photos: Map<string, StoredPhotoRecord>;
  selectedBoxId: string | 'ALL';
  reportType: PdfReportType;
  includePhotos?: boolean;
}): Promise<GeneratedPdfResult> {
  const {
    boxes,
    products,
    sales,
    photos,
    selectedBoxId,
    reportType,
    includePhotos = true,
  } = params;

  // US Letter Portrait (Tamaño Carta Vertical: 215.9mm x 279.4mm)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'letter',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 215.9 mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 279.4 mm
  const marginX = 10;
  const usableWidth = pageWidth - marginX * 2; // 195.9 mm

  const summary = computeBoxSummary(boxes, products, sales, selectedBoxId);
  const targetBoxIds =
    selectedBoxId === 'ALL'
      ? new Set(boxes.map((b) => b.id))
      : new Set([selectedBoxId]);

  const boxMap = new Map(boxes.map((b) => [b.id, b]));
  const salesMap = new Map(sales.map((s) => [s.id, s]));
  const unitsByBox = new Map<string, number>();
  for (const p of products) {
    unitsByBox.set(p.boxId, (unitsByBox.get(p.boxId) ?? 0) + Math.max(0, p.cantidad));
  }

  let targetProducts = products
    .filter((p) => targetBoxIds.has(p.boxId))
    .sort(
      (a, b) =>
        a.nombre.trim().localeCompare(b.nombre.trim(), 'es', { sensitivity: 'base', numeric: true }) ||
        a.codigo.localeCompare(b.codigo, 'es', { numeric: true })
    );
  if (reportType === 'catalogo') {
    targetProducts = targetProducts.filter((p) => p.estado === 'Disponible');
  }

  const targetSales =
    selectedBoxId === 'ALL'
      ? sales
      : sales.filter(
          (s) =>
            s.items.some((i) => i.boxId === selectedBoxId) ||
            (s.items.length === 0 && s.boxId === selectedBoxId)
        );

  // Pre-convert photos to JPEG for jsPDF
  const jpegPhotos = new Map<string, string>();
  if (includePhotos && reportType !== 'cobranza') {
    const uniqueKeys = Array.from(
      new Set(targetProducts.map((p) => p.fotoKey).filter((k): k is string => Boolean(k)))
    );
    await Promise.all(
      uniqueKeys.map(async (key) => {
        const rec = photos.get(key);
        if (!rec) return;
        const jpeg = await dataUrlToJpeg(rec.dataUrl, reportType === 'catalogo' ? 160 : 100);
        if (jpeg) jpegPhotos.set(key, jpeg);
      })
    );
  }

  const todayDisplay = new Date().toLocaleDateString('es-BO', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  // Top Banner (Carta Vertical header)
  doc.setFillColor(15, 23, 42); // slate-900
  doc.roundedRect(marginX, 10, usableWidth, 22, 2.5, 2.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  const titleMap: Record<PdfReportType, string> = {
    completo: `REPORTE DE INVENTARIO Y RENTABILIDAD — ${summary.boxCodigo}`,
    catalogo: `CATÁLOGO DE PRODUCTOS DISPONIBLES — ${summary.boxCodigo}`,
    cobranza: `REPORTE DE VENTAS, COMBOS Y COBRANZA — ${summary.boxCodigo}`,
  };
  doc.text(titleMap[reportType], marginX + 4, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Amazing.Goldstore (Cochabamba, Bolivia)  •  Moneda: Bs  •  Formato: Carta Vertical  •  Fecha: ${todayDisplay}`,
    marginX + 4,
    24.5
  );
  doc.setTextColor(148, 163, 184);
  doc.setFontSize(7.5);
  doc.text(summary.boxNombre, marginX + 4, 29);

  let cursorY = 36;

  // Executive KPI Summary Cards (for Completo & Cobranza)
  if (reportType === 'completo') {
    const cardW = (usableWidth - 6) / 3;
    const cardH = 15;
    const kpiCards = [
      {
        label: 'TOTAL ÍTEMS / UNIDADES',
        value: `${summary.totalItems} ítems (${summary.totalUnidades} u.)`,
        sub: `Disp: ${summary.conteoPorEstado.Disponible} | Vend: ${summary.conteoPorEstado['Vendido (100% pagado)']}`,
      },
      {
        label: 'COSTO BASE CAJA',
        value: formatBs(summary.costoBaseCaja),
        sub: `Prom. unitario: ${formatBs(summary.costoUnitarioPromedio)}`,
      },
      {
        label: 'COBRADO REAL (EN MANO)',
        value: formatBs(summary.ingresoCobradoReal),
        sub: `Recuperación real: ${formatPct(summary.porcentajeRecuperacionReal)}`,
      },
      {
        label: 'POR COBRAR EN LA CALLE',
        value: formatBs(summary.porCobrarCalle),
        sub: `Comprometido: ${formatBs(summary.totalComprometidoVentas)}`,
      },
      {
        label: 'PROYECCIÓN PRECIO FINAL',
        value: formatBs(summary.proyeccionPrecioFinal),
        sub: `Rápida: ${formatBsCompact(summary.proyeccionVentaRapida)} | Face: ${formatBsCompact(summary.proyeccionFace)}`,
      },
      {
        label: 'UTILIDAD NETA PROYECTADA',
        value: formatBs(summary.utilidadNetaProyectada),
        sub: `P. Final − Costo Caja • ROI ${formatPct(summary.roiProyectadoPct)}`,
      },
    ];

    kpiCards.forEach((card, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const x = marginX + col * (cardW + 3);
      const y = cursorY + row * (cardH + 3);

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(x, y, cardW, cardH, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text(card.label, x + 2.5, y + 4.3);

      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(card.value, x + 2.5, y + 9.8);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(71, 85, 105);
      doc.text(card.sub, x + 2.5, y + 13.4);
    });

    cursorY += cardH * 2 + 9;
  }

  // Table Section A: Inventory (Completo or Catálogo)
  if (reportType === 'completo' || reportType === 'catalogo') {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(
      reportType === 'catalogo'
        ? `Artículos Disponibles para Venta (${targetProducts.length} ítems)`
        : `Detalle de Inventario (${targetProducts.length} ítems)`,
      marginX,
      cursorY
    );
    cursorY += 3;

    if (reportType === 'catalogo') {
      const bodyRows = targetProducts.map((p) => [
        p.codigo,
        '',
        `${p.nombre}\n${p.especificaciones ? p.especificaciones.slice(0, 130) : ''}`.trim(),
        p.categoria,
        String(p.cantidad),
        formatBsCompact(p.precioFinal),
      ]);

      autoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX, bottom: 14 },
        head: [['Código', 'Foto', 'Producto y Especificaciones', 'Categoría', 'Cant.', 'Precio (Bs)']],
        body: bodyRows,
        theme: 'grid',
        styles: {
          fontSize: 7.8,
          cellPadding: 2,
          valign: 'middle',
          textColor: [30, 41, 59],
          lineColor: [226, 232, 240],
          minCellHeight: includePhotos ? 18 : 8,
        },
        headStyles: {
          fillColor: [30, 64, 175],
          textColor: 255,
          fontStyle: 'bold',
          fontSize: 8,
          minCellHeight: 8,
        },
        columnStyles: {
          0: { cellWidth: 18, fontStyle: 'bold' },
          1: { cellWidth: includePhotos ? 19 : 0, halign: 'center' },
          2: { cellWidth: includePhotos ? 92 : 111 },
          3: { cellWidth: 32 },
          4: { cellWidth: 12, halign: 'center' },
          5: { cellWidth: 22.9, halign: 'right', fontStyle: 'bold', textColor: [29, 78, 216] },
        },
        didDrawCell: (data) => {
          if (includePhotos && data.section === 'body' && data.column.index === 1) {
            const prod = targetProducts[data.row.index];
            const jpeg = prod?.fotoKey ? jpegPhotos.get(prod.fotoKey) : undefined;
            if (jpeg) {
              const pad = 1.5;
              const size = Math.min(data.cell.width - pad * 2, data.cell.height - pad * 2, 15);
              const x = data.cell.x + (data.cell.width - size) / 2;
              const y = data.cell.y + (data.cell.height - size) / 2;
              try {
                doc.addImage(jpeg, 'JPEG', x, y, size, size);
              } catch {
                // ignore malformed thumbnail
              }
            }
          }
        },
      });
    } else {
      // Complete executive inventory table (exact Letter Portrait fit = 195.9 mm)
      let totCant = 0;
      let totFinal = 0;
      let totVendido = 0;
      let totCosto = 0;
      let totGanancia = 0;

      const bodyRows = targetProducts.map((p) => {
        const m = computeProductMetrics(
          p,
          boxMap.get(p.boxId),
          unitsByBox.get(p.boxId) ?? 0,
          salesMap
        );
        totCant += p.cantidad;
        totFinal += m.totalFinal;
        totVendido += p.precioVendidoReal;
        totCosto += m.costoProrrateado;
        totGanancia += m.gananciaNetaItem;

        const shortEstado =
          p.estado === 'Vendido (100% pagado)'
            ? 'Vendido'
            : p.estado === 'Entregado (Pago Parcial)'
              ? 'Pago Parcial'
              : p.estado === 'Reservado'
                ? m.cobradoRealItem > 0
                  ? `Reserv.\n(Seña ${formatBsCompact(m.cobradoRealItem)})`
                  : 'Reserv.\n(Sin seña)'
                : p.estado === 'Uso Personal'
                  ? 'Personal'
                  : p.estado === 'Regalo'
                    ? 'Regalo'
                    : p.estado;

        return [
          p.codigo,
          '',
          `${p.nombre}\n[${p.categoria}]`,
          String(p.cantidad),
          formatBsCompact(p.precioMenor),
          formatBsCompact(p.precioMayor),
          formatBsCompact(p.precioFinal),
          shortEstado,
          formatBsCompact(p.precioVendidoReal),
          formatBs(m.costoProrrateado),
          formatBs(m.gananciaNetaItem),
        ];
      });

      autoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX, bottom: 14 },
        head: [
          [
            'Cód.',
            'Foto',
            'Producto / Categoría',
            'Cant.',
            'P. Men.',
            'P. May.',
            'P. Final',
            'Estado',
            'Vendido',
            'Costo Pr.',
            'Gan. Neta',
          ],
        ],
        body: bodyRows,
        foot: [
          [
            'TOTAL',
            '',
            `${targetProducts.length} ítems`,
            String(totCant),
            '',
            '',
            formatBsCompact(round2(totFinal)),
            '',
            formatBsCompact(round2(totVendido)),
            formatBs(round2(totCosto)),
            formatBs(round2(totGanancia)),
          ],
        ],
        theme: 'grid',
        styles: {
          fontSize: 6.7,
          cellPadding: 1.5,
          valign: 'middle',
          textColor: [30, 41, 59],
          lineColor: [226, 232, 240],
          minCellHeight: includePhotos ? 12.5 : 7,
        },
        headStyles: {
          fillColor: [15, 23, 42],
          textColor: 255,
          fontStyle: 'bold',
          fontSize: 6.8,
          minCellHeight: 7,
        },
        footStyles: {
          fillColor: [241, 245, 249],
          textColor: [15, 23, 42],
          fontStyle: 'bold',
          fontSize: 6.8,
        },
        columnStyles: {
          0: { cellWidth: 15, fontStyle: 'bold' },
          1: { cellWidth: includePhotos ? 12.5 : 0, halign: 'center' },
          2: { cellWidth: includePhotos ? 52.4 : 64.9 },
          3: { cellWidth: 9, halign: 'center' },
          4: { cellWidth: 14, halign: 'right' },
          5: { cellWidth: 14, halign: 'right' },
          6: { cellWidth: 15, halign: 'right', fontStyle: 'bold' },
          7: { cellWidth: 16, halign: 'center' },
          8: { cellWidth: 15.5, halign: 'right', textColor: [4, 120, 87] },
          9: { cellWidth: 16, halign: 'right' },
          10: { cellWidth: 16.5, halign: 'right', fontStyle: 'bold' },
        },
        didDrawCell: (data) => {
          if (includePhotos && data.section === 'body' && data.column.index === 1) {
            const prod = targetProducts[data.row.index];
            const jpeg = prod?.fotoKey ? jpegPhotos.get(prod.fotoKey) : undefined;
            if (jpeg) {
              const pad = 1;
              const size = Math.min(data.cell.width - pad * 2, data.cell.height - pad * 2, 10.5);
              const x = data.cell.x + (data.cell.width - size) / 2;
              const y = data.cell.y + (data.cell.height - size) / 2;
              try {
                doc.addImage(jpeg, 'JPEG', x, y, size, size);
              } catch {
                // ignore malformed thumbnail
              }
            }
          }
        },
      });
    }

    const lastY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY;
    cursorY = (lastY ?? cursorY) + 8;
  }

  // Table Section B: Ventas_y_Abonos (for Completo when sales exist, or Cobranza)
  if (reportType === 'cobranza' || (reportType === 'completo' && targetSales.length > 0)) {
    if (cursorY > pageHeight - 45) {
      doc.addPage();
      cursorY = 16;
    }

    const sumVendido = round2(targetSales.reduce((acc, s) => acc + s.totalVenta, 0));
    const sumPagado = round2(targetSales.reduce((acc, s) => acc + s.totalPagado, 0));
    const sumSaldo = round2(targetSales.reduce((acc, s) => acc + s.saldoPendiente, 0));

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `Ventas, Combos y Abonos (${targetSales.length} operaciones) — Cobrado: ${formatBs(sumPagado)} | Por Cobrar: ${formatBs(sumSaldo)}`,
      marginX,
      cursorY
    );
    cursorY += 3;

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX, bottom: 14 },
      head: [
        [
          'ID Venta',
          'Fecha',
          'Cliente',
          'Ítems Incluidos',
          'Total',
          'Pagado',
          'Saldo',
          'Estado',
        ],
      ],
      body:
        targetSales.length === 0
          ? [['—', '—', 'Sin ventas registradas en Ventas_y_Abonos', '—', 'Bs 0', 'Bs 0', 'Bs 0', '—']]
          : targetSales.map((s) => {
              const isLote = s.tipoVenta === 'lote_libre' || s.items.length === 0;
              const desc = isLote
                ? `[LOTE] ${s.loteDescripcion || 'Lote cliente'}${s.loteCantidadAprox ? ` (~${s.loteCantidadAprox} pzas)` : ''}`
                : s.items.map((i) => `${i.codigo} ${i.nombre}`).join('; ');
              const dateCol =
                s.fechaProximoPago && s.saldoPendiente > 0
                  ? `${s.fecha}\nPróx: ${s.fechaProximoPago}`
                  : s.fecha;
              return [
                s.id,
                dateCol,
                s.telefono ? `${s.cliente}\n${s.telefono}` : s.cliente,
                desc,
                formatBs(s.totalVenta),
                formatBs(s.totalPagado),
                formatBs(s.saldoPendiente),
                `${s.estadoPago} (${s.abonos.length}p)`,
              ];
            }),
      foot:
        targetSales.length > 0
          ? [
              [
                'TOTAL',
                '',
                `${targetSales.length} ventas`,
                '',
                formatBs(sumVendido),
                formatBs(sumPagado),
                formatBs(sumSaldo),
                '',
              ],
            ]
          : undefined,
      theme: 'grid',
      styles: {
        fontSize: 7.2,
        cellPadding: 1.8,
        valign: 'middle',
        textColor: [30, 41, 59],
        lineColor: [226, 232, 240],
      },
      headStyles: {
        fillColor: [15, 118, 110],
        textColor: 255,
        fontStyle: 'bold',
        fontSize: 7.4,
      },
      footStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 18, fontStyle: 'bold' },
        1: { cellWidth: 18 },
        2: { cellWidth: 32 },
        3: { cellWidth: 54.9 },
        4: { cellWidth: 18, halign: 'right' },
        5: { cellWidth: 18, halign: 'right', textColor: [4, 120, 87] },
        6: { cellWidth: 18, halign: 'right', fontStyle: 'bold', textColor: [180, 83, 9] },
        7: { cellWidth: 19 },
      },
    });

    // If cobranza report and there are abonos, also append Historial de Abonos
    const allAbonos = targetSales.flatMap((s) =>
      s.abonos.map((a) => ({
        ventaId: s.id,
        cliente: s.cliente,
        fecha: a.fecha,
        metodo: a.metodo,
        montoBs: a.montoBs,
        nota: a.nota,
      }))
    );

    if (reportType === 'cobranza' && allAbonos.length > 0) {
      const nextY =
        ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ??
          cursorY) + 8;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(`Historial Detallado de Abonos (${allAbonos.length} pagos)`, marginX, nextY);

      autoTable(doc, {
        startY: nextY + 3,
        margin: { left: marginX, right: marginX, bottom: 14 },
        head: [['ID Venta', 'Cliente', 'Fecha Abono', 'Método', 'Monto (Bs)', 'Referencia / Nota']],
        body: allAbonos.map((a) => [
          a.ventaId,
          a.cliente,
          a.fecha,
          a.metodo,
          formatBs(a.montoBs),
          a.nota || '—',
        ]),
        theme: 'grid',
        styles: { fontSize: 7.4, cellPadding: 1.8 },
        headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold' },
        columnStyles: {
          0: { cellWidth: 20, fontStyle: 'bold' },
          1: { cellWidth: 38 },
          2: { cellWidth: 22 },
          3: { cellWidth: 24 },
          4: { cellWidth: 24, halign: 'right', fontStyle: 'bold', textColor: [4, 120, 87] },
          5: { cellWidth: 67.9 },
        },
      });
    }
  }

  // Page numbers footer across all Letter Portrait pages
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, pageHeight - 10, pageWidth - marginX, pageHeight - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Amazing.Goldstore — Cochabamba, Bolivia (Moneda: Bs) • Impresión Carta Vertical`,
      marginX,
      pageHeight - 6
    );
    doc.text(`Página ${i} de ${totalPages}`, pageWidth - marginX, pageHeight - 6, {
      align: 'right',
    });
  }

  const safeCode = summary.boxCodigo.replace(/[^a-zA-Z0-9_-]/g, '_');
  const todayFile = new Date().toISOString().slice(0, 10);
  const typeTag =
    reportType === 'catalogo'
      ? 'Catalogo'
      : reportType === 'cobranza'
        ? 'Cobranza'
        : 'Inventario';
  const fileName = `${typeTag}_${safeCode}_Carta_${todayFile}.pdf`;
  const blob = doc.output('blob');

  return { blob, fileName };
}

export function downloadBlobLocally(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function openPdfForPrint(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank');
  if (win) {
    win.addEventListener('load', () => {
      try {
        win.focus();
        win.print();
      } catch {
        // user can print directly from browser PDF viewer
      }
    });
  } else {
    downloadBlobLocally(blob, 'Reporte_Carta_Vertical.pdf');
  }
}
