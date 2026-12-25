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
    nombre: 'Caja 02-11 — Lote FB Marketplace (73 ítems)',
    proveedor: 'Lote Amazon Liquidación Cochabamba',
    fechaCompra: '2026-12-20',
    costoPagadoBs: 1800,
    tipoCambioBsUsd: 11.8,
    estadoLote: 'Activa',
    notas: 'Inventario V5 con fotos exactas alineadas + 9 ítems extra.',
    createdAt: '2026-12-20T12:00:00.000Z',
  },
  {
    id: 'box-caja-03-12',
    codigo: 'CAJA-03-12',
    nombre: 'Caja 03-12 — Inventario Fotográfico (63 ítems)',
    proveedor: 'Lote Amazon Liquidación Cochabamba',
    fechaCompra: '2026-12-20',
    costoPagadoBs: 1800,
    tipoCambioBsUsd: 11.8,
    estadoLote: 'Activa',
    notas: 'Inventario completo armado desde FOTOS CAJAS/CAJA 03-12 (sin CarPlay ni HALTONS, que están en Caja 04-09).',
    createdAt: '2026-12-20T12:16:00.000Z',
  },
  {
    id: 'box-caja-04-09',
    codigo: 'CAJA-04-09',
    nombre: 'Caja 04-09 — Inventario Fotográfico (42 ítems)',
    proveedor: 'Lote Amazon Liquidación Cochabamba',
    fechaCompra: '2026-12-23',
    costoPagadoBs: 1800,
    tipoCambioBsUsd: 11.8,
    estadoLote: 'Activa',
    notas: 'Inventario completo armado desde FOTOS CAJAS/CAJA 04-09 (incluye CarPlay 7" y HALTONS).',
    createdAt: '2026-12-23T17:25:00.000Z',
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
    label: 'Caja 02-11 (Inventario_Caja_02_11_Cochabamba-v5)',
    url: `${BASE_URL}samples/Inventario_Caja_02_11_Cochabamba-v5.xlsx`,
    fileName: 'Inventario_Caja_02_11_Cochabamba-v5.xlsx',
    boxCode: 'CAJA-02-11',
    costoBs: 1800,
  },
  {
    id: 'caja03',
    label: 'Caja 03-12 (Inventario_Caja_03_12_Cochabamba)',
    url: `${BASE_URL}samples/Inventario_Caja_03_12_Cochabamba.xlsx`,
    fileName: 'Inventario_Caja_03_12_Cochabamba.xlsx',
    boxCode: 'CAJA-03-12',
    costoBs: 1800,
  },
  {
    id: 'caja04',
    label: 'Caja 04-09 (Inventario_Caja_04_09_Cochabamba)',
    url: `${BASE_URL}samples/Inventario_Caja_04_09_Cochabamba.xlsx`,
    fileName: 'Inventario_Caja_04_09_Cochabamba.xlsx',
    boxCode: 'CAJA-04-09',
    costoBs: 1800,
  },
] as const;
