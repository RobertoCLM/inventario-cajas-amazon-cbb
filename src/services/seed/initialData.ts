import { AppState, Box, CloudSyncConfig } from '../../types/inventory';

export const DEFAULT_CLOUD_CONFIG: CloudSyncConfig = {
  provider: 'local',
  googleClientId: '349778376941-cah1mgpig00v7hf6bgq754r6fmqpeisu.apps.googleusercontent.com',
  spreadsheetId: '',
  driveFolderId: '',
  driveRootFolderName: 'Inventario_Amazon_Cochabamba',
  whatsappNumber: '',
  activeCollectorName: '',
  paymentQrs: [],
  autoSyncDrive: true,
  autoCompressImages: true,
  maxImageDimensionPx: 800,
  imageQuality: 0.78,
};

export const INITIAL_BOXES: Box[] = [
  {
    id: 'box-caja-01',
    codigo: 'CAJA-01',
    nombre: 'Caja 01 — Mixta Hogar, Electrónica y Herramientas',
    proveedor: 'Caja Mixta Hogar/Electrónica/Herramientas',
    fechaCompra: '2026-12-12',
    costoPagadoBs: 1800,
    tipoCambioBsUsd: 11.8,
    estadoLote: 'Activa',
    notas: 'Lote base de 40 artículos (Control_Inventario_Ventas_Caja_01).',
    createdAt: '2026-12-12T10:00:00.000Z',
  },
  {
    id: 'box-caja-02-11',
    codigo: 'CAJA-02-11',
    nombre: 'Caja 02-11 — Lote FB Marketplace (64 ítems)',
    proveedor: 'Lote Amazon Liquidación Cochabamba',
    fechaCompra: '2026-12-20',
    costoPagadoBs: 1800,
    tipoCambioBsUsd: 11.8,
    estadoLote: 'Activa',
    notas: 'Inventario V4 con rangos Venta Rápida vs Publicado Facebook.',
    createdAt: '2026-12-20T12:00:00.000Z',
  },
  {
    id: 'box-caja-03-12',
    codigo: 'CAJA-03-12',
    nombre: 'Caja 03-12 — Próximo Lote (Lista para importar)',
    proveedor: 'Pendiente / Próxima Liquidación',
    fechaCompra: '2026-12-22',
    costoPagadoBs: 0,
    tipoCambioBsUsd: 11.8,
    estadoLote: 'Planificada',
    notas: 'Espacio preparado para importar el Excel de Caja 03-12 o cargar ítems manualmente.',
    createdAt: '2026-12-22T08:00:00.000Z',
  },
];

export const EMPTY_APP_STATE: AppState = {
  version: 1,
  boxes: INITIAL_BOXES,
  products: [],
  sales: [],
  auditLogs: [],
  cloudConfig: DEFAULT_CLOUD_CONFIG,
  seededSamplesLoaded: false,
};

const BASE_URL = import.meta.env.BASE_URL || './';

export const WORKSPACE_SAMPLE_FILES = [
  {
    id: 'caja01',
    label: 'Caja 01 (Control_Inventario_Ventas_Caja_01)',
    url: `${BASE_URL}samples/Control_Inventario_Ventas_Caja_01.xlsx`,
    fileName: 'Control_Inventario_Ventas_Caja_01 (1).xlsx',
    boxCode: 'CAJA-01',
    costoBs: 1800,
  },
  {
    id: 'caja02',
    label: 'Caja 02-11 (Inventario_Caja_02_11_Cochabamba-v4)',
    url: `${BASE_URL}samples/Inventario_Caja_02_11_Cochabamba-v4.xlsx`,
    fileName: 'Inventario_Caja_02_11_Cochabamba-v4.xlsx',
    boxCode: 'CAJA-02-11',
    costoBs: 1800,
  },
] as const;
