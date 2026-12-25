import {
  AuditEntry,
  Box,
  BoxSummaryKPIs,
  Product,
  ProductComputedMetrics,
  ProductStatus,
  Sale,
  SalePaymentStatus,
} from '../types/inventory';

export const PRODUCT_STATUSES: ProductStatus[] = [
  'Disponible',
  'Reservado',
  'Entregado (Pago Parcial)',
  'Vendido (100% pagado)',
  'Uso Personal',
  'Regalo',
];

export const DEFAULT_CATEGORIES: string[] = [
  'Electrónica y Seguridad',
  'Audio y Electrónica',
  'Herramientas',
  'Salud y Bienestar',
  'Iluminación y Hogar',
  'Hogar y Cocina',
  'Belleza y Cuidado',
  'Deporte y Rehabilitación',
  'Fotografía y Accesorios',
  'Accesorios Auto',
  'Gaming y Computación',
  'Accesorios y Varios',
];

export function formatBs(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `Bs ${safe.toLocaleString('es-BO', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatBsCompact(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const hasCents = Math.abs(safe - Math.round(safe)) > 0.005;
  return `Bs ${safe.toLocaleString('es-BO', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  })}`;
}

export function formatPct(value: number, decimals = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toLocaleString('es-BO', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

export function round2(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

export function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Computes how many days a box (and its unsold products) has been in stock */
export function getDaysInStock(fechaCompra: string | undefined): number {
  if (!fechaCompra) return 0;
  const start = Date.parse(`${fechaCompra}T00:00:00`);
  if (!Number.isFinite(start)) return 0;
  const diffMs = Date.now() - start;
  return Math.max(0, Math.floor(diffMs / 86_400_000));
}

/**
 * Normalizes raw status strings from Excel or user input into canonical ProductStatus.
 */
export function normalizeProductStatus(raw: string | undefined | null): ProductStatus {
  const txt = String(raw ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (!txt || txt === 'disponible' || txt === 'pendiente' || txt === 'en stock' || txt === 'stock') {
    return 'Disponible';
  }
  if (txt.includes('reserv')) {
    return 'Reservado';
  }
  if (txt.includes('parcial') || txt.includes('entregado') || txt.includes('fiado') || txt.includes('abono')) {
    return 'Entregado (Pago Parcial)';
  }
  if (txt.includes('vendid') || txt.includes('pagado') || txt.includes('cobrado')) {
    return 'Vendido (100% pagado)';
  }
  if (txt.includes('regalo') && !txt.includes('personal')) {
    return 'Regalo';
  }
  if (txt.includes('obsequio') || txt.includes('donac')) {
    return 'Regalo';
  }
  if (txt.includes('personal') || txt.includes('propio') || txt.includes('retenido')) {
    return 'Uso Personal';
  }
  return 'Disponible';
}

/**
 * Mandatory Business Rule #2:
 * "Si un ítem tiene Precio Vendido Real > 0, no puede quedar como 'Disponible'."
 */
export function enforceProductBusinessRules(
  product: Product,
  linkedSale?: Sale | null
): { product: Product; autoFixedReason?: string } {
  const normalizedEstado = normalizeProductStatus(product.estado);
  const sanitized: Product = {
    ...product,
    estado: normalizedEstado,
    cantidad: Math.max(0, Number(product.cantidad) || 0),
    precioMenor: Math.max(0, Number(product.precioMenor) || 0),
    precioMayor: Math.max(0, Number(product.precioMayor) || 0),
    precioVentaRapida: Math.max(
      0,
      Number(product.precioVentaRapida) || Number(product.precioMenor) || 0
    ),
    precioFace: Math.max(0, Number(product.precioFace) || Number(product.precioMayor) || 0),
    precioFinal: Math.max(0, Number(product.precioFinal) || 0),
    precioVendidoReal:
      normalizedEstado === 'Regalo' ? 0 : Math.max(0, Number(product.precioVendidoReal) || 0),
    montoPagadoParcial:
      normalizedEstado === 'Entregado (Pago Parcial)'
        ? Math.max(0, Number(product.montoPagadoParcial) || 0)
        : 0,
    fechaPagoParcial:
      normalizedEstado === 'Entregado (Pago Parcial)'
        ? product.fechaPagoParcial || new Date().toISOString().slice(0, 10)
        : undefined,
    montoSena:
      normalizedEstado === 'Reservado'
        ? Math.max(0, Number(product.montoSena) || 0)
        : 0,
    fechaSena:
      normalizedEstado === 'Reservado'
        ? product.fechaSena || new Date().toISOString().slice(0, 10)
        : undefined,
  };

  // If linked to an active sale, status is automatically driven by the sale state.
  if (linkedSale) {
    const derivedStatus = deriveProductStatusFromSale(linkedSale);
    const saleItem = linkedSale.items.find((i) => i.productId === sanitized.id);
    const updated: Product = {
      ...sanitized,
      estado: derivedStatus,
      ventaId: linkedSale.id,
      precioVendidoReal: saleItem ? round2(saleItem.precioAcordado) : sanitized.precioVendidoReal,
    };
    return { product: updated };
  }

  // Standalone item rule: cannot remain "Disponible" if Precio Vendido Real > 0
  if (sanitized.precioVendidoReal > 0 && sanitized.estado === 'Disponible') {
    return {
      product: {
        ...sanitized,
        estado: 'Vendido (100% pagado)',
      },
      autoFixedReason: `Ítem ${sanitized.codigo} (${sanitized.nombre}) tenía Precio Vendido Real = ${formatBsCompact(sanitized.precioVendidoReal)} con estado "Disponible". Corregido automáticamente a "Vendido (100% pagado)".`,
    };
  }

  return { product: sanitized };
}

/**
 * Derives payment status and totals for a Sale from its Abonos.
 */
export function recalculateSale(sale: Sale): Sale {
  const totalVenta = round2(Math.max(0, Number(sale.totalVenta) || 0));
  const totalPagado = round2(
    sale.abonos.reduce((acc, abono) => acc + Math.max(0, Number(abono.montoBs) || 0), 0)
  );
  const saldoPendiente = round2(Math.max(0, totalVenta - totalPagado));

  let estadoPago: SalePaymentStatus;
  if (totalVenta > 0 && saldoPendiente <= 0.01) {
    estadoPago = 'Pagado 100%';
  } else if (totalPagado > 0) {
    estadoPago = 'Pago Parcial';
  } else {
    estadoPago = 'Sin Abonos';
  }

  return {
    ...sale,
    totalVenta,
    totalPagado,
    saldoPendiente: estadoPago === 'Pagado 100%' ? 0 : saldoPendiente,
    estadoPago,
  };
}

/**
 * Mandatory Business Rule #3:
 * Automatic product status transitions based on linked Sale & Abonos.
 */
export function deriveProductStatusFromSale(sale: Sale): ProductStatus {
  const recalculated = recalculateSale(sale);
  if (recalculated.estadoPago === 'Pagado 100%') {
    return 'Vendido (100% pagado)';
  }
  if (recalculated.entregado) {
    return 'Entregado (Pago Parcial)';
  }
  return 'Reservado';
}

/**
 * Synchronizes all products with their linked sales AND enforces business rule #2 globally.
 */
export function syncProductsAndSales(
  products: Product[],
  sales: Sale[]
): { products: Product[]; sales: Sale[]; fixes: AuditEntry[] } {
  const normalizedSales = sales.map(recalculateSale);
  const saleById = new Map<string, Sale>(normalizedSales.map((s) => [s.id, s]));
  const productToSale = new Map<string, Sale>();

  for (const s of normalizedSales) {
    for (const item of s.items) {
      productToSale.set(item.productId, s);
    }
  }

  const fixes: AuditEntry[] = [];
  const nextProducts = products.map((prod) => {
    const linkedSale = productToSale.get(prod.id) ?? (prod.ventaId ? saleById.get(prod.ventaId) : undefined);
    // Clean dangling ventaId if sale was deleted
    const cleanProd = linkedSale ? prod : { ...prod, ventaId: null };
    const { product: enforced, autoFixedReason } = enforceProductBusinessRules(cleanProd, linkedSale);
    if (autoFixedReason) {
      fixes.push({
        id: createId('aud'),
        timestamp: new Date().toISOString(),
        tipo: 'correccion_estado',
        mensaje: autoFixedReason,
      });
    }
    return enforced;
  });

  return { products: nextProducts, sales: normalizedSales, fixes };
}

/**
 * Allocates a combo/negotiated sale total proportionally across selected items.
 */
export function allocateComboPrices(
  items: Array<{
    productId: string;
    boxId: string;
    codigo: string;
    nombre: string;
    cantidad: number;
    precioLista: number;
  }>,
  totalVenta: number
) {
  const sumLista = items.reduce((acc, it) => acc + Math.max(0, it.precioLista), 0);
  if (items.length === 0) return [];
  if (sumLista <= 0) {
    const equalShare = round2(totalVenta / items.length);
    return items.map((it, idx) => ({
      ...it,
      precioAcordado:
        idx === items.length - 1
          ? round2(totalVenta - equalShare * (items.length - 1))
          : equalShare,
    }));
  }

  let running = 0;
  return items.map((it, idx) => {
    if (idx === items.length - 1) {
      return {
        ...it,
        precioAcordado: round2(Math.max(0, totalVenta - running)),
      };
    }
    const share = round2((it.precioLista / sumLista) * totalVenta);
    running = round2(running + share);
    return {
      ...it,
      precioAcordado: share,
    };
  });
}

export function getBoxExtraExpensesTotal(box: Box | undefined): number {
  if (!box || !Array.isArray(box.gastosAdicionales)) return 0;
  return round2(
    box.gastosAdicionales.reduce((acc, g) => acc + Math.max(0, Number(g.montoBs) || 0), 0)
  );
}

export function getBoxTotalInvestment(box: Box | undefined): number {
  if (!box) return 0;
  return round2(Math.max(0, Number(box.costoPagadoBs) || 0) + getBoxExtraExpensesTotal(box));
}

/**
 * Computes prorated cost, totals, real collected vs receivable, and net profit per product.
 */
export function computeProductMetrics(
  product: Product,
  box: Box | undefined,
  boxTotalUnits: number,
  salesById: Map<string, Sale>
): ProductComputedMetrics {
  const qty = Math.max(0, product.cantidad);
  const totalMenor = round2(qty * product.precioMenor);
  const totalMayor = round2(qty * product.precioMayor);
  const totalVentaRapida = round2(qty * product.precioVentaRapida);
  const totalFace = round2(qty * product.precioFace);
  const totalFinal = round2(qty * product.precioFinal);

  const costoBox = getBoxTotalInvestment(box);
  const costoUnitario = boxTotalUnits > 0 ? costoBox / boxTotalUnits : 0;
  const costoProrrateado = round2(qty * costoUnitario);

  let cobradoRealItem = 0;
  let porCobrarItem = 0;

  if (product.ventaId && salesById.has(product.ventaId)) {
    const sale = salesById.get(product.ventaId)!;
    const saleItem = sale.items.find((i) => i.productId === product.id);
    const itemTotal = saleItem ? saleItem.precioAcordado : product.precioVendidoReal;
    const sumSaleItems = round2(
      sale.items.reduce((acc, i) => acc + Math.max(0, i.precioAcordado), 0)
    );
    const effectiveShare =
      saleItem && sumSaleItems > 0 && Math.abs(sumSaleItems - sale.totalVenta) > 0.01
        ? round2((itemTotal / sumSaleItems) * sale.totalVenta)
        : itemTotal;
    const paidRatio =
      sale.totalVenta > 0
        ? Math.min(1, sale.totalPagado / sale.totalVenta)
        : sale.totalPagado > 0
          ? 1
          : 0;
    cobradoRealItem = round2(effectiveShare * paidRatio);
    porCobrarItem = round2(Math.max(0, effectiveShare - cobradoRealItem));
  } else if (product.estado === 'Vendido (100% pagado)') {
    cobradoRealItem = round2(product.precioVendidoReal > 0 ? product.precioVendidoReal : totalFinal);
    porCobrarItem = 0;
  } else if (product.estado === 'Entregado (Pago Parcial)') {
    // Standalone partial item without linked sale/lote record
    const targetAmount = product.precioVendidoReal > 0 ? product.precioVendidoReal : totalFinal;
    const paidPartial = round2(Math.max(0, product.montoPagadoParcial ?? 0));
    cobradoRealItem = paidPartial;
    porCobrarItem = round2(Math.max(0, targetAmount - paidPartial));
  } else if (product.estado === 'Reservado') {
    // Standalone reserved item: track deposit (seña) if left
    const sena = round2(Math.max(0, product.montoSena ?? 0));
    cobradoRealItem = sena;
    porCobrarItem = sena > 0 ? round2(Math.max(0, totalFinal - sena)) : 0;
  } else if (product.estado === 'Uso Personal') {
    // El dueño paga este monto por sí mismo: suma como vendido/cobrado bajo etiqueta "Uso Personal"
    const personalValue = round2(product.precioVendidoReal > 0 ? product.precioVendidoReal : totalFinal);
    cobradoRealItem = personalValue;
    porCobrarItem = 0;
  } else if (product.estado === 'Regalo') {
    // Regalo: ingreso Bs 0, descuenta el costo prorrateado en negativo
    cobradoRealItem = 0;
    porCobrarItem = 0;
  }

  // Ganancia Neta Ítem (Bs):
  // - Regalo: -costoProrrateado (pérdida / costo regalado)
  // - Uso Personal: monto pagado por el dueño (o P. Final * cant.) - costoProrrateado
  // - Vendido / Parcial con precio real: precioVendidoReal - costoProrrateado
  // - Disponible / Reservado: ganancia proyectada (totalFinal - costoProrrateado)
  let gananciaNetaItem: number;
  if (product.estado === 'Regalo') {
    gananciaNetaItem = round2(-costoProrrateado);
  } else if (product.estado === 'Uso Personal') {
    const personalValue = round2(product.precioVendidoReal > 0 ? product.precioVendidoReal : totalFinal);
    gananciaNetaItem = round2(personalValue - costoProrrateado);
  } else if (product.precioVendidoReal > 0) {
    gananciaNetaItem = round2(product.precioVendidoReal - costoProrrateado);
  } else {
    gananciaNetaItem = round2(totalFinal - costoProrrateado);
  }

  return {
    totalMenor,
    totalMayor,
    totalVentaRapida,
    totalFace,
    totalFinal,
    costoProrrateado,
    gananciaNetaItem,
    cobradoRealItem,
    porCobrarItem,
  };
}

/**
 * Computes full Box KPIs (either for a single box or consolidated across all boxes).
 */
export function computeBoxSummary(
  boxes: Box[],
  products: Product[],
  sales: Sale[],
  selectedBoxId: string | 'ALL'
): BoxSummaryKPIs {
  const targetBoxes =
    selectedBoxId === 'ALL' ? boxes : boxes.filter((b) => b.id === selectedBoxId);
  const targetBoxIds = new Set(targetBoxes.map((b) => b.id));
  const targetProducts = products.filter((p) => targetBoxIds.has(p.boxId));

  const boxMap = new Map<string, Box>(boxes.map((b) => [b.id, b]));
  const salesMap = new Map<string, Sale>(sales.map((s) => [s.id, recalculateSale(s)]));

  // Total units per box for exact prorated cost
  const unitsByBox = new Map<string, number>();
  for (const p of products) {
    unitsByBox.set(p.boxId, (unitsByBox.get(p.boxId) ?? 0) + Math.max(0, p.cantidad));
  }

  const costoCompraPuro = round2(
    targetBoxes.reduce((acc, b) => acc + Math.max(0, b.costoPagadoBs), 0)
  );
  const gastosAdicionalesTotal = round2(
    targetBoxes.reduce((acc, b) => acc + getBoxExtraExpensesTotal(b), 0)
  );
  const costoBaseCaja = round2(costoCompraPuro + gastosAdicionalesTotal);
  const avgTc =
    targetBoxes.length > 0
      ? targetBoxes.reduce((acc, b) => acc + (b.tipoCambioBsUsd || 11.8), 0) / targetBoxes.length
      : 11.8;
  const costoBaseUsd = avgTc > 0 ? round2(costoBaseCaja / avgTc) : 0;

  let totalUnidades = 0;
  let proyeccionVentaRapida = 0;
  let proyeccionFace = 0;
  let proyeccionPrecioMenor = 0;
  let proyeccionPrecioMayor = 0;
  let proyeccionPrecioFinal = 0;
  let proyeccionSoloEnVenta = 0;
  let valorUsoPersonal = 0;
  let costoRegalos = 0;
  let valorRegalosPrecioFinal = 0;
  let ingresoCobradoReal = 0;
  let porCobrarCalle = 0;

  const conteoPorEstado: Record<ProductStatus, number> = {
    Disponible: 0,
    Reservado: 0,
    'Entregado (Pago Parcial)': 0,
    'Vendido (100% pagado)': 0,
    'Uso Personal': 0,
    Regalo: 0,
  };

  for (const p of targetProducts) {
    const box = boxMap.get(p.boxId);
    const metrics = computeProductMetrics(p, box, unitsByBox.get(p.boxId) ?? 0, salesMap);

    totalUnidades += Math.max(0, p.cantidad);

    if (p.estado === 'Regalo') {
      // Los regalos no generan ingreso proyectado ni cobrado; su costo ya está en costoBaseCaja
      // por lo que descuentan automáticamente en negativo de la Utilidad Neta.
      costoRegalos += metrics.costoProrrateado;
      valorRegalosPrecioFinal += metrics.totalFinal;
    } else {
      proyeccionVentaRapida += metrics.totalVentaRapida;
      proyeccionFace += metrics.totalFace;
      proyeccionPrecioMenor += metrics.totalMenor;
      proyeccionPrecioMayor += metrics.totalMayor;
      proyeccionPrecioFinal += metrics.totalFinal;
      proyeccionSoloEnVenta += metrics.totalFinal;

      if (p.estado === 'Uso Personal') {
        valorUsoPersonal += metrics.cobradoRealItem;
      }

      ingresoCobradoReal += metrics.cobradoRealItem;
      porCobrarCalle += metrics.porCobrarItem;
    }

    conteoPorEstado[p.estado] = (conteoPorEstado[p.estado] ?? 0) + 1;
  }

  // Include standalone Client Lotes (tipoVenta === 'lote_libre' without specific SKU items)
  for (const s of salesMap.values()) {
    if (s.items.length > 0) continue; // Already accounted via linked products above
    const matchesBox =
      selectedBoxId === 'ALL' ||
      (s.boxId ? targetBoxIds.has(s.boxId) : false);
    if (!matchesBox) continue;
    ingresoCobradoReal += s.totalPagado;
    porCobrarCalle += s.saldoPendiente;
  }

  proyeccionVentaRapida = round2(proyeccionVentaRapida);
  proyeccionFace = round2(proyeccionFace);
  proyeccionPrecioMenor = round2(proyeccionPrecioMenor);
  proyeccionPrecioMayor = round2(proyeccionPrecioMayor);
  proyeccionPrecioFinal = round2(proyeccionPrecioFinal);
  proyeccionSoloEnVenta = round2(proyeccionSoloEnVenta);
  valorUsoPersonal = round2(valorUsoPersonal);
  costoRegalos = round2(costoRegalos);
  valorRegalosPrecioFinal = round2(valorRegalosPrecioFinal);
  ingresoCobradoReal = round2(ingresoCobradoReal);
  porCobrarCalle = round2(porCobrarCalle);

  // Regla obligatoria #2:
  // Utilidad Neta Proyectada = Ingreso Proyectado Precio Final - Costo Pagado de la Caja
  const utilidadNetaProyectada = round2(proyeccionPrecioFinal - costoBaseCaja);
  const roiProyectadoPct =
    costoBaseCaja > 0 ? round2((utilidadNetaProyectada / costoBaseCaja) * 100) : 0;

  const totalComprometidoVentas = round2(ingresoCobradoReal + porCobrarCalle);
  const utilidadNetaVendida = round2(totalComprometidoVentas - costoBaseCaja);
  const roiVendidoPct =
    costoBaseCaja > 0 ? round2((utilidadNetaVendida / costoBaseCaja) * 100) : 0;

  const porcentajeRecuperacionReal =
    costoBaseCaja > 0 ? round2((ingresoCobradoReal / costoBaseCaja) * 100) : 0;
  const utilidadRealEnMano = round2(ingresoCobradoReal - costoBaseCaja);

  const singleBox = selectedBoxId !== 'ALL' ? targetBoxes[0] : undefined;

  return {
    boxId: singleBox ? singleBox.id : 'ALL',
    boxCodigo: singleBox ? singleBox.codigo : 'TODAS LAS CAJAS',
    boxNombre: singleBox ? singleBox.nombre : `Consolidado (${targetBoxes.length} cajas)`,
    totalItems: targetProducts.length,
    totalUnidades,
    costoBaseCaja,
    costoCompraPuro,
    gastosAdicionalesTotal,
    costoBaseUsd,
    costoUnitarioPromedio: totalUnidades > 0 ? round2(costoBaseCaja / totalUnidades) : 0,
    proyeccionVentaRapida,
    proyeccionFace,
    proyeccionPrecioMenor,
    proyeccionPrecioMayor,
    proyeccionPrecioFinal,
    proyeccionSoloEnVenta,
    valorUsoPersonal,
    costoRegalos,
    valorRegalosPrecioFinal,
    utilidadNetaProyectada,
    roiProyectadoPct,
    ingresoCobradoReal,
    porCobrarCalle,
    totalComprometidoVentas,
    utilidadNetaVendida,
    roiVendidoPct,
    porcentajeRecuperacionReal,
    utilidadRealEnMano,
    conteoPorEstado,
  };
}

export type PriceAnomalyCategory = 'ilogico' | 'bajo' | 'alto';
export type PriceAnomalySeverity = 'alta' | 'media';

export interface PriceAnomaly {
  id: string;
  productId: string;
  boxId: string;
  boxCodigo: string;
  codigo: string;
  nombre: string;
  estado: ProductStatus;
  cantidad: number;
  category: PriceAnomalyCategory;
  severity: PriceAnomalySeverity;
  title: string;
  detail: string;
  suggestion: string;
  suggestedPriceBs?: number;
  precioMenor: number;
  precioMayor: number;
  precioFinal: number;
  precioVendidoReal: number;
  costoUnitario: number;
}

/**
 * Audits products inside the selected box (or all boxes) for illogical,
 * dangerously low, or unusually high prices so the seller can review them.
 */
export function detectPriceAnomalies(
  boxes: Box[],
  products: Product[],
  sales: Sale[],
  selectedBoxId: string | 'ALL'
): PriceAnomaly[] {
  const targetBoxIds =
    selectedBoxId === 'ALL'
      ? new Set(boxes.map((b) => b.id))
      : new Set([selectedBoxId]);
  const targetProducts = products.filter((p) => targetBoxIds.has(p.boxId));

  const boxMap = new Map<string, Box>(boxes.map((b) => [b.id, b]));
  const salesMap = new Map<string, Sale>(sales.map((s) => [s.id, recalculateSale(s)]));
  const unitsByBox = new Map<string, number>();
  for (const p of products) {
    unitsByBox.set(p.boxId, (unitsByBox.get(p.boxId) ?? 0) + Math.max(0, p.cantidad));
  }

  const anomalies: PriceAnomaly[] = [];

  const pushAlert = (
    p: Product,
    boxCodigo: string,
    costoUnitario: number,
    entry: {
      ruleKey: string;
      category: PriceAnomalyCategory;
      severity: PriceAnomalySeverity;
      title: string;
      detail: string;
      suggestion: string;
      suggestedPriceBs?: number;
    }
  ) => {
    anomalies.push({
      id: `${p.id}-${entry.ruleKey}`,
      productId: p.id,
      boxId: p.boxId,
      boxCodigo,
      codigo: p.codigo,
      nombre: p.nombre,
      estado: p.estado,
      cantidad: p.cantidad,
      category: entry.category,
      severity: entry.severity,
      title: entry.title,
      detail: entry.detail,
      suggestion: entry.suggestion,
      suggestedPriceBs:
        entry.suggestedPriceBs !== undefined && entry.suggestedPriceBs > 0
          ? round2(entry.suggestedPriceBs)
          : undefined,
      precioMenor: p.precioMenor,
      precioMayor: p.precioMayor,
      precioFinal: p.precioFinal,
      precioVendidoReal: p.precioVendidoReal,
      costoUnitario: round2(costoUnitario),
    });
  };

  for (const p of targetProducts) {
    const box = boxMap.get(p.boxId);
    const boxCodigo = box?.codigo ?? 'CAJA';
    const boxUnits = unitsByBox.get(p.boxId) ?? 0;
    const metrics = computeProductMetrics(p, box, boxUnits, salesMap);
    const qty = Math.max(1, p.cantidad);
    const costoUnitario = metrics.costoProrrateado / qty;
    const isPersonal = p.estado === 'Uso Personal' || p.estado === 'Regalo';
    const totalFinal = metrics.totalFinal;
    const recommendedUnit =
      costoUnitario > 0 ? Math.max(10, Math.ceil((costoUnitario * 1.35) / 5) * 5) : undefined;

    // --- ILÓGICOS ---
    if (!isPersonal && p.precioFinal <= 0) {
      const fallbackPrice =
        p.precioMenor > 0
          ? p.precioMenor
          : p.precioMayor > 0
            ? p.precioMayor
            : costoUnitario > 0
              ? Math.max(10, Math.ceil((costoUnitario * 1.5) / 5) * 5)
              : undefined;
      pushAlert(p, boxCodigo, costoUnitario, {
        ruleKey: 'zero-final',
        category: 'ilogico',
        severity: 'alta',
        title: 'Sin Precio Final (Bs 0)',
        detail: 'El producto no tiene precio final asignado y distorsiona la utilidad proyectada.',
        suggestion: fallbackPrice
          ? `Asigna un P. Final sugerido (ej. ${formatBsCompact(fallbackPrice)}).`
          : 'Define el Precio Final antes de publicarlo o venderlo.',
        suggestedPriceBs: fallbackPrice,
      });
    }

    if (p.precioMenor > 0 && p.precioMayor > 0 && p.precioMenor > p.precioMayor) {
      pushAlert(p, boxCodigo, costoUnitario, {
        ruleKey: 'inverted-menor-mayor',
        category: 'ilogico',
        severity: 'alta',
        title: 'Precios invertidos (Rápida > Face)',
        detail: `Venta Rápida (${formatBsCompact(p.precioMenor)}) es mayor que Face (${formatBsCompact(p.precioMayor)}).`,
        suggestion: 'Revisa si se intercambiaron P. Menor/Rápida y P. Mayor/Face.',
      });
    }

    if (p.precioFinal > 0 && p.precioMenor > 0 && p.precioFinal < p.precioMenor) {
      pushAlert(p, boxCodigo, costoUnitario, {
        ruleKey: 'final-below-rapida',
        category: 'ilogico',
        severity: 'media',
        title: 'P. Final menor que Venta Rápida',
        detail: `P. Final (${formatBsCompact(p.precioFinal)}) está por debajo del piso Rápida (${formatBsCompact(p.precioMenor)}).`,
        suggestion: `Sube el P. Final al menos a ${formatBsCompact(p.precioMenor)} o ajusta Rápida si es remate.`,
        suggestedPriceBs: p.precioMenor,
      });
    }

    if (p.precioVendidoReal > 0 && totalFinal > 0 && p.precioVendidoReal < totalFinal * 0.5) {
      pushAlert(p, boxCodigo, costoUnitario, {
        ruleKey: 'sold-under-half',
        category: 'ilogico',
        severity: 'alta',
        title: 'Vendido a menos del 50% del P. Final',
        detail: `Se registró vendido en ${formatBsCompact(p.precioVendidoReal)} frente a P. Final ${formatBsCompact(totalFinal)}.`,
        suggestion: 'Verifica si faltó un dígito o si fue un remate / descuento fuerte autorizado.',
      });
    }

    // --- MUY BAJOS / PÉRDIDA ---
    if (!isPersonal && p.precioFinal > 0 && metrics.costoProrrateado > 0 && totalFinal < metrics.costoProrrateado) {
      const loss = round2(metrics.costoProrrateado - totalFinal);
      pushAlert(p, boxCodigo, costoUnitario, {
        ruleKey: 'below-cost-final',
        category: 'bajo',
        severity: 'alta',
        title: 'P. Final por debajo del costo',
        detail: `P. Final (${formatBsCompact(totalFinal)}) genera pérdida de ${formatBs(loss)} vs. costo (${formatBs(metrics.costoProrrateado)}).`,
        suggestion: recommendedUnit
          ? `Sube P. Final a ${formatBsCompact(recommendedUnit)} (+35% sobre costo) o inclúyelo en combo.`
          : 'Revisa el precio para no vender a pérdida.',
        suggestedPriceBs: recommendedUnit,
      });
    }

    if (
      p.precioVendidoReal > 0 &&
      metrics.costoProrrateado > 0 &&
      p.precioVendidoReal < metrics.costoProrrateado
    ) {
      const loss = round2(metrics.costoProrrateado - p.precioVendidoReal);
      pushAlert(p, boxCodigo, costoUnitario, {
        ruleKey: 'below-cost-sold',
        category: 'bajo',
        severity: 'alta',
        title: 'Vendido por debajo del costo',
        detail: `Vendido en ${formatBsCompact(p.precioVendidoReal)} vs. costo prorrateado ${formatBs(metrics.costoProrrateado)} (pérdida: ${formatBs(loss)}).`,
        suggestion: 'Confirma si el monto vendido es correcto o si fue un error de carga.',
      });
    }

    if (!isPersonal && p.precioFinal > 0 && p.precioFinal < 10) {
      pushAlert(p, boxCodigo, costoUnitario, {
        ruleKey: 'under-10-bs',
        category: 'bajo',
        severity: 'media',
        title: 'Precio muy bajo (< Bs 10)',
        detail: `P. Final registrado en ${formatBs(p.precioFinal)}.`,
        suggestion: 'Revisa si faltó un cero al escribir el precio (ej. 5 → 50 Bs).',
        suggestedPriceBs: recommendedUnit,
      });
    }

    if (
      p.estado === 'Disponible' &&
      p.precioFinal > 0 &&
      metrics.costoProrrateado > 0 &&
      totalFinal >= metrics.costoProrrateado &&
      (totalFinal - metrics.costoProrrateado) / metrics.costoProrrateado < 0.15
    ) {
      const marginPct = round2(
        ((totalFinal - metrics.costoProrrateado) / metrics.costoProrrateado) * 100
      );
      pushAlert(p, boxCodigo, costoUnitario, {
        ruleKey: 'tight-margin',
        category: 'bajo',
        severity: 'media',
        title: `Margen muy ajustado (${formatPct(marginPct)})`,
        detail: `P. Final (${formatBsCompact(totalFinal)}) deja solo ${formatBs(totalFinal - metrics.costoProrrateado)} sobre el costo (${formatBs(metrics.costoProrrateado)}).`,
        suggestion: recommendedUnit
          ? `Evalúa ajustar P. Final a ${formatBsCompact(recommendedUnit)} o venderlo en combo.`
          : 'Evalúa mejorar el margen o agruparlo en combo.',
        suggestedPriceBs: recommendedUnit,
      });
    }

    // --- MUY ALTOS ---
    if (p.precioVendidoReal > 0 && totalFinal > 0 && p.precioVendidoReal > totalFinal * 2) {
      pushAlert(p, boxCodigo, costoUnitario, {
        ruleKey: 'sold-over-double',
        category: 'alto',
        severity: 'alta',
        title: 'Vendido en más del doble del P. Final',
        detail: `Registrado vendido en ${formatBsCompact(p.precioVendidoReal)} vs. P. Final ${formatBsCompact(totalFinal)}.`,
        suggestion: 'Revisa si se digitó un cero extra en el monto vendido.',
      });
    }

    const highByAbsolute = p.precioFinal >= 1000;
    const highByFace = p.precioMayor > 0 && p.precioFinal > p.precioMayor * 1.25;
    const highByCost = costoUnitario > 0 && p.precioFinal >= 450 && p.precioFinal > costoUnitario * 10;
    if (p.precioFinal > 0 && (highByAbsolute || highByFace || highByCost)) {
      const reason = highByFace
        ? `P. Final (${formatBsCompact(p.precioFinal)}) supera en más de 25% a Face (${formatBsCompact(p.precioMayor)}).`
        : highByAbsolute
          ? `P. Final alto (${formatBsCompact(p.precioFinal)}) — revisa que no tenga un cero extra.`
          : `P. Final (${formatBsCompact(p.precioFinal)}) supera 10× el costo unitario (${formatBs(costoUnitario)}).`;
      pushAlert(p, boxCodigo, costoUnitario, {
        ruleKey: 'very-high',
        category: 'alto',
        severity: 'media',
        title: 'Precio muy alto (revisar)',
        detail: reason,
        suggestion: highByFace
          ? `Valida si conviene alinearlo cerca de Face (${formatBsCompact(p.precioMayor)}).`
          : 'Compara contra precios actuales de Facebook Marketplace en Cochabamba.',
        suggestedPriceBs: highByFace ? p.precioMayor : undefined,
      });
    }
  }

  const sevOrder: Record<PriceAnomalySeverity, number> = { alta: 0, media: 1 };
  const catOrder: Record<PriceAnomalyCategory, number> = { ilogico: 0, bajo: 1, alto: 2 };

  return anomalies.sort(
    (a, b) =>
      sevOrder[a.severity] - sevOrder[b.severity] ||
      catOrder[a.category] - catOrder[b.category] ||
      a.codigo.localeCompare(b.codigo)
  );
}
