import { AppState, Box, CloudSyncConfig, Product, Sale } from '../../types/inventory';
import { IDataRepository, IPhotoStorage, StorageProviderMeta, StoredPhotoRecord } from './interfaces';

/**
 * Planned Sheet Tabs for Google Sheets API v4 synchronization.
 * Kept 100% aligned with the local domain model so switching from localStorage
 * to Google Sheets requires zero UI changes.
 */
export const GOOGLE_SHEETS_SCHEMA = {
  tabs: [
    {
      name: 'Cajas',
      columns: [
        'id',
        'codigo',
        'nombre',
        'proveedor',
        'fechaCompra',
        'costoPagadoBs',
        'tipoCambioBsUsd',
        'estadoLote',
        'notas',
      ],
    },
    {
      name: 'Productos',
      columns: [
        'id',
        'boxId',
        'codigo',
        'fotoKey',
        'fotoNombre',
        'nombre',
        'especificaciones',
        'categoria',
        'rotacionTier',
        'cantidad',
        'precioMenor',
        'precioMayor',
        'precioVentaRapida',
        'precioFace',
        'precioFinal',
        'estado',
        'precioVendidoReal',
        'ventaId',
      ],
    },
    {
      name: 'Ventas_y_Abonos',
      columns: [
        'id',
        'fecha',
        'cliente',
        'telefono',
        'itemsJson',
        'totalVenta',
        'totalPagado',
        'saldoPendiente',
        'entregado',
        'estadoPago',
        'notas',
      ],
    },
    {
      name: 'Historial_Abonos',
      columns: ['id', 'ventaId', 'fecha', 'montoBs', 'metodo', 'nota'],
    },
  ],
} as const;

/**
 * Adapter stub for Google Sheets API v4.
 * When OAuth2 (Google Identity Services) is enabled, inject accessToken and
 * call https://sheets.googleapis.com/v4/spreadsheets/{spreadsheetId}/values:batchUpdate
 */
export class GoogleSheetsDataRepository implements IDataRepository {
  constructor(private config: CloudSyncConfig) {}

  getMeta(): StorageProviderMeta {
    const ready = Boolean(this.config.googleClientId && this.config.spreadsheetId);
    return {
      id: 'google_workspace',
      name: 'Google Sheets API v4 (Adaptador Preparado)',
      description: ready
        ? `Hoja configurada: ${this.config.spreadsheetId} (pendiente autorización OAuth2)`
        : 'Configura Google Client ID y Spreadsheet ID para activar sincronización en la nube.',
      isConnected: false,
    };
  }

  async loadState(): Promise<AppState | null> {
    throw new Error(
      'Google Sheets API aún no autenticada. Manteniendo modo localStorage activo.'
    );
  }

  async saveState(_state: AppState): Promise<void> {
    throw new Error(
      'Google Sheets API aún no autenticada. Usa el repositorio local o conecta OAuth2.'
    );
  }

  async clearState(): Promise<void> {
    throw new Error('Operación no disponible en modo adaptador.');
  }

  /** Serializes current tables into Google Sheets ValueRange payloads */
  buildBatchUpdatePayload(payload: { boxes: Box[]; products: Product[]; sales: Sale[] }) {
    const boxRows = [
      GOOGLE_SHEETS_SCHEMA.tabs[0].columns,
      ...payload.boxes.map((b) => [
        b.id,
        b.codigo,
        b.nombre,
        b.proveedor,
        b.fechaCompra,
        b.costoPagadoBs,
        b.tipoCambioBsUsd,
        b.estadoLote,
        b.notas,
      ]),
    ];

    const productRows = [
      GOOGLE_SHEETS_SCHEMA.tabs[1].columns,
      ...payload.products.map((p) => [
        p.id,
        p.boxId,
        p.codigo,
        p.fotoKey ?? '',
        p.fotoNombre ?? '',
        p.nombre,
        p.especificaciones,
        p.categoria,
        p.rotacionTier ?? '',
        p.cantidad,
        p.precioMenor,
        p.precioMayor,
        p.precioVentaRapida,
        p.precioFace,
        p.precioFinal,
        p.estado,
        p.precioVendidoReal,
        p.ventaId ?? '',
      ]),
    ];

    const saleRows = [
      GOOGLE_SHEETS_SCHEMA.tabs[2].columns,
      ...payload.sales.map((s) => [
        s.id,
        s.fecha,
        s.cliente,
        s.telefono,
        JSON.stringify(s.items),
        s.totalVenta,
        s.totalPagado,
        s.saldoPendiente,
        s.entregado,
        s.estadoPago,
        s.notas,
      ]),
    ];

    const abonoRows = [
      GOOGLE_SHEETS_SCHEMA.tabs[3].columns,
      ...payload.sales.flatMap((s) =>
        s.abonos.map((a) => [a.id, s.id, a.fecha, a.montoBs, a.metodo, a.nota])
      ),
    ];

    return {
      valueInputOption: 'USER_ENTERED',
      data: [
        { range: 'Cajas!A1', values: boxRows },
        { range: 'Productos!A1', values: productRows },
        { range: 'Ventas_y_Abonos!A1', values: saleRows },
        { range: 'Historial_Abonos!A1', values: abonoRows },
      ],
    };
  }
}

/**
 * Adapter stub for Google Drive API v3 photo storage.
 * Organizes compressed product photos as:
 *   /{driveRootFolderName}/{boxCode}/{productCode}.webp
 */
export class GoogleDrivePhotoStorage implements IPhotoStorage {
  constructor(private config: CloudSyncConfig) {}

  getMeta(): StorageProviderMeta {
    const ready = Boolean(this.config.googleClientId && this.config.driveFolderId);
    return {
      id: 'google_workspace',
      name: 'Google Drive API v3 (Carpeta de Fotos por Código)',
      description: ready
        ? `Carpeta raíz: ${this.config.driveRootFolderName} (${this.config.driveFolderId})`
        : 'Listo para subir imágenes comprimidas en carpetas /{CódigoCaja}/{CódigoProducto}.webp.',
      isConnected: false,
    };
  }

  getExpectedDrivePath(boxCode: string, productCode: string): string {
    return `${this.config.driveRootFolderName || 'Inventario_Amazon_CBB'}/${boxCode}/${productCode}.webp`;
  }

  async savePhoto(_record: StoredPhotoRecord): Promise<StoredPhotoRecord> {
    throw new Error('Google Drive API no conectada aún.');
  }
  async getPhoto(_key: string): Promise<StoredPhotoRecord | null> {
    return null;
  }
  async getAllPhotos(): Promise<Map<string, StoredPhotoRecord>> {
    return new Map();
  }
  async deletePhoto(_key: string): Promise<void> {}
  async clearAll(): Promise<void> {}
  async getStats(): Promise<{ count: number; totalBytes: number }> {
    return { count: 0, totalBytes: 0 };
  }
}
