export type ProductStatus =
  | 'Disponible'
  | 'Reservado'
  | 'Entregado (Pago Parcial)'
  | 'Vendido (100% pagado)'
  | 'Uso Personal'
  | 'Regalo';

export type PaymentMethod = 'Efectivo' | 'QR' | 'Transferencia';

export type SalePaymentStatus = 'Sin Abonos' | 'Pago Parcial' | 'Pagado 100%';

export type RotationTier = 'A' | 'A/B' | 'B' | 'B/C' | 'C' | '';

export interface BoxExpense {
  id: string;
  fecha: string; // YYYY-MM-DD
  concepto: string; // Ej. Pasaje/Taxi, Adaptador UK, Pilas, Bolsas, Publicidad FB
  montoBs: number;
}

export interface Box {
  id: string;
  codigo: string; // e.g., CAJA-01, CAJA-02-11, CAJA-03-12
  nombre: string;
  proveedor: string;
  fechaCompra: string; // YYYY-MM-DD
  costoPagadoBs: number; // Costo de compra de la caja
  gastosAdicionales?: BoxExpense[]; // Gastos extra: transporte, adaptadores, pilas, publicidad, etc.
  tipoCambioBsUsd: number; // e.g., 11.80 Bs/USD
  estadoLote: 'Activa' | 'Planificada' | 'Liquidada';
  notas: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Product {
  id: string;
  boxId: string;
  codigo: string; // e.g., C01-001, C02-001
  fotoKey?: string; // Key in IPhotoStorage (e.g., "CAJA-01/C01-001")
  fotoNombre?: string; // Display/export name (e.g., "C01-001.webp")
  nombre: string; // Producto / Modelo
  especificaciones: string; // Especificaciones y Detalles
  categoria: string;
  rotacionTier?: RotationTier; // Preserves A/B, B, B/C, C from Caja 02-11
  cantidad: number; // Cant.
  precioMenor: number; // Precio Menor (Bs) — unitario
  precioMayor: number; // Precio Mayor (Bs) — unitario
  precioVentaRapida: number; // Proyección Venta Rápida (Bs) — unitario
  precioFace: number; // Proyección Publicado Face (Bs) — unitario
  precioFinal: number; // Precio Final (Bs) — unitario
  estado: ProductStatus;
  precioVendidoReal: number; // Precio Vendido Real (Bs) — monto acordado de venta del ítem
  montoPagadoParcial?: number; // Monto abonado hasta ahora si está en "Entregado (Pago Parcial)" sin lote/venta
  fechaPagoParcial?: string; // YYYY-MM-DD fecha del pago parcial (por defecto hoy, editable)
  montoSena?: number; // Monto de seña / adelanto si está en "Reservado" sin venta vinculada
  fechaSena?: string; // YYYY-MM-DD fecha de la seña de reserva (por defecto hoy, editable)
  publicado?: boolean; // Si ya fue publicado en Facebook Marketplace / WhatsApp / TikTok
  fechaPublicacion?: string; // YYYY-MM-DD fecha de publicación
  ventaId?: string | null; // FK to Sale (Ventas_y_Abonos)
  compradorNombre?: string; // Cliente asignado directo en Inventario (editable por si hubo error)
  compradorTelefono?: string; // WhatsApp del comprador asignado en Inventario
  notas?: string;
  updatedAt?: string;
}

export interface SaleItem {
  productId: string;
  boxId: string;
  codigo: string;
  nombre: string;
  cantidad: number;
  precioLista: number; // Precio Final * cantidad al momento de la venta
  precioAcordado: number; // Monto asignado a este ítem dentro del combo/venta
}

export interface PaymentRecord {
  id: string;
  fecha: string; // YYYY-MM-DD
  horaPago?: string; // HH:mm extraída del comprobante QR/bancario
  montoBs: number;
  metodo: PaymentMethod;
  nota: string;
  cobradoPor?: string; // Nombre o correo de quien recibió el dinero (Roberto / Goldien)
  pagadorNombre?: string; // Titular real de la cuenta que pagó (puede ser un tercero)
  esPagoTercero?: boolean; // True si pagadorNombre no coincide con el cliente de la venta
  bancoOrigen?: string; // Banco / billetera (Banco Unión, BNB, Bisa, Mercantil, Yape, Tigo Money...)
  referenciaBancaria?: string; // N° de operación / transacción / glosa bancaria
  comprobantePhotoKey?: string; // Captura comprimida en IndexedDB y Drive (Fotos/COMPROBANTES/)
}

export type SaleType = 'articulos' | 'lote_libre';

export interface Sale {
  id: string; // e.g., VTA-0001 o LOT-0001
  loteNombre?: string; // Ej. "Lote 1", "Lote 2" — agrupación por cliente para cuotas
  tipoVenta?: SaleType; // 'articulos' (ítems específicos) | 'lote_libre' (lote para cliente sin SKU específico)
  boxId?: string | null; // Caja asociada cuando es lote_libre (para KPIs de recuperación)
  loteDescripcion?: string; // Ej. "Lote 12 artículos surtidos — Revendedor"
  loteCantidadAprox?: number; // Cantidad referencial de piezas en el lote
  fecha: string; // YYYY-MM-DD (Fecha de venta / entrega)
  fechaProximoPago?: string; // YYYY-MM-DD (Próxima fecha de cobro acordada)
  cliente: string;
  telefono: string;
  items: SaleItem[];
  totalVenta: number; // Puede diferir de la suma de precios lista por descuento combo
  totalPagado: number; // Calculado desde abonos (soporta 5, 10 o ilimitados pagos)
  saldoPendiente: number; // max(0, totalVenta - totalPagado)
  entregado: boolean; // Si los productos/lote ya fueron entregados al cliente
  estadoPago: SalePaymentStatus;
  abonos: PaymentRecord[];
  notas: string;
  updatedAt?: string;
}

export interface SavedPaymentQr {
  id: string; // 'qr-1' | 'qr-2'
  label: string; // Ej. "QR Banco Roberto" | "QR Banco Socio"
  photoKey: string; // Stored in IndexedDB & synced to Drive under QR_COBRO/
}

export interface ClientRecord {
  id: string;
  nombre: string;
  telefono: string;
  notas?: string;
  updatedAt?: string;
}

export interface DeletedRegistry {
  boxes: string[];
  products: string[];
  sales: string[];
  payments?: string[];
  clients?: string[];
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  tipo: 'correccion_estado' | 'correccion_formula' | 'importacion' | 'advertencia';
  mensaje: string;
  detalle?: string;
}

export interface CloudSyncConfig {
  provider: 'local' | 'google_workspace';
  googleClientId: string;
  spreadsheetId: string;
  driveFolderId: string;
  driveRootFolderName: string;
  whatsappNumber?: string; // Ej. 59170712345 para Catálogo Público
  activeCollectorName?: string; // Nombre por defecto en "Cobrado por" (si no hay sesión Google)
  paymentQrs?: SavedPaymentQr[]; // Hasta 2 QRs de cobro guardados para compartir por WhatsApp
  autoSyncDrive: boolean;
  autoCompressImages: boolean;
  maxImageDimensionPx: number;
  imageQuality: number; // 0.4 - 0.95
  lastLocalSaveAt?: string;
  lastCloudSyncAt?: string;
  lastSyncedByEmail?: string;
}

export interface AppState {
  version: number;
  updatedAt?: string;
  updatedBy?: string;
  boxes: Box[];
  products: Product[];
  sales: Sale[];
  clients?: ClientRecord[];
  auditLogs: AuditEntry[];
  cloudConfig: CloudSyncConfig;
  deletedIds?: DeletedRegistry;
  seededSamplesLoaded: boolean;
  cajas2PlusResetV1Done?: boolean;
}

export interface ProductComputedMetrics {
  totalMenor: number;
  totalMayor: number;
  totalVentaRapida: number;
  totalFace: number;
  totalFinal: number;
  costoProrrateado: number;
  gananciaNetaItem: number;
  cobradoRealItem: number;
  porCobrarItem: number;
}

export interface BoxSummaryKPIs {
  boxId: string;
  boxCodigo: string;
  boxNombre: string;
  totalItems: number;
  totalUnidades: number;
  /** Costo total real = Costo Compra Caja + Gastos Adicionales */
  costoBaseCaja: number;
  costoCompraPuro: number;
  gastosAdicionalesTotal: number;
  costoBaseUsd: number;
  costoUnitarioPromedio: number;
  proyeccionVentaRapida: number;
  proyeccionFace: number;
  proyeccionPrecioMenor: number;
  proyeccionPrecioMayor: number;
  proyeccionPrecioFinal: number;
  proyeccionSoloEnVenta: number;
  /** Monto pagado por el propio dueño en ítems marcados como "Uso Personal" (suma a Vendido y Utilidad Neta) */
  valorUsoPersonal: number;
  /** Costo prorrateado de ítems marcados como "Regalo" (descuenta en negativo de la Utilidad Neta) */
  costoRegalos: number;
  /** Valor referencial P. Final de ítems regalados */
  valorRegalosPrecioFinal: number;
  /** Regla #2: Ingreso Proyectado Precio Final - Costo Pagado de la Caja */
  utilidadNetaProyectada: number;
  roiProyectadoPct: number;
  /** Dinero efectivamente cobrado (en mano) */
  ingresoCobradoReal: number;
  /** Saldos pendientes en ventas con pago parcial o crédito */
  porCobrarCalle: number;
  /** Total comprometido en ventas (cobrado + por cobrar) */
  totalComprometidoVentas: number;
  /** Utilidad neta comparada con el precio real VENDIDO = totalComprometidoVentas - Costo Base */
  utilidadNetaVendida: number;
  /** ROI real sobre el total vendido (cobrado + por cobrar) */
  roiVendidoPct: number;
  /** % de recuperación real de la caja = (Cobrado Real / Costo Base) * 100 */
  porcentajeRecuperacionReal: number;
  /** Utilidad neta real sobre dinero ya en mano = Cobrado Real - Costo Base */
  utilidadRealEnMano: number;
  conteoPorEstado: Record<ProductStatus, number>;
}
