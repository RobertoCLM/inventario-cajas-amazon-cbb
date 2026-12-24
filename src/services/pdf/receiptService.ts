import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Sale } from '../../types/inventory';
import { formatBs, round2 } from '../../utils/businessRules';

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

/**
 * Renders a crisp, WhatsApp-ready branded PNG receipt ("Amazing.Goldstore") using HTML5 Canvas.
 */
export async function generateSaleReceiptPng(sale: Sale): Promise<{
  blob: Blob;
  dataUrl: string;
  fileName: string;
}> {
  const isLote = sale.tipoVenta === 'lote_libre' || sale.items.length === 0;
  const sortedAbonos = [...sale.abonos].sort((a, b) => a.fecha.localeCompare(b.fecha));

  const W = 840;
  const padX = 44;
  const contentW = W - padX * 2;

  // Compute exact dynamic height so Totals Box and Footer NEVER overlap (even with 10+ payments)
  const itemRowsCount = isLote ? 1 : Math.max(1, sale.items.length);
  const abonoRowsCount = Math.max(1, sortedAbonos.length);
  const H =
    515 +
    itemRowsCount * 42 +
    abonoRowsCount * 34 +
    (sale.notas ? 36 : 0);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo generar el lienzo del recibo.');

  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // Top Header Banner
  const headerGrad = ctx.createLinearGradient(0, 0, W, 132);
  headerGrad.addColorStop(0, '#0f172a');
  headerGrad.addColorStop(1, '#1e3a8a');
  ctx.fillStyle = headerGrad;
  ctx.fillRect(0, 0, W, 132);

  // Amber box badge
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.roundRect(padX, 30, 56, 56, 14);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 22px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CBB', padX + 28, 66);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 26px Inter, system-ui, sans-serif';
  ctx.fillText('Amazing.Goldstore', padX + 74, 54);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '500 14px Inter, system-ui, sans-serif';
  ctx.fillText('Nota de Entrega y Estado de Cuenta • Cochabamba, Bolivia (Bs)', padX + 74, 80);

  // Receipt ID pill right
  ctx.textAlign = 'right';
  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 20px monospace';
  ctx.fillText(sale.id, W - padX, 54);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '500 14px Inter, system-ui, sans-serif';
  ctx.fillText(`Fecha: ${sale.fecha}`, W - padX, 80);

  // Client & Status Block
  let y = 160;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(padX, y, contentW, 82, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#64748b';
  ctx.font = '700 11px Inter, system-ui, sans-serif';
  ctx.fillText('CLIENTE', padX + 18, y + 24);
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 19px Inter, system-ui, sans-serif';
  ctx.fillText(sale.cliente, padX + 18, y + 50);
  if (sale.telefono) {
    ctx.fillStyle = '#475569';
    ctx.font = '500 13px Inter, system-ui, sans-serif';
    ctx.fillText(`WhatsApp / Tel: ${sale.telefono}`, padX + 18, y + 70);
  }

  // Right status inside client box
  ctx.textAlign = 'right';
  const statusLabel =
    sale.estadoPago === 'Pagado 100%'
      ? 'PAGADO 100%'
      : sale.entregado
        ? 'ENTREGADO (PAGO PARCIAL)'
        : sale.totalPagado > 0
          ? 'RESERVADO CON SEÑA'
          : 'RESERVADO (SIN SEÑA)';
  ctx.fillStyle = sale.estadoPago === 'Pagado 100%' ? '#047857' : '#b45309';
  ctx.font = '800 14px Inter, system-ui, sans-serif';
  ctx.fillText(statusLabel, W - padX - 18, y + 36);
  if (sale.fechaProximoPago && sale.saldoPendiente > 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '600 13px Inter, system-ui, sans-serif';
    ctx.fillText(`Próximo pago: ${sale.fechaProximoPago}`, W - padX - 18, y + 60);
  }

  // Items / Lote section
  y += 108;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 14px Inter, system-ui, sans-serif';
  ctx.fillText(isLote ? 'DETALLE DEL LOTE' : `ARTÍCULOS INCLUIDOS (${sale.items.length})`, padX, y);
  y += 12;

  ctx.strokeStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(W - padX, y);
  ctx.stroke();
  y += 26;

  if (isLote) {
    const desc = `${sale.loteDescripcion || 'Lote para cliente'}${sale.loteCantidadAprox ? ` (~${sale.loteCantidadAprox} piezas)` : ''}`;
    ctx.fillStyle = '#1e293b';
    ctx.font = '600 15px Inter, system-ui, sans-serif';
    const lines = wrapText(ctx, desc, contentW - 150);
    ctx.fillText(lines[0], padX, y);
    ctx.textAlign = 'right';
    ctx.font = '700 15px Inter, system-ui, sans-serif';
    ctx.fillText(formatBs(sale.totalVenta), W - padX, y);
    y += 38;
  } else {
    for (const it of sale.items) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#334155';
      ctx.font = '700 13px monospace';
      ctx.fillText(it.codigo, padX, y);

      ctx.fillStyle = '#0f172a';
      ctx.font = '600 14px Inter, system-ui, sans-serif';
      const clipped = it.nombre.length > 52 ? `${it.nombre.slice(0, 50)}…` : it.nombre;
      ctx.fillText(clipped, padX + 92, y);

      ctx.textAlign = 'right';
      ctx.font = '700 14px Inter, system-ui, sans-serif';
      ctx.fillText(formatBs(it.precioAcordado), W - padX, y);

      y += 12;
      ctx.strokeStyle = '#f1f5f9';
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(W - padX, y);
      ctx.stroke();
      y += 28;
    }
  }

  // Payments History section
  y += 12;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 14px Inter, system-ui, sans-serif';
  ctx.fillText(`HISTORIAL DE PAGOS REALIZADOS (${sortedAbonos.length})`, padX, y);
  y += 12;
  ctx.strokeStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(W - padX, y);
  ctx.stroke();
  y += 24;

  if (sortedAbonos.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '500 13px Inter, system-ui, sans-serif';
    ctx.fillText('Sin pagos registrados hasta el momento.', padX, y);
    y += 30;
  } else {
    let runningPaid = 0;
    sortedAbonos.forEach((ab, idx) => {
      runningPaid = round2(runningPaid + ab.montoBs);
      const saldoRest = round2(Math.max(0, sale.totalVenta - runningPaid));

      ctx.textAlign = 'left';
      ctx.fillStyle = '#64748b';
      ctx.font = '700 13px monospace';
      ctx.fillText(`#${idx + 1}`, padX, y);

      ctx.fillStyle = '#1e293b';
      ctx.font = '600 13px Inter, system-ui, sans-serif';
      ctx.fillText(`${ab.fecha}  •  ${ab.metodo}`, padX + 36, y);

      ctx.fillStyle = '#64748b';
      ctx.font = '500 13px Inter, system-ui, sans-serif';
      const notaShort = (ab.nota || '').slice(0, 28);
      ctx.fillText(notaShort, padX + 245, y);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#047857';
      ctx.font = '800 14px Inter, system-ui, sans-serif';
      ctx.fillText(formatBs(ab.montoBs), W - padX - 150, y);

      ctx.fillStyle = '#b45309';
      ctx.font = '600 12px Inter, system-ui, sans-serif';
      ctx.fillText(`Saldo: ${formatBs(saldoRest)}`, W - padX, y);

      y += 32;
    });
  }

  // Totals Box
  y += 8;
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(padX, y, contentW, 82, 14);
  ctx.fill();

  const colW = contentW / 3;
  const summaryCols = [
    { label: 'TOTAL ACORDADO', val: formatBs(sale.totalVenta), color: '#ffffff' },
    { label: 'TOTAL PAGADO', val: formatBs(sale.totalPagado), color: '#34d399' },
    {
      label: 'SALDO PENDIENTE',
      val: formatBs(sale.saldoPendiente),
      color: sale.saldoPendiente > 0 ? '#fbbf24' : '#34d399',
    },
  ];
  summaryCols.forEach((col, i) => {
    const cx = padX + colW * i + colW / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 11px Inter, system-ui, sans-serif';
    ctx.fillText(col.label, cx, y + 28);
    ctx.fillStyle = col.color;
    ctx.font = '800 22px Inter, system-ui, sans-serif';
    ctx.fillText(col.val, cx, y + 60);
  });

  y += 108;
  if (sale.notas) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = '500 13px Inter, system-ui, sans-serif';
    ctx.fillText(`Nota: ${sale.notas.slice(0, 90)}`, padX, y);
    y += 28;
  }

  // Footer (always positioned cleanly below totals & notes)
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 12px Inter, system-ui, sans-serif';
  ctx.fillText(
    'Gracias por tu preferencia — Amazing.Goldstore • Cochabamba, Bolivia',
    W / 2,
    Math.max(y + 14, H - 20)
  );

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo exportar PNG'))), 'image/png');
  });
  const safeClient = sale.cliente.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
  const fileName = `Recibo_${sale.id}_${safeClient}.png`;
  return { blob, dataUrl, fileName };
}

/**
 * Generates a compact US Letter Portrait PDF receipt for printing or WhatsApp sharing.
 */
export function generateSaleReceiptPdf(sale: Sale): { blob: Blob; fileName: string } {
  const isLote = sale.tipoVenta === 'lote_libre' || sale.items.length === 0;
  const sortedAbonos = [...sale.abonos].sort((a, b) => a.fecha.localeCompare(b.fecha));

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 14;
  const usableW = pageW - margin * 2;

  doc.setFillColor(15, 23, 42);
  doc.roundedRect(margin, 12, usableW, 24, 3, 3, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('Amazing.Goldstore — NOTA DE ENTREGA Y RECIBO', margin + 5, 22);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Comprobante: ${sale.id}  •  Fecha: ${sale.fecha}  •  Cochabamba, Bolivia (Bs)`,
    margin + 5,
    30
  );

  let y = 44;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`Cliente: ${sale.cliente}${sale.telefono ? `   |   Tel: ${sale.telefono}` : ''}`, margin, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Estado: ${sale.estadoPago} (${sale.entregado ? 'Entregado' : 'Reservado'})${sale.fechaProximoPago && sale.saldoPendiente > 0 ? `   •   Próximo pago: ${sale.fechaProximoPago}` : ''}`,
    margin,
    y
  );
  y += 6;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Código', 'Descripción del Artículo / Lote', 'Cant.', 'Monto (Bs)']],
    body: isLote
      ? [
          [
            'LOTE',
            sale.loteDescripcion || 'Lote para cliente',
            String(sale.loteCantidadAprox || 1),
            formatBs(sale.totalVenta),
          ],
        ]
      : sale.items.map((it) => [
          it.codigo,
          it.nombre,
          String(it.cantidad),
          formatBs(it.precioAcordado),
        ]),
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    columnStyles: {
      0: { cellWidth: 24, fontStyle: 'bold' },
      2: { cellWidth: 16, halign: 'center' },
      3: { cellWidth: 32, halign: 'right', fontStyle: 'bold' },
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y) + 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`Historial de Pagos (${sortedAbonos.length})`, margin, y);
  y += 3;

  let running = 0;
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['#', 'Fecha Pago', 'Método', 'Nota', 'Monto Pagado', 'Saldo Restante']],
    body:
      sortedAbonos.length === 0
        ? [['—', '—', '—', 'Sin pagos registrados', 'Bs 0,00', formatBs(sale.saldoPendiente)]]
        : sortedAbonos.map((ab, idx) => {
            running = round2(running + ab.montoBs);
            return [
              `#${idx + 1}`,
              ab.fecha,
              ab.metodo,
              ab.nota || '—',
              formatBs(ab.montoBs),
              formatBs(round2(Math.max(0, sale.totalVenta - running))),
            ];
          }),
    foot: [
      [
        '',
        '',
        '',
        'RESUMEN FINAL',
        `Pagado: ${formatBs(sale.totalPagado)}`,
        `Saldo: ${formatBs(sale.saldoPendiente)}`,
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 8.5 },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    styles: { fontSize: 8.5, cellPadding: 2.2 },
    columnStyles: {
      4: { halign: 'right', fontStyle: 'bold', textColor: [4, 120, 87] },
      5: { halign: 'right', fontStyle: 'bold', textColor: [180, 83, 9] },
    },
  });

  const safeClient = sale.cliente.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
  return {
    blob: doc.output('blob'),
    fileName: `Recibo_${sale.id}_${safeClient}_Carta.pdf`,
  };
}
