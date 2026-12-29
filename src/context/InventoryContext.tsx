import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  AuditEntry,
  Box,
  ClientRecord,
  CloudSyncConfig,
  PaymentMethod,
  PaymentRecord,
  Product,
  ProductStatus,
  Sale,
  SaleItem,
  SaleType,
} from '../types/inventory';
import {
  createId,
  enforceProductBusinessRules,
  formatBsCompact,
  recalculateSale,
  round2,
  syncProductsAndSales,
} from '../utils/businessRules';
import { mergeAppStates } from '../utils/stateMerge';
import { compressImageBlob, CompressedImageResult } from '../utils/imageCompressor';
import { LocalStorageDataRepository } from '../services/storage/localStorageRepo';
import { buildCanonicalPhotoKey, IndexedDbPhotoStorage } from '../services/storage/indexedDbPhotos';
import { StoredPhotoRecord } from '../services/storage/interfaces';
import {
  buildInventoryExcelBlob,
  ExcelImportResult,
  exportInventoryToExcel,
  importExcelWorkbook,
} from '../services/excel/excelService';
import {
  downloadBlobLocally,
  generateInventoryPdfBlob,
  openPdfForPrint,
  PdfReportType,
} from '../services/pdf/pdfService';
import {
  buildSharedInviteUrl,
  clearPersistedGoogleSession,
  downloadDriveBackupRevision,
  downloadDriveFileBlob,
  DriveFileItem,
  DriveRevisionSummary,
  formatDriveErrorMessage,
  getLastGoogleEmail,
  GoogleSession,
  listDriveBackupRevisions,
  listDriveFolderFiles,
  loadAppStateFromDrive,
  loadPersistedGoogleSession,
  loadRecoveryDataFromGoogleSheets,
  parseSharedInviteFromHash,
  revokeGoogleSession,
  saveAppStateToDrive,
  savePersistedGoogleSession,
  signInWithGoogle,
  syncPhotosBidirectionalWithDrive,
  syncTablesToGoogleSheets,
  uploadBlobToDrive,
  uploadSinglePhotoToDrive,
} from '../services/storage/googleDriveService';
import {
  DEFAULT_CLOUD_CONFIG,
  EMPTY_APP_STATE,
  INITIAL_BOXES,
  WORKSPACE_SAMPLE_FILES,
} from '../services/seed/initialData';

export type ActiveTab =
  | 'dashboard'
  | 'inventory'
  | 'sales'
  | 'boxes'
  | 'import_export'
  | 'ai'
  | 'cloud';

export interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'warning' | 'error';
  title: string;
  detail?: string;
}

interface InventoryContextValue {
  state: AppState;
  photos: Map<string, StoredPhotoRecord>;
  selectedBoxId: string | 'ALL';
  setSelectedBoxId: (id: string | 'ALL') => void;
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  isBooting: boolean;
  isImporting: boolean;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;

  // Box actions
  saveBox: (box: Box) => void;
  deleteBox: (boxId: string) => void;

  // Product actions
  saveProduct: (product: Product) => void;
  deleteProduct: (productId: string) => void;
  moveProductsToBox: (
    productIds: string[],
    targetBoxId: string,
    options?: { explicitCodeByProductId?: Record<string, string> }
  ) => Promise<number>;
  applyBulkDiscount: (productIds: string[], discountPercent: number) => void;
  uploadProductPhoto: (
    boxCode: string,
    productCode: string,
    file: File
  ) => Promise<{ record: StoredPhotoRecord; stats: CompressedImageResult }>;
  removeProductPhoto: (productId: string) => Promise<void>;

  // Saved Bank Payment QRs (up to 2: Roberto / Socio)
  savePaymentQr: (slotId: string, label: string, file: File) => Promise<void>;
  deletePaymentQr: (slotId: string) => Promise<void>;
  savePaymentReceiptPhoto: (
    saleId: string,
    paymentCode: string,
    file: File
  ) => Promise<{ photoKey: string; dataUrl: string }>;
  getDefaultCollectorName: () => string;

  // Sales & Payments (Ventas_y_Abonos) actions
  createSale: (payload: {
    tipoVenta?: SaleType;
    loteNombre?: string;
    boxId?: string | null;
    loteDescripcion?: string;
    loteCantidadAprox?: number;
    fecha: string;
    fechaProximoPago?: string;
    cliente: string;
    telefono: string;
    items: Array<{
      productId: string;
      boxId: string;
      codigo: string;
      nombre: string;
      cantidad: number;
      precioLista: number;
      precioAcordado?: number;
    }>;
    totalVenta: number;
    entregado: boolean;
    abonoInicial?: {
      montoBs: number;
      metodo: PaymentMethod;
      nota: string;
      fecha?: string;
      cobradoPor?: string;
    };
    notas: string;
  }) => Sale;
  updateSale: (
    saleId: string,
    payload: {
      tipoVenta?: SaleType;
      loteNombre?: string;
      boxId?: string | null;
      loteDescripcion?: string;
      loteCantidadAprox?: number;
      fecha: string;
      fechaProximoPago?: string;
      cliente: string;
      telefono: string;
      items: Array<{
        productId: string;
        boxId: string;
        codigo: string;
        nombre: string;
        cantidad: number;
        precioLista: number;
        precioAcordado?: number;
      }>;
      totalVenta: number;
      entregado: boolean;
      abonos: PaymentRecord[];
      notas: string;
    }
  ) => void;
  addPaymentToSale: (
    saleId: string,
    payment: Omit<PaymentRecord, 'id'>,
    nextFechaProximoPago?: string
  ) => void;
  updatePaymentInSale: (
    saleId: string,
    paymentId: string,
    payment: Omit<PaymentRecord, 'id'>
  ) => void;
  deletePaymentFromSale: (saleId: string, paymentId: string) => void;
  toggleSaleDelivered: (saleId: string, entregado: boolean) => void;
  deleteSale: (saleId: string) => void;
  updateSaleTotal: (saleId: string, newTotalBs: number) => void;
  updateSaleItemPrice: (saleId: string, productId: string, newPriceBs: number) => void;
  updateSaleLoteName: (saleId: string, loteNombre: string) => void;
  appendItemsToExistingSale: (
    targetSaleId: string,
    payload: {
      items: Array<{
        productId: string;
        boxId: string;
        codigo: string;
        nombre: string;
        cantidad: number;
        precioLista: number;
        precioAcordado?: number;
      }>;
      addedTotalVenta: number;
      fechaProximoPago?: string;
      entregado?: boolean;
      abonoInicial?: {
        montoBs: number;
        metodo: PaymentMethod;
        nota: string;
        fecha?: string;
        cobradoPor?: string;
      };
      notas?: string;
    }
  ) => Sale | null;
  mergeSalesIntoLote: (payload: {
    saleIds: string[];
    loteNombre?: string;
    cliente: string;
    telefono: string;
    totalVenta: number;
    fechaProximoPago?: string;
    entregado: boolean;
    notas?: string;
  }) => Sale | null;
  updateSaleBuyer: (saleId: string, cliente: string, telefono?: string) => void;
  unlinkProductFromSale: (productId: string) => void;
  saveProductWithSaleSync: (payload: {
    product: Product;
    compradorNombre?: string;
    compradorTelefono?: string;
    targetSaleId?: string;
    loteNombre?: string;
    moveSingleItemFromCombo?: boolean;
  }) => { saleId?: string | null };
  syncOrphanStockBuyersToSales: () => number;

  // Clients directory actions (unlimited independent clients)
  saveClient: (payload: {
    id?: string;
    nombre: string;
    telefono?: string;
    notas?: string;
  }) => ClientRecord;
  deleteClient: (clientId: string) => void;

  // Excel & PDF export
  importExcelFile: (
    file: File,
    opts?: { overrideBoxCode?: string; overrideCostoBs?: number; replaceExistingBox?: boolean }
  ) => Promise<ExcelImportResult>;
  loadWorkspaceSamples: (forceReload?: boolean) => Promise<void>;
  exportExcel: (boxId?: string | 'ALL') => void;
  exportPdf: (opts?: {
    boxId?: string | 'ALL';
    reportType?: PdfReportType;
    mode?: 'download' | 'print';
    includePhotos?: boolean;
  }) => Promise<void>;
  isExportingPdf: boolean;

  // Live Google Drive & Sheets integration
  googleSession: GoogleSession | null;
  lastGoogleEmail: string | null;
  isGoogleBusy: boolean;
  driveAutoSyncStatus: 'idle' | 'saving' | 'pulling' | 'synced' | 'error';
  driveExportables: DriveFileItem[];
  photoSyncProgress: { done: number; total: number; phase?: 'download' | 'upload' } | null;
  connectGoogleDrive: (clientIdOverride?: string) => Promise<void>;
  disconnectGoogleDrive: () => void;
  refreshDriveExportables: () => Promise<void>;
  pullLatestFromDrive: () => Promise<void>;
  getSharedInviteLink: () => string | null;
  uploadExcelToDrive: (boxId?: string | 'ALL') => Promise<void>;
  uploadPdfToDrive: (opts?: {
    boxId?: string | 'ALL';
    reportType?: PdfReportType;
    includePhotos?: boolean;
  }) => Promise<void>;
  downloadExportableFromDrive: (file: DriveFileItem) => Promise<void>;
  syncAllPhotosToDrive: () => Promise<void>;
  saveBackupToDrive: () => Promise<void>;
  restoreBackupFromDrive: () => Promise<void>;
  fetchDriveBackupRevisions: () => Promise<DriveRevisionSummary[]>;
  restoreFromDriveRevision: (
    fileId: string,
    revisionId: string,
    mode: 'merge_keep_new_boxes' | 'full_replace'
  ) => Promise<boolean>;
  restoreFromGoogleSheets: (spreadsheetIdOverride?: string) => Promise<boolean>;
  syncGoogleSheets: () => Promise<void>;

  // Cloud config & backup
  updateCloudConfig: (patch: Partial<CloudSyncConfig>) => void;
  exportJsonBackup: () => void;
  importJsonBackup: (jsonText: string) => void;
  resetAllLocalData: () => Promise<void>;
  clearAuditLogs: () => void;
}

const InventoryContext = createContext<InventoryContextValue | null>(null);

const dataRepo = new LocalStorageDataRepository();
const photoStorage = new IndexedDbPhotoStorage();
const WORKSPACE_SESSION_KEY = 'amazon_cbb_last_workspace_v1';

interface LastWorkspaceMemory {
  activeTab?: ActiveTab;
  selectedBoxId?: string | 'ALL';
}

function loadLastWorkspaceMemory(): LastWorkspaceMemory {
  try {
    const raw = window.localStorage.getItem(WORKSPACE_SESSION_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as LastWorkspaceMemory;
  } catch {
    return {};
  }
}

function saveLastWorkspaceMemory(patch: LastWorkspaceMemory): void {
  try {
    const current = loadLastWorkspaceMemory();
    window.localStorage.setItem(WORKSPACE_SESSION_KEY, JSON.stringify({ ...current, ...patch }));
  } catch {
    // ignore storage errors
  }
}

const VALID_TABS: ActiveTab[] = [
  'dashboard',
  'inventory',
  'sales',
  'boxes',
  'import_export',
  'ai',
  'cloud',
];

export const InventoryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<AppState>(EMPTY_APP_STATE);
  const [photos, setPhotos] = useState<Map<string, StoredPhotoRecord>>(new Map());
  const [selectedBoxId, setSelectedBoxIdState] = useState<string | 'ALL'>(() => {
    const mem = loadLastWorkspaceMemory();
    return mem.selectedBoxId || 'ALL';
  });
  const [activeTab, setActiveTabState] = useState<ActiveTab>(() => {
    const mem = loadLastWorkspaceMemory();
    return mem.activeTab && VALID_TABS.includes(mem.activeTab) ? mem.activeTab : 'dashboard';
  });

  const setSelectedBoxId = useCallback((id: string | 'ALL') => {
    setSelectedBoxIdState(id);
    saveLastWorkspaceMemory({ selectedBoxId: id });
  }, []);

  const setActiveTab = useCallback((tab: ActiveTab) => {
    setActiveTabState(tab);
    saveLastWorkspaceMemory({ activeTab: tab });
  }, []);
  const [isBooting, setIsBooting] = useState(true);
  const [isImporting, setIsImporting] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [googleSession, setGoogleSession] = useState<GoogleSession | null>(() =>
    loadPersistedGoogleSession()
  );
  const [lastGoogleEmail, setLastGoogleEmail] = useState<string | null>(() => getLastGoogleEmail());
  const restoredDriveCheckedRef = useRef(false);
  const initialDriveSyncReadyRef = useRef<boolean>(!loadPersistedGoogleSession());
  const [initialDriveSyncReady, setInitialDriveSyncReady] = useState<boolean>(
    () => !loadPersistedGoogleSession()
  );
  const [isGoogleBusy, setIsGoogleBusy] = useState(false);
  const [driveAutoSyncStatus, setDriveAutoSyncStatus] = useState<
    'idle' | 'saving' | 'pulling' | 'synced' | 'error'
  >('idle');
  const [driveExportables, setDriveExportables] = useState<DriveFileItem[]>([]);
  const [photoSyncProgress, setPhotoSyncProgress] = useState<{
    done: number;
    total: number;
    phase?: 'download' | 'upload';
  } | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const hydratedRef = useRef(false);
  const suppressAutoSaveRef = useRef(false);
  const forceOverwriteDriveOnceRef = useRef(false);
  const lastSavedSignatureRef = useRef('');
  const lastRemoteModifiedRef = useRef<string>('');
  const stateRef = useRef<AppState>(state);
  stateRef.current = state;
  const photosRef = useRef<Map<string, StoredPhotoRecord>>(photos);
  photosRef.current = photos;

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = createId('toast');
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const mergeImportResultIntoState = useCallback(
    (
      prev: AppState,
      result: ExcelImportResult,
      replaceExistingBox: boolean
    ): AppState => {
      const existingBox = prev.boxes.find(
        (b) => b.codigo.toUpperCase() === result.box.codigo.toUpperCase() || b.id === result.box.id
      );

      const mergedBox: Box = existingBox
        ? {
            ...existingBox,
            ...result.box,
            id: existingBox.id,
            estadoLote: 'Activa',
          }
        : result.box;

      const normalizedProducts = result.products.map((p) => ({
        ...p,
        boxId: mergedBox.id,
      }));

      const nextBoxes = existingBox
        ? prev.boxes.map((b) => (b.id === existingBox.id ? mergedBox : b))
        : [...prev.boxes, mergedBox];

      const keptProducts = replaceExistingBox
        ? prev.products.filter((p) => p.boxId !== mergedBox.id)
        : prev.products.filter(
            (p) =>
              !(
                p.boxId === mergedBox.id &&
                normalizedProducts.some((np) => np.codigo.toUpperCase() === p.codigo.toUpperCase())
              )
          );

      const synced = syncProductsAndSales(
        [...keptProducts, ...normalizedProducts],
        prev.sales
      );

      return {
        ...prev,
        boxes: nextBoxes,
        products: synced.products,
        sales: synced.sales,
        auditLogs: [...result.auditEntries, ...synced.fixes, ...prev.auditLogs].slice(0, 60),
      };
    },
    []
  );

  const loadWorkspaceSamples = useCallback(
    async (forceReload = false) => {
      setIsImporting(true);
      try {
        let workingState: AppState | null = null;
        const importedSummaries: string[] = [];

        for (const sample of WORKSPACE_SAMPLE_FILES) {
          const res = await fetch(sample.url);
          if (!res.ok) continue;
          const buffer = await res.arrayBuffer();
          const result = await importExcelWorkbook(buffer, sample.fileName, {
            photoStorage,
            overrideBoxCode: sample.boxCode,
            overrideCostoBs: sample.costoBs,
            maxImageDimensionPx: 720,
            imageQuality: 0.76,
          });
          importedSummaries.push(`${result.box.codigo}: ${result.products.length} ítems`);

          setState((prev) => {
            const base = forceReload && !workingState ? { ...EMPTY_APP_STATE, boxes: INITIAL_BOXES } : prev;
            const next = mergeImportResultIntoState(base, result, true);
            workingState = { ...next, seededSamplesLoaded: true };
            return workingState;
          });
        }

        const loadedPhotos = await photoStorage.getAllPhotos();
        setPhotos(loadedPhotos);

        if (importedSummaries.length > 0) {
          pushToast({
            type: 'success',
            title: 'Archivos Excel reales cargados correctamente',
            detail: `${importedSummaries.join(' • ')} (${loadedPhotos.size} fotos comprimidas)`,
          });
        }
      } catch (err) {
        console.error('Error cargando Excel reales:', err);
        pushToast({
          type: 'error',
          title: 'Error al cargar los archivos Excel de referencia',
          detail: err instanceof Error ? err.message : 'Intenta cargarlos manualmente desde Importar/Exportar.',
        });
      } finally {
        setIsImporting(false);
      }
    },
    [mergeImportResultIntoState, pushToast]
  );

  // Initial hydration from localStorage + IndexedDB, then auto-load workspace Excel files on first boot
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [savedState, savedPhotos] = await Promise.all([
          dataRepo.loadState(),
          photoStorage.getAllPhotos(),
        ]);

        if (!active) return;
        setPhotos(savedPhotos);

        // Check if opened via Usuario 2 magic shared-folder invite link (#sync=...)
        const invite = parseSharedInviteFromHash();
        if (invite) {
          window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
        }

        const sanitizeClientId = (raw?: string): string => {
          const cleaned = (raw ?? '').replace(/\s+/g, '');
          if (!cleaned || !cleaned.endsWith('.apps.googleusercontent.com')) {
            return DEFAULT_CLOUD_CONFIG.googleClientId;
          }
          return cleaned;
        };

        const applyInvitePatch = (cfg: CloudSyncConfig): CloudSyncConfig => {
          const baseCfg: CloudSyncConfig = {
            ...cfg,
            googleClientId: sanitizeClientId(cfg.googleClientId),
          };
          return invite
            ? {
                ...baseCfg,
                googleClientId: sanitizeClientId(invite.clientId),
                driveFolderId: invite.driveFolderId,
                spreadsheetId: invite.spreadsheetId || baseCfg.spreadsheetId,
                driveRootFolderName: invite.driveRootFolderName || baseCfg.driveRootFolderName,
                autoSyncDrive: true,
              }
            : baseCfg;
        };

        if (savedState && savedState.products.length > 0) {
          const synced = syncProductsAndSales(savedState.products, savedState.sales ?? []);
          let nextState: AppState = {
            ...EMPTY_APP_STATE,
            ...savedState,
            cloudConfig: applyInvitePatch({
              ...DEFAULT_CLOUD_CONFIG,
              ...(savedState.cloudConfig ?? {}),
            }),
            products: synced.products,
            sales: synced.sales,
            auditLogs: [...synced.fixes, ...(savedState.auditLogs ?? [])].slice(0, 60),
          };

          // One-time refresh of CAJA-01 from Control_Inventario_Ventas_Caja_01.xlsx with exact aligned photos
          // (preserves CAJA-02-11, CAJA-03-12, and all existing Ventas_y_Abonos)
          const CAJA01_SYNC_FLAG = 'amazon_cbb_caja01_synced_v2';
          if (window.localStorage.getItem(CAJA01_SYNC_FLAG) !== '1') {
            try {
              const caja01Sample = WORKSPACE_SAMPLE_FILES[0];
              const res = await fetch(caja01Sample.url);
              if (res.ok && active) {
                // Remove old shifted CAJA-01 photos before re-extracting exact aligned ones
                for (const [key, rec] of savedPhotos.entries()) {
                  if (rec.boxCode.toUpperCase() === 'CAJA-01') {
                    await photoStorage.deletePhoto(key);
                  }
                }
                const buffer = await res.arrayBuffer();
                const imported = await importExcelWorkbook(buffer, caja01Sample.fileName, {
                  photoStorage,
                  overrideBoxCode: caja01Sample.boxCode,
                  overrideCostoBs: caja01Sample.costoBs,
                  maxImageDimensionPx: 720,
                  imageQuality: 0.76,
                });

                const existingCaja01Box = nextState.boxes.find(
                  (b) => b.codigo.toUpperCase() === 'CAJA-01' || b.id === 'box-caja-01'
                );
                const targetBoxId = existingCaja01Box?.id ?? imported.box.id;
                const prevByCode = new Map(
                  nextState.products
                    .filter((p) => p.boxId === targetBoxId)
                    .map((p) => [p.codigo.toUpperCase(), p])
                );

                const refreshedCaja01Products = imported.products.map((p) => {
                  const prevProd = prevByCode.get(p.codigo.toUpperCase());
                  const hasLiveSaleState = Boolean(
                    prevProd &&
                      (prevProd.ventaId ||
                        prevProd.estado !== 'Disponible' ||
                        prevProd.precioVendidoReal > 0 ||
                        prevProd.compradorNombre)
                  );
                  return {
                    ...p,
                    id: prevProd?.id ?? p.id,
                    boxId: targetBoxId,
                    ventaId: prevProd?.ventaId ?? null,
                    estado: hasLiveSaleState && prevProd ? prevProd.estado : p.estado,
                    precioVendidoReal:
                      hasLiveSaleState && prevProd
                        ? prevProd.precioVendidoReal
                        : p.precioVendidoReal,
                    compradorNombre: prevProd?.compradorNombre,
                    compradorTelefono: prevProd?.compradorTelefono,
                    montoPagadoParcial: prevProd?.montoPagadoParcial,
                    fechaPagoParcial: prevProd?.fechaPagoParcial,
                    montoSena: prevProd?.montoSena,
                    fechaSena: prevProd?.fechaSena,
                    publicado: prevProd?.publicado,
                    fechaPublicacion: prevProd?.fechaPublicacion,
                    // Deterministic seed timestamp so untouched rows never override newer Drive edits
                    updatedAt: prevProd?.updatedAt ?? '2026-01-01T00:00:00.000Z',
                  };
                });

                const otherProducts = nextState.products.filter((p) => p.boxId !== targetBoxId);
                const reSynced = syncProductsAndSales(
                  [...refreshedCaja01Products, ...otherProducts],
                  nextState.sales
                );
                nextState = {
                  ...nextState,
                  updatedAt: new Date().toISOString(),
                  boxes: existingCaja01Box
                    ? nextState.boxes.map((b) =>
                        b.id === targetBoxId
                          ? { ...b, ...imported.box, id: targetBoxId, estadoLote: 'Activa' }
                          : b
                      )
                    : [imported.box, ...nextState.boxes],
                  products: reSynced.products,
                  sales: reSynced.sales,
                };

                const refreshedPhotos = await photoStorage.getAllPhotos();
                if (active) setPhotos(refreshedPhotos);
                window.localStorage.setItem(CAJA01_SYNC_FLAG, '1');
                pushToast({
                  type: 'success',
                  title: 'Caja 01 actualizada desde la planilla',
                  detail: `${refreshedCaja01Products.length} ítems y ${imported.photosExtracted} fotos exactas alineadas (sin tocar Caja 02 ni tus ventas).`,
                });
              }
            } catch (syncErr) {
              console.warn('No se pudo refrescar Caja 01 automáticamente:', syncErr);
            }
          }

          // One-time non-destructive photographic + Cochabamba market prices sync for CAJA-02-11 (73), CAJA-03-12 (63), and CAJA-04-09 (42)
          // Preserves CAJA-01, all Ventas_y_Abonos, Clientes, and any existing buyer/status/sale links in Caja 2.
          const CAJAS_234_SYNC_FLAG = 'amazon_cbb_cajas234_photos_synced_v2';
          if (window.localStorage.getItem(CAJAS_234_SYNC_FLAG) !== '1') {
            try {
              const targetSamples = WORKSPACE_SAMPLE_FILES.slice(1); // caja02, caja03, caja04
              const targetCodes = new Set(targetSamples.map((s) => s.boxCode.toUpperCase()));

              // Remove old misaligned photos for boxes 2, 3, and 4 before re-extracting 1-to-1 aligned photos
              const currentPhotos = await photoStorage.getAllPhotos();
              for (const [key, rec] of currentPhotos.entries()) {
                if (targetCodes.has(rec.boxCode.toUpperCase())) {
                  await photoStorage.deletePhoto(key);
                }
              }

              let workingBoxes = [...nextState.boxes];
              let workingProducts = [...nextState.products];
              const importedSummaries: string[] = [];

              for (const sample of targetSamples) {
                const res = await fetch(sample.url);
                if (!res.ok || !active) continue;
                const buffer = await res.arrayBuffer();
                const imported = await importExcelWorkbook(buffer, sample.fileName, {
                  photoStorage,
                  overrideBoxCode: sample.boxCode,
                  overrideCostoBs: sample.costoBs,
                  maxImageDimensionPx: 720,
                  imageQuality: 0.78,
                });

                const seedBox = INITIAL_BOXES.find(
                  (b) => b.codigo.toUpperCase() === sample.boxCode.toUpperCase()
                );
                const existingBox = workingBoxes.find(
                  (b) =>
                    b.codigo.toUpperCase() === sample.boxCode.toUpperCase() ||
                    b.id === imported.box.id
                );
                const targetBoxId = existingBox?.id ?? seedBox?.id ?? imported.box.id;

                const updatedBox: Box = {
                  ...(existingBox ?? seedBox ?? imported.box),
                  ...imported.box,
                  id: targetBoxId,
                  nombre: seedBox?.nombre ?? imported.box.nombre,
                  fechaCompra: seedBox?.fechaCompra ?? imported.box.fechaCompra,
                  costoPagadoBs: sample.costoBs,
                  estadoLote: 'Activa',
                };

                workingBoxes = existingBox
                  ? workingBoxes.map((b) => (b.id === targetBoxId ? updatedBox : b))
                  : [...workingBoxes, updatedBox];

                const prevByCode = new Map(
                  workingProducts
                    .filter((p) => p.boxId === targetBoxId)
                    .map((p) => [p.codigo.toUpperCase(), p])
                );

                const refreshedBoxProducts = imported.products.map((p) => {
                  const prevProd = prevByCode.get(p.codigo.toUpperCase());
                  if (!prevProd) {
                    return {
                      ...p,
                      boxId: targetBoxId,
                      // Deterministic seed timestamp so a second device migrating later never beats newer edits
                      updatedAt: '2026-12-25T16:00:00.000Z',
                    };
                  }
                  const hasLiveSaleState =
                    Boolean(prevProd.ventaId) ||
                    prevProd.estado !== 'Disponible' ||
                    prevProd.precioVendidoReal > 0 ||
                    Boolean(prevProd.compradorNombre);
                  return {
                    ...p,
                    id: prevProd.id,
                    boxId: targetBoxId,
                    ventaId: prevProd.ventaId ?? null,
                    estado: hasLiveSaleState ? prevProd.estado : p.estado,
                    precioVendidoReal: hasLiveSaleState
                      ? prevProd.precioVendidoReal
                      : p.precioVendidoReal,
                    compradorNombre: prevProd.compradorNombre,
                    compradorTelefono: prevProd.compradorTelefono,
                    montoPagadoParcial: prevProd.montoPagadoParcial,
                    fechaPagoParcial: prevProd.fechaPagoParcial,
                    montoSena: prevProd.montoSena,
                    fechaSena: prevProd.fechaSena,
                    publicado: prevProd.publicado,
                    fechaPublicacion: prevProd.fechaPublicacion,
                    updatedAt: hasLiveSaleState
                      ? prevProd.updatedAt || '2026-12-25T16:00:00.000Z'
                      : '2026-12-25T16:00:00.000Z',
                  };
                });

                const otherProducts = workingProducts.filter((p) => p.boxId !== targetBoxId);
                workingProducts = [...otherProducts, ...refreshedBoxProducts];
                importedSummaries.push(`${sample.boxCode}: ${refreshedBoxProducts.length}`);
              }

              const reSynced = syncProductsAndSales(workingProducts, nextState.sales);
              nextState = {
                ...nextState,
                updatedAt: new Date().toISOString(),
                boxes: workingBoxes,
                products: reSynced.products,
                sales: reSynced.sales,
              };

              const refreshedPhotos = await photoStorage.getAllPhotos();
              if (active) setPhotos(refreshedPhotos);
              if (importedSummaries.length === targetSamples.length) {
                window.localStorage.setItem(CAJAS_234_SYNC_FLAG, '1');
              }
              pushToast({
                type: 'success',
                title: 'Cajas 02, 03 y 04 actualizadas con fotos exactas',
                detail: `${importedSummaries.join(' • ')} (sin tocar Caja 01 ni tus ventas).`,
              });
            } catch (syncErr) {
              console.warn('No se pudieron refrescar Cajas 2, 3 y 4 automáticamente:', syncErr);
            }
          }

          setState(nextState);
          hydratedRef.current = true;
          if (invite) {
            setActiveTab('cloud');
            pushToast({
              type: 'success',
              title: 'Carpeta compartida de Google Drive configurada',
              detail: 'Toca "Conectar con mi cuenta de Google" para cargar el inventario compartido.',
            });
          }
          setIsBooting(false);
        } else {
          // First run: hydrate default boxes; if invite link was used, still keep config ready
          hydratedRef.current = true;
          const initialWithInvite: AppState = {
            ...EMPTY_APP_STATE,
            cloudConfig: applyInvitePatch(DEFAULT_CLOUD_CONFIG),
          };
          setState(initialWithInvite);
          if (invite) {
            setActiveTab('cloud');
            pushToast({
              type: 'success',
              title: 'Invitación de Drive compartida recibida',
              detail: 'Conecta tu cuenta de Google para descargar automáticamente las cajas, ventas y fotos compartidas.',
            });
          } else {
            await loadWorkspaceSamples(false);
            window.localStorage.setItem('amazon_cbb_caja01_synced_v2', '1');
            window.localStorage.setItem('amazon_cbb_cajas234_photos_synced_v2', '1');
            window.localStorage.setItem('amazon_cbb_cajas2plus_disponible_v1', '1');
            setState((prev) => ({ ...prev, cajas2PlusResetV1Done: true }));
          }
          if (active) setIsBooting(false);
        }
      } catch (err) {
        console.error('Error inicializando app:', err);
        hydratedRef.current = true;
        if (active) setIsBooting(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [loadWorkspaceSamples]);

  // One-time safe post-Drive-sync reset: set all products from Box 2 onward (CAJA-02-11, CAJA-03-12, CAJA-04-09...)
  // back to "Disponible" while keeping 100% of all products and 100% of CAJA-01 sales/clients/prices untouched.
  const cajas2PlusResetRanRef = useRef(false);
  useEffect(() => {
    if (isBooting || !hydratedRef.current || !initialDriveSyncReady) return;
    if (cajas2PlusResetRanRef.current) return;

    const RESET_LS_KEY = 'amazon_cbb_cajas2plus_disponible_v1';
    if (
      stateRef.current.cajas2PlusResetV1Done ||
      window.localStorage.getItem(RESET_LS_KEY) === '1'
    ) {
      cajas2PlusResetRanRef.current = true;
      window.localStorage.setItem(RESET_LS_KEY, '1');
      if (!stateRef.current.cajas2PlusResetV1Done) {
        setState((prev) => ({ ...prev, cajas2PlusResetV1Done: true }));
      }
      return;
    }

    cajas2PlusResetRanRef.current = true;
    const nowIso = new Date().toISOString();
    let updatedProductsCount = 0;
    let removedSalesCount = 0;
    let adjustedSalesCount = 0;

    setState((prev) => {
      if (prev.cajas2PlusResetV1Done) return prev;
      const caja01BoxIds = new Set(
        prev.boxes
          .filter(
            (b) => b.codigo.toUpperCase() === 'CAJA-01' || b.id === 'box-caja-01'
          )
          .map((b) => b.id)
      );
      if (caja01BoxIds.size === 0) {
        window.localStorage.setItem(RESET_LS_KEY, '1');
        return { ...prev, cajas2PlusResetV1Done: true };
      }

      const box2PlusProductIds = new Set(
        prev.products.filter((p) => !caja01BoxIds.has(p.boxId)).map((p) => p.id)
      );

      const cleanedProducts = prev.products.map((p) => {
        if (caja01BoxIds.has(p.boxId)) return p;
        const needsReset =
          p.estado !== 'Disponible' ||
          p.precioVendidoReal > 0 ||
          Boolean(p.ventaId) ||
          (p.montoSena ?? 0) > 0 ||
          (p.montoPagadoParcial ?? 0) > 0 ||
          Boolean(p.compradorNombre) ||
          Boolean(p.compradorTelefono);
        if (!needsReset) return p;
        updatedProductsCount++;
        return {
          ...p,
          estado: 'Disponible' as const,
          precioVendidoReal: 0,
          ventaId: null,
          montoSena: 0,
          montoPagadoParcial: 0,
          fechaSena: undefined,
          fechaPagoParcial: undefined,
          compradorNombre: undefined,
          compradorTelefono: undefined,
          updatedAt: nowIso,
        };
      });

      const removedSaleIds: string[] = [];
      const cleanedSales: Sale[] = [];
      for (const s of prev.sales) {
        if (s.tipoVenta === 'lote_libre' || s.items.length === 0) {
          if (s.boxId && !caja01BoxIds.has(s.boxId)) {
            removedSaleIds.push(s.id);
            removedSalesCount++;
            continue;
          }
          cleanedSales.push(s);
          continue;
        }
        const keptItems = s.items.filter(
          (it) => !box2PlusProductIds.has(it.productId) && caja01BoxIds.has(it.boxId)
        );
        const removedItems = s.items.filter(
          (it) => box2PlusProductIds.has(it.productId) || !caja01BoxIds.has(it.boxId)
        );
        if (removedItems.length === 0) {
          cleanedSales.push(s);
          continue;
        }
        if (keptItems.length === 0) {
          removedSaleIds.push(s.id);
          removedSalesCount++;
          continue;
        }
        // Mixed combo: detach ONLY Box 2+ items while keeping all CAJA-01 item prices & abonos untouched
        const removedSum = round2(
          removedItems.reduce((acc, it) => acc + Math.max(0, it.precioAcordado), 0)
        );
        adjustedSalesCount++;
        cleanedSales.push(
          recalculateSale({
            ...s,
            boxId: keptItems[0].boxId,
            items: keptItems,
            totalVenta: round2(Math.max(0, s.totalVenta - removedSum)),
            updatedAt: nowIso,
          })
        );
      }

      const synced = syncProductsAndSales(cleanedProducts, cleanedSales);
      window.localStorage.setItem(RESET_LS_KEY, '1');

      if (updatedProductsCount > 0 || removedSalesCount > 0 || adjustedSalesCount > 0) {
        queueMicrotask(() => {
          pushToast({
            type: 'success',
            title: 'Cajas 02 en adelante marcadas como Disponible',
            detail: `${updatedProductsCount} producto(s) liberados • Caja 01, clientes y ventas intactos.`,
          });
        });
      }

      return {
        ...prev,
        updatedAt: nowIso,
        cajas2PlusResetV1Done: true,
        products: synced.products,
        sales: synced.sales,
        deletedIds: {
          boxes: prev.deletedIds?.boxes ?? [],
          products: prev.deletedIds?.products ?? [],
          sales: Array.from(new Set([...(prev.deletedIds?.sales ?? []), ...removedSaleIds])),
          payments: prev.deletedIds?.payments ?? [],
          clients: prev.deletedIds?.clients ?? [],
        },
      };
    });
  }, [initialDriveSyncReady, isBooting, pushToast]);

  // Persist tabular state to localStorage IMMEDIATELY whenever state changes after hydration
  useEffect(() => {
    if (!hydratedRef.current) return;
    dataRepo.saveState(state).catch((err) => {
      console.error('No se pudo guardar estado local:', err);
    });
  }, [state]);

  // Flush local state synchronously on pagehide / visibilitychange so closing the phone app NEVER loses edits
  const flushDriveNowRef = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => {
    const flushAll = () => {
      if (!hydratedRef.current) return;
      dataRepo.saveState(stateRef.current).catch(() => {});
      flushDriveNowRef.current?.().catch(() => {});
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushAll();
    };
    window.addEventListener('pagehide', flushAll);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flushAll);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Automatic debounced save to Google Drive (fast 800ms) with smart 2-user merge before writing
  useEffect(() => {
    if (!hydratedRef.current || !initialDriveSyncReadyRef.current) return;
    if (!googleSession || !googleSession.respaldosFolderId) return;
    if (!state.cloudConfig.autoSyncDrive) return;
    if (Date.now() > googleSession.expiresAt) return;

    const dataSignature = JSON.stringify({
      boxes: state.boxes,
      products: state.products,
      sales: state.sales,
      clients: state.clients ?? [],
      deletedIds: state.deletedIds,
      paymentQrs: state.cloudConfig.paymentQrs ?? [],
    });

    if (suppressAutoSaveRef.current) {
      suppressAutoSaveRef.current = false;
      lastSavedSignatureRef.current = dataSignature;
      return;
    }

    if (dataSignature === lastSavedSignatureRef.current) {
      flushDriveNowRef.current = null;
      return;
    }

    let executed = false;
    const performDriveUpload = async () => {
      if (executed) return;
      executed = true;
      flushDriveNowRef.current = null;
      try {
        const nowIso = new Date().toISOString();
        let stateToSave: AppState = {
          ...stateRef.current,
          updatedAt: nowIso,
          updatedBy: googleSession.user.email,
          cloudConfig: {
            ...stateRef.current.cloudConfig,
            lastCloudSyncAt: nowIso,
            lastSyncedByEmail: googleSession.user.email,
          },
        };

        // Authoritative one-shot overwrite after explicit local JSON restore (prevents stale remote deletedIds from re-deleting restored sales)
        if (forceOverwriteDriveOnceRef.current) {
          forceOverwriteDriveOnceRef.current = false;
        } else {
          // Smart 2-user protection: ALWAYS inspect remote Drive before writing (never skip when lastRemoteModifiedRef is empty)
          const remote = await loadAppStateFromDrive(
            googleSession.accessToken,
            googleSession.respaldosFolderId!
          );
          if (remote) {
            const parsedRemote = JSON.parse(remote.jsonText) as AppState;
            const remoteChangedOrUnknown =
              !lastRemoteModifiedRef.current ||
              !remote.modifiedTime ||
              remote.modifiedTime !== lastRemoteModifiedRef.current;

            if (remoteChangedOrUnknown) {
              const { merged, hadRemoteChanges } = mergeAppStates(stateToSave, parsedRemote);
              stateToSave = {
                ...merged,
                updatedAt: nowIso,
                updatedBy: googleSession.user.email,
              };
              if (hadRemoteChanges) {
                suppressAutoSaveRef.current = true;
                setState(stateToSave);
                pushToast({
                  type: 'info',
                  title: 'Cambios combinados automáticamente con Drive',
                  detail: parsedRemote.updatedBy
                    ? `Se integraron cambios recientes de ${parsedRemote.updatedBy} sin sobrescribir.`
                    : 'Se integraron cambios recientes del otro dispositivo.',
                });
              }
            }

            // Anti-wipe circuit breaker: never allow auto-save to wipe all remote sales unless explicitly deleted
            const localDeletedSales = new Set(stateToSave.deletedIds?.sales ?? []);
            const survivingRemoteSales = (parsedRemote.sales ?? []).filter(
              (s) => !localDeletedSales.has(s.id)
            );
            if (survivingRemoteSales.length > 0 && stateToSave.sales.length === 0) {
              const recovered = mergeAppStates(stateToSave, parsedRemote).merged;
              suppressAutoSaveRef.current = true;
              setState(recovered);
              if (remote.modifiedTime) lastRemoteModifiedRef.current = remote.modifiedTime;
              setDriveAutoSyncStatus('synced');
              pushToast({
                type: 'warning',
                title: 'Protección anti-borrado activada',
                detail: `Se evitó sobrescribir ${survivingRemoteSales.length} venta(s) de Drive y se restauraron localmente.`,
              });
              return;
            }
          }
        }

        const uploadedFile = await saveAppStateToDrive(
          googleSession.accessToken,
          googleSession.respaldosFolderId!,
          stateToSave
        );
        if (uploadedFile.modifiedTime) {
          lastRemoteModifiedRef.current = uploadedFile.modifiedTime;
        }
        lastSavedSignatureRef.current = JSON.stringify({
          boxes: stateToSave.boxes,
          products: stateToSave.products,
          sales: stateToSave.sales,
          clients: stateToSave.clients ?? [],
          deletedIds: stateToSave.deletedIds,
          paymentQrs: stateToSave.cloudConfig.paymentQrs ?? [],
        });
        setDriveAutoSyncStatus('synced');
      } catch (err) {
        console.error('Auto-guardado en Drive falló:', err);
        setDriveAutoSyncStatus('error');
      }
    };

    setDriveAutoSyncStatus('saving');
    flushDriveNowRef.current = performDriveUpload;
    const timer = window.setTimeout(performDriveUpload, 800);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    googleSession,
    initialDriveSyncReady,
    pushToast,
    state.boxes,
    state.clients,
    state.cloudConfig.autoSyncDrive,
    state.cloudConfig.paymentQrs,
    state.deletedIds,
    state.products,
    state.sales,
  ]);

  const saveBox = useCallback(
    (box: Box) => {
      const stamped: Box = { ...box, updatedAt: new Date().toISOString() };
      setState((prev) => {
        const exists = prev.boxes.some((b) => b.id === stamped.id);
        const nextBoxes = exists
          ? prev.boxes.map((b) => (b.id === stamped.id ? stamped : b))
          : [...prev.boxes, stamped];
        return { ...prev, boxes: nextBoxes, updatedAt: stamped.updatedAt };
      });
      pushToast({
        type: 'success',
        title: `Lote ${box.codigo} guardado`,
        detail: `Costo base: ${formatBsCompact(box.costoPagadoBs)}`,
      });
    },
    [pushToast]
  );

  const deleteBox = useCallback(
    (boxId: string) => {
      setState((prev) => {
        const target = prev.boxes.find((b) => b.id === boxId);
        const removedProductIds = new Set(
          prev.products.filter((p) => p.boxId === boxId).map((p) => p.id)
        );
        const nextSales = prev.sales
          .filter((s) => !(s.items.length === 0 && s.boxId === boxId))
          .map((s) => ({
            ...s,
            items: s.items.filter((i) => !removedProductIds.has(i.productId)),
          }))
          .filter((s) => s.tipoVenta === 'lote_libre' || s.items.length > 0)
          .map(recalculateSale);

        if (target) {
          pushToast({
            type: 'info',
            title: `Caja ${target.codigo} eliminada`,
          });
        }
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          boxes: prev.boxes.filter((b) => b.id !== boxId),
          products: prev.products.filter((p) => p.boxId !== boxId),
          sales: nextSales,
          deletedIds: {
            boxes: Array.from(new Set([...(prev.deletedIds?.boxes ?? []), boxId])),
            products: Array.from(
              new Set([...(prev.deletedIds?.products ?? []), ...Array.from(removedProductIds)])
            ),
            sales: prev.deletedIds?.sales ?? [],
            payments: prev.deletedIds?.payments ?? [],
            clients: prev.deletedIds?.clients ?? [],
          },
        };
      });
      setSelectedBoxIdState((curr) => {
        const next = curr === boxId ? 'ALL' : curr;
        saveLastWorkspaceMemory({ selectedBoxId: next });
        return next;
      });
    },
    [pushToast]
  );

  const saveProduct = useCallback(
    (rawProduct: Product) => {
      setState((prev) => {
        const linkedSale = rawProduct.ventaId
          ? prev.sales.find((s) => s.id === rawProduct.ventaId)
          : undefined;
        const nowIso = new Date().toISOString();
        const { product: rawEnforced, autoFixedReason } = enforceProductBusinessRules(
          { ...rawProduct, updatedAt: nowIso },
          linkedSale
        );
        const product: Product =
          rawEnforced.estado === 'Disponible'
            ? { ...rawEnforced, compradorNombre: undefined, compradorTelefono: undefined }
            : rawEnforced;

        const exists = prev.products.some((p) => p.id === product.id);
        const nextProducts = exists
          ? prev.products.map((p) => (p.id === product.id ? product : p))
          : [product, ...prev.products];

        const nextAuditLogs: AuditEntry[] = autoFixedReason
          ? [
              {
                id: createId('aud'),
                timestamp: nowIso,
                tipo: 'correccion_estado' as const,
                mensaje: autoFixedReason,
              },
              ...prev.auditLogs,
            ].slice(0, 60)
          : prev.auditLogs;

        if (autoFixedReason) {
          pushToast({
            type: 'warning',
            title: 'Estado corregido automáticamente',
            detail: autoFixedReason,
          });
        }

        return {
          ...prev,
          updatedAt: nowIso,
          products: nextProducts,
          auditLogs: nextAuditLogs,
        };
      });
    },
    [pushToast]
  );

  const applyBulkDiscount = useCallback(
    (productIds: string[], discountPercent: number) => {
      if (productIds.length === 0) return;
      const idSet = new Set(productIds);
      const factor = Math.max(0.1, 1 - discountPercent / 100);
      const nowIso = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        products: prev.products.map((p) => {
          if (!idSet.has(p.id) || p.estado !== 'Disponible') return p;
          const nextFinal = Math.max(5, Math.round(p.precioFinal * factor));
          return {
            ...p,
            precioFinal: nextFinal,
            updatedAt: nowIso,
          };
        }),
      }));
      pushToast({
        type: 'success',
        title: `Descuento -${discountPercent}% aplicado a ${productIds.length} ítems`,
        detail: 'Precios finales actualizados para acelerar la liquidación.',
      });
    },
    [pushToast]
  );

  const deleteProduct = useCallback(
    (productId: string) => {
      setState((prev) => {
        const prod = prev.products.find((p) => p.id === productId);
        if (prod?.ventaId) {
          pushToast({
            type: 'warning',
            title: 'Ítem vinculado a una venta',
            detail: `Primero elimina o edita la venta ${prod.ventaId} para quitar este ítem.`,
          });
          return prev;
        }
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          products: prev.products.filter((p) => p.id !== productId),
          deletedIds: {
            boxes: prev.deletedIds?.boxes ?? [],
            products: Array.from(new Set([...(prev.deletedIds?.products ?? []), productId])),
            sales: prev.deletedIds?.sales ?? [],
            payments: prev.deletedIds?.payments ?? [],
            clients: prev.deletedIds?.clients ?? [],
          },
        };
      });
    },
    [pushToast]
  );

  const moveProductsToBox = useCallback(
    async (
      productIds: string[],
      targetBoxId: string,
      options?: { explicitCodeByProductId?: Record<string, string> }
    ): Promise<number> => {
      const currentState = stateRef.current;
      const targetBox = currentState.boxes.find((b) => b.id === targetBoxId);
      if (!targetBox) return 0;

      const idSet = new Set(productIds);
      const productsToMove = currentState.products.filter(
        (p) => idSet.has(p.id) && p.boxId !== targetBoxId
      );
      if (productsToMove.length === 0) return 0;

      const targetExistingProducts = currentState.products.filter(
        (p) => p.boxId === targetBoxId
      );

      // Detect standard code prefix for destination box (e.g. C01, C02, C03, C04)
      let prefix = '';
      for (const ep of targetExistingProducts) {
        const m = ep.codigo.trim().match(/^([A-Z]+\d+)-/i);
        if (m) {
          prefix = m[1].toUpperCase();
          break;
        }
      }
      if (!prefix) {
        const bm = targetBox.codigo.trim().match(/^CAJA-(\d{1,2})/i);
        prefix = bm
          ? `C${bm[1].padStart(2, '0')}`
          : targetBox.codigo
              .replace(/^CAJA-/i, 'C')
              .replace(/[^A-Z0-9]/gi, '')
              .slice(0, 4)
              .toUpperCase() || 'C01';
      }

      const usedCodes = new Set(
        targetExistingProducts.map((p) => p.codigo.trim().toUpperCase())
      );
      let maxSeq = 0;
      const prefixRe = new RegExp(`^${prefix}-(\\d+)$`, 'i');
      for (const ep of targetExistingProducts) {
        const m = ep.codigo.trim().match(prefixRe);
        if (m) {
          maxSeq = Math.max(maxSeq, parseInt(m[1], 10));
        }
      }

      const nowIso = new Date().toISOString();
      const moveUpdates = new Map<
        string,
        {
          oldCode: string;
          nextCode: string;
          nextFotoKey?: string;
          nextFotoNombre?: string;
        }
      >();
      const oldPhotoKeysToMaybeDelete: string[] = [];
      const currentPhotos = photosRef.current;

      for (const prod of productsToMove) {
        const explicit = options?.explicitCodeByProductId?.[prod.id]?.trim().toUpperCase();
        let nextCode = '';
        if (explicit && !usedCodes.has(explicit)) {
          nextCode = explicit;
          const m = explicit.match(prefixRe);
          if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10));
        } else {
          do {
            maxSeq += 1;
            nextCode = `${prefix}-${String(maxSeq).padStart(3, '0')}`;
          } while (usedCodes.has(nextCode.toUpperCase()));
        }
        usedCodes.add(nextCode.toUpperCase());

        let nextFotoKey = prod.fotoKey;
        let nextFotoNombre = prod.fotoNombre;

        if (prod.fotoKey && currentPhotos.has(prod.fotoKey)) {
          const oldRec = currentPhotos.get(prod.fotoKey)!;
          const canonicalKey = buildCanonicalPhotoKey(targetBox.codigo, nextCode);
          const extMatch = (oldRec.fileName || '').match(/\.(webp|jpe?g|png)$/i);
          const ext = extMatch ? extMatch[1].toLowerCase() : 'webp';
          const newFileName = `${nextCode}.${ext}`;

          await photoStorage.savePhoto({
            ...oldRec,
            key: canonicalKey,
            boxCode: targetBox.codigo,
            productCode: nextCode,
            fileName: newFileName,
            updatedAt: nowIso,
          });

          if (oldRec.key !== canonicalKey) {
            oldPhotoKeysToMaybeDelete.push(oldRec.key);
          }
          nextFotoKey = canonicalKey;
          nextFotoNombre = newFileName;
        }

        moveUpdates.set(prod.id, {
          oldCode: prod.codigo,
          nextCode,
          nextFotoKey,
          nextFotoNombre,
        });
      }

      // Delete old photo keys only if no remaining unmoved product references them
      const movedIdSet = new Set(moveUpdates.keys());
      const remainingPhotoKeys = new Set(
        currentState.products
          .filter((p) => !movedIdSet.has(p.id) && p.fotoKey)
          .map((p) => p.fotoKey!)
      );
      for (const oldKey of oldPhotoKeysToMaybeDelete) {
        if (!remainingPhotoKeys.has(oldKey)) {
          try {
            await photoStorage.deletePhoto(oldKey);
          } catch {
            // non-fatal cleanup error
          }
        }
      }

      // Atomically update products AND any linked sale item references
      setState((prev) => {
        const nextProducts = prev.products.map((p) => {
          const upd = moveUpdates.get(p.id);
          if (!upd) return p;
          return {
            ...p,
            boxId: targetBox.id,
            codigo: upd.nextCode,
            fotoKey: upd.nextFotoKey,
            fotoNombre: upd.nextFotoNombre,
            updatedAt: nowIso,
          };
        });

        const nextSales = prev.sales.map((s) => {
          let changed = false;
          const nextItems = s.items.map((it) => {
            const upd = moveUpdates.get(it.productId);
            if (!upd) return it;
            changed = true;
            return {
              ...it,
              boxId: targetBox.id,
              codigo: upd.nextCode,
            };
          });
          return changed ? { ...s, items: nextItems, updatedAt: nowIso } : s;
        });

        return {
          ...prev,
          updatedAt: nowIso,
          products: nextProducts,
          sales: nextSales,
        };
      });

      const refreshedPhotos = await photoStorage.getAllPhotos();
      setPhotos(refreshedPhotos);

      if (productsToMove.length === 1) {
        const single = productsToMove[0];
        const info = moveUpdates.get(single.id)!;
        pushToast({
          type: 'success',
          title: `Producto mudado a ${targetBox.codigo}`,
          detail: `${info.oldCode} → ${info.nextCode} (foto y costos actualizados).`,
        });
      } else {
        pushToast({
          type: 'success',
          title: `${productsToMove.length} productos mudados a ${targetBox.codigo}`,
          detail: 'Códigos, fotos y costos prorrateados actualizados automáticamente.',
        });
      }

      return productsToMove.length;
    },
    [pushToast]
  );

  const getDefaultCollectorName = useCallback((): string => {
    if (googleSession?.user?.name) {
      return googleSession.user.name.split(' ')[0];
    }
    if (googleSession?.user?.email) {
      return googleSession.user.email.split('@')[0];
    }
    if (stateRef.current.cloudConfig.activeCollectorName?.trim()) {
      return stateRef.current.cloudConfig.activeCollectorName.trim();
    }
    return 'Principal';
  }, [googleSession]);

  const savePaymentQr = useCallback(
    async (slotId: string, label: string, file: File) => {
      const stats = await compressImageBlob(file, {
        maxDimension: 900,
        quality: 0.9,
        preferWebP: false, // Keep sharp JPEG for QR bank scanners
      });
      const key = buildCanonicalPhotoKey('QR_COBRO', slotId);
      const record: StoredPhotoRecord = {
        key,
        boxCode: 'QR_COBRO',
        productCode: slotId,
        fileName: `${slotId}.jpg`,
        dataUrl: stats.dataUrl,
        sizeBytes: stats.compressedSizeBytes,
        width: stats.width,
        height: stats.height,
        updatedAt: new Date().toISOString(),
      };
      await photoStorage.savePhoto(record);
      setPhotos((prev) => {
        const next = new Map(prev);
        next.set(key, record);
        return next;
      });
      if (
        googleSession?.fotosFolderId &&
        Date.now() < googleSession.expiresAt
      ) {
        uploadSinglePhotoToDrive(googleSession.accessToken, googleSession.fotosFolderId, record).catch(
          () => {}
        );
      }
      setState((prev) => {
        const existing = prev.cloudConfig.paymentQrs ?? [];
        const nextQrs = existing.some((q) => q.id === slotId)
          ? existing.map((q) => (q.id === slotId ? { id: slotId, label: label.trim() || 'QR Cobro', photoKey: key } : q))
          : [...existing, { id: slotId, label: label.trim() || 'QR Cobro', photoKey: key }];
        return {
          ...prev,
          cloudConfig: { ...prev.cloudConfig, paymentQrs: nextQrs },
        };
      });
      pushToast({
        type: 'success',
        title: `QR de cobro "${label || slotId}" guardado`,
        detail: 'Listo para compartir por WhatsApp en 1 toque.',
      });
    },
    [googleSession, pushToast]
  );

  const savePaymentReceiptPhoto = useCallback(
    async (saleId: string, paymentCode: string, file: File) => {
      const stats = await compressImageBlob(file, {
        maxDimension: 1000,
        quality: 0.8,
        preferWebP: true,
      });
      const safeCode = `${saleId}_${paymentCode}`.replace(/[^a-zA-Z0-9_-]/g, '');
      const key = buildCanonicalPhotoKey('COMPROBANTES', safeCode);
      const record: StoredPhotoRecord = {
        key,
        boxCode: 'COMPROBANTES',
        productCode: safeCode,
        fileName: `${safeCode}.webp`,
        dataUrl: stats.dataUrl,
        sizeBytes: stats.compressedSizeBytes,
        width: stats.width,
        height: stats.height,
        updatedAt: new Date().toISOString(),
      };
      await photoStorage.savePhoto(record);
      setPhotos((prev) => {
        const next = new Map(prev);
        next.set(key, record);
        return next;
      });
      if (googleSession?.fotosFolderId && Date.now() < googleSession.expiresAt) {
        uploadSinglePhotoToDrive(
          googleSession.accessToken,
          googleSession.fotosFolderId,
          record
        ).catch(() => {});
      }
      return { photoKey: key, dataUrl: stats.dataUrl };
    },
    [googleSession]
  );

  const deletePaymentQr = useCallback(async (slotId: string) => {
    const key = buildCanonicalPhotoKey('QR_COBRO', slotId);
    await photoStorage.deletePhoto(key);
    setPhotos((prev) => {
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
    setState((prev) => ({
      ...prev,
      cloudConfig: {
        ...prev.cloudConfig,
        paymentQrs: (prev.cloudConfig.paymentQrs ?? []).filter((q) => q.id !== slotId),
      },
    }));
  }, []);

  const uploadProductPhoto = useCallback(
    async (boxCode: string, productCode: string, file: File) => {
      const stats = await compressImageBlob(file, {
        maxDimension: state.cloudConfig.maxImageDimensionPx || 800,
        quality: state.cloudConfig.imageQuality || 0.78,
      });
      const key = buildCanonicalPhotoKey(boxCode, productCode);
      const record: StoredPhotoRecord = {
        key,
        boxCode,
        productCode,
        fileName: `${productCode}.webp`,
        dataUrl: stats.dataUrl,
        sizeBytes: stats.compressedSizeBytes,
        width: stats.width,
        height: stats.height,
        updatedAt: new Date().toISOString(),
      };
      await photoStorage.savePhoto(record);
      setPhotos((prev) => {
        const next = new Map(prev);
        next.set(key, record);
        return next;
      });
      // If connected to Google Drive with auto-sync, upload photo immediately in background
      if (
        googleSession?.fotosFolderId &&
        stateRef.current.cloudConfig.autoSyncDrive &&
        Date.now() < googleSession.expiresAt
      ) {
        uploadSinglePhotoToDrive(
          googleSession.accessToken,
          googleSession.fotosFolderId,
          record
        ).catch((err) => console.warn('No se pudo subir foto en segundo plano a Drive:', err));
      }
      pushToast({
        type: 'success',
        title: `Foto optimizada (${stats.savingsPercent}% menos peso)`,
        detail: googleSession?.fotosFolderId
          ? `Guardada localmente y subida a Drive (${key}.webp)`
          : `Guardada como ${key}.webp (${Math.round(stats.compressedSizeBytes / 1024)} KB)`,
      });
      return { record, stats };
    },
    [googleSession, pushToast, state.cloudConfig.imageQuality, state.cloudConfig.maxImageDimensionPx]
  );

  const removeProductPhoto = useCallback(async (productId: string) => {
    setState((prev) => {
      const target = prev.products.find((p) => p.id === productId);
      if (target?.fotoKey) {
        photoStorage.deletePhoto(target.fotoKey).catch(() => {});
        setPhotos((pMap) => {
          const next = new Map(pMap);
          next.delete(target.fotoKey!);
          return next;
        });
      }
      return {
        ...prev,
        products: prev.products.map((p) =>
          p.id === productId ? { ...p, fotoKey: undefined, fotoNombre: undefined } : p
        ),
      };
    });
  }, []);

  const createSale = useCallback(
    (payload: {
      tipoVenta?: SaleType;
      loteNombre?: string;
      boxId?: string | null;
      loteDescripcion?: string;
      loteCantidadAprox?: number;
      fecha: string;
      fechaProximoPago?: string;
      cliente: string;
      telefono: string;
      items: Array<{
        productId: string;
        boxId: string;
        codigo: string;
        nombre: string;
        cantidad: number;
        precioLista: number;
        precioAcordado?: number;
      }>;
      totalVenta: number;
      entregado: boolean;
      abonoInicial?: {
        montoBs: number;
        metodo: PaymentMethod;
        nota: string;
        fecha?: string;
        cobradoPor?: string;
      };
      notas: string;
    }): Sale => {
      const nowIso = new Date().toISOString();
      const isLoteLibre = payload.tipoVenta === 'lote_libre' || payload.items.length === 0;
      const collector = payload.abonoInicial?.cobradoPor?.trim() || getDefaultCollectorName();

      const abonos: PaymentRecord[] =
        payload.abonoInicial && payload.abonoInicial.montoBs > 0
          ? [
              {
                id: createId('abn'),
                fecha: payload.abonoInicial.fecha || payload.fecha,
                montoBs: round2(payload.abonoInicial.montoBs),
                metodo: payload.abonoInicial.metodo,
                nota: payload.abonoInicial.nota || 'Pago #1 (Inicial)',
                cobradoPor: collector,
              },
            ]
          : [];

      const prefix = isLoteLibre ? 'LOT' : 'VTA';
      // Compute strictly monotonic sale ID that NEVER collides with existing OR previously deleted sales!
      const allKnownSaleIds = [
        ...stateRef.current.sales.map((s) => s.id),
        ...(stateRef.current.deletedIds?.sales ?? []),
      ];
      let maxNum = 0;
      for (const sid of allKnownSaleIds) {
        const m = sid.match(/(\d+)$/);
        if (m) {
          const n = parseInt(m[1], 10);
          if (Number.isFinite(n) && n > maxNum) maxNum = n;
        }
      }
      const existingSet = new Set(allKnownSaleIds);
      let nextNum = maxNum + 1;
      let saleId = `${prefix}-${String(nextNum).padStart(4, '0')}`;
      while (existingSet.has(saleId)) {
        nextNum++;
        saleId = `${prefix}-${String(nextNum).padStart(4, '0')}`;
      }

      // Handle partial pack sales (Cant. > 1 where user sells fewer units than total stock)
      let splitProductsToAdd: Product[] = [];
      const qtyReductions = new Map<string, number>();

      const resolvedInputItems = isLoteLibre
        ? []
        : payload.items.map((it) => {
            const orig = stateRef.current.products.find((p) => p.id === it.productId);
            if (orig && orig.cantidad > 1 && it.cantidad > 0 && it.cantidad < orig.cantidad) {
              const splitId = createId('prod');
              const splitCode = `${orig.codigo}-U${it.cantidad}`;
              qtyReductions.set(orig.id, orig.cantidad - it.cantidad);
              splitProductsToAdd.push({
                ...orig,
                id: splitId,
                codigo: splitCode,
                cantidad: it.cantidad,
                ventaId: saleId,
                updatedAt: nowIso,
              });
              return {
                ...it,
                productId: splitId,
                codigo: splitCode,
              };
            }
            return it;
          });

      // Preserve each item's exact sold price (never auto-prorate multi-item combos)
      const allocatedItems: SaleItem[] = isLoteLibre
        ? []
        : resolvedInputItems.length === 1 && payload.totalVenta > 0
          ? [
              {
                ...resolvedInputItems[0],
                precioAcordado: round2(payload.totalVenta),
              },
            ]
          : resolvedInputItems.map((i) => ({
              ...i,
              precioAcordado: round2(i.precioAcordado ?? i.precioLista),
            }));

      const newSale = recalculateSale({
        id: saleId,
        loteNombre: payload.loteNombre?.trim() || undefined,
        tipoVenta: isLoteLibre ? 'lote_libre' : 'articulos',
        boxId: isLoteLibre ? payload.boxId ?? null : allocatedItems[0]?.boxId ?? null,
        loteDescripcion: isLoteLibre
          ? payload.loteDescripcion?.trim() || 'Lote surtido para cliente'
          : undefined,
        loteCantidadAprox:
          isLoteLibre && payload.loteCantidadAprox ? Math.max(1, payload.loteCantidadAprox) : undefined,
        fecha: payload.fecha,
        fechaProximoPago: payload.fechaProximoPago?.trim() || undefined,
        cliente: payload.cliente.trim() || 'Cliente sin nombre',
        telefono: payload.telefono.trim(),
        items: allocatedItems,
        totalVenta: round2(payload.totalVenta),
        totalPagado: 0,
        saldoPendiente: round2(payload.totalVenta),
        entregado: payload.entregado,
        estadoPago: 'Sin Abonos',
        abonos,
        notas: payload.notas.trim(),
        updatedAt: nowIso,
      });

      setState((prev) => {
        const updatedBaseProducts = prev.products.map((p) => {
          if (qtyReductions.has(p.id)) {
            return {
              ...p,
              cantidad: qtyReductions.get(p.id)!,
              estado: 'Disponible' as const,
              ventaId: null,
              updatedAt: nowIso,
            };
          }
          if (allocatedItems.some((ai) => ai.productId === p.id)) {
            return { ...p, updatedAt: nowIso };
          }
          return p;
        });

        const synced = syncProductsAndSales(
          [...splitProductsToAdd, ...updatedBaseProducts],
          [newSale, ...prev.sales]
        );
        // Auto-register buyer into persistent clients directory without overwriting existing clients
        const prevClients = prev.clients ?? [];
        const buyerLower = newSale.cliente.trim().toLowerCase();
        const hasBuyer =
          !buyerLower ||
          prevClients.some((c) => c.nombre.trim().toLowerCase() === buyerLower);
        const nextClients = hasBuyer
          ? prevClients
          : [
              {
                id: createId('cli'),
                nombre: newSale.cliente.trim(),
                telefono: newSale.telefono.trim(),
                updatedAt: nowIso,
              },
              ...prevClients,
            ];
        return {
          ...prev,
          updatedAt: nowIso,
          products: synced.products,
          sales: synced.sales,
          clients: nextClients,
        };
      });

      pushToast({
        type: 'success',
        title: isLoteLibre
          ? `Lote ${newSale.id} registrado para ${newSale.cliente}`
          : splitProductsToAdd.length > 0
            ? `Venta ${newSale.id} registrada (stock descontado automáticamente)`
            : `Venta ${newSale.id} registrada (${allocatedItems.length} ítem${allocatedItems.length > 1 ? 's' : ''})`,
        detail: `Total: ${formatBsCompact(newSale.totalVenta)} • Pagado: ${formatBsCompact(newSale.totalPagado)} • Saldo: ${formatBsCompact(newSale.saldoPendiente)}`,
      });

      return newSale;
    },
    [getDefaultCollectorName, pushToast]
  );

  const updateSale = useCallback(
    (
      saleId: string,
      payload: {
        tipoVenta?: SaleType;
        loteNombre?: string;
        boxId?: string | null;
        loteDescripcion?: string;
        loteCantidadAprox?: number;
        fecha: string;
        fechaProximoPago?: string;
        cliente: string;
        telefono: string;
        items: Array<{
          productId: string;
          boxId: string;
          codigo: string;
          nombre: string;
          cantidad: number;
          precioLista: number;
          precioAcordado?: number;
        }>;
        totalVenta: number;
        entregado: boolean;
        abonos: PaymentRecord[];
        notas: string;
      }
    ) => {
      setState((prev) => {
        const existingSale = prev.sales.find((s) => s.id === saleId);
        if (!existingSale) return prev;

        const isLoteLibre =
          (payload.tipoVenta ?? existingSale.tipoVenta) === 'lote_libre' ||
          (payload.items.length === 0 && existingSale.tipoVenta === 'lote_libre');

        const prevItemPriceById = new Map(
          existingSale.items.map((it) => [it.productId, it.precioAcordado])
        );
        // Never auto-prorate/overwrite user-entered sold prices when editing a sale
        const allocatedItems: SaleItem[] = isLoteLibre
          ? []
          : payload.items.length === 1
            ? [
                {
                  ...payload.items[0],
                  precioAcordado: round2(payload.totalVenta),
                },
              ]
            : payload.items.map((it) => ({
                ...it,
                precioAcordado: round2(
                  typeof it.precioAcordado === 'number'
                    ? it.precioAcordado
                    : (prevItemPriceById.get(it.productId) ?? it.precioLista)
                ),
              }));
        const sanitizedAbonos = payload.abonos
          .filter((a) => Number(a.montoBs) > 0)
          .map((a) => ({
            ...a,
            montoBs: round2(Number(a.montoBs)),
          }));

        const nowIso = new Date().toISOString();
        const updatedSale = recalculateSale({
          ...existingSale,
          loteNombre:
            payload.loteNombre !== undefined
              ? payload.loteNombre.trim() || undefined
              : existingSale.loteNombre,
          tipoVenta: isLoteLibre ? 'lote_libre' : 'articulos',
          boxId: isLoteLibre ? (payload.boxId ?? existingSale.boxId ?? null) : (allocatedItems[0]?.boxId ?? null),
          loteDescripcion: isLoteLibre
            ? payload.loteDescripcion?.trim() || existingSale.loteDescripcion || 'Lote para cliente'
            : undefined,
          loteCantidadAprox: isLoteLibre ? payload.loteCantidadAprox : undefined,
          fecha: payload.fecha,
          fechaProximoPago: payload.fechaProximoPago?.trim() || undefined,
          cliente: payload.cliente.trim() || 'Cliente sin nombre',
          telefono: payload.telefono.trim(),
          items: allocatedItems,
          totalVenta: round2(payload.totalVenta),
          entregado: payload.entregado,
          abonos: sanitizedAbonos,
          notas: payload.notas.trim(),
          updatedAt: nowIso,
        });

        const newItemIds = new Set(allocatedItems.map((i) => i.productId));
        const removedItemIds = new Set(
          existingSale.items
            .map((i) => i.productId)
            .filter((pid) => !newItemIds.has(pid))
        );

        const releasedProducts = prev.products.map((p) =>
          removedItemIds.has(p.id)
            ? {
                ...p,
                ventaId: null,
                estado: 'Disponible' as const,
                precioVendidoReal: 0,
                compradorNombre: undefined,
                compradorTelefono: undefined,
                updatedAt: nowIso,
              }
            : newItemIds.has(p.id)
              ? { ...p, updatedAt: nowIso }
              : p
        );

        const removedPaymentIds = existingSale.abonos
          .map((a) => a.id)
          .filter((aid) => !sanitizedAbonos.some((sa) => sa.id === aid));

        const nextSales = prev.sales.map((s) => (s.id === saleId ? updatedSale : s));
        const synced = syncProductsAndSales(releasedProducts, nextSales);

        pushToast({
          type: 'success',
          title: `${isLoteLibre ? 'Lote' : 'Venta'} ${saleId} actualizado`,
          detail: `Total: ${formatBsCompact(updatedSale.totalVenta)} • Pagado: ${formatBsCompact(updatedSale.totalPagado)} • Saldo: ${formatBsCompact(updatedSale.saldoPendiente)}`,
        });

        return {
          ...prev,
          updatedAt: nowIso,
          products: synced.products,
          sales: synced.sales,
          deletedIds:
            removedPaymentIds.length > 0
              ? {
                  boxes: prev.deletedIds?.boxes ?? [],
                  products: prev.deletedIds?.products ?? [],
                  sales: prev.deletedIds?.sales ?? [],
                  payments: Array.from(
                    new Set([...(prev.deletedIds?.payments ?? []), ...removedPaymentIds])
                  ),
                }
              : prev.deletedIds,
        };
      });
    },
    [pushToast]
  );

  const addPaymentToSale = useCallback(
    (saleId: string, payment: Omit<PaymentRecord, 'id'>, nextFechaProximoPago?: string) => {
      setState((prev) => {
        const nextSales = prev.sales.map((s) => {
          if (s.id !== saleId) return s;
          const record: PaymentRecord = {
            ...payment,
            id: createId('abn'),
            montoBs: round2(Math.max(0, payment.montoBs)),
            cobradoPor: payment.cobradoPor?.trim() || getDefaultCollectorName(),
          };
          const updated = recalculateSale({
            ...s,
            abonos: [...s.abonos, record],
            updatedAt: new Date().toISOString(),
            fechaProximoPago:
              nextFechaProximoPago !== undefined
                ? nextFechaProximoPago.trim() || undefined
                : s.fechaProximoPago,
          });
          if (updated.estadoPago === 'Pagado 100%') {
            updated.fechaProximoPago = undefined;
          }
          return updated;
        });

        const synced = syncProductsAndSales(prev.products, nextSales);
        const updatedSale = synced.sales.find((s) => s.id === saleId);
        if (updatedSale) {
          pushToast({
            type: 'success',
            title: `Pago #${updatedSale.abonos.length} registrado en ${saleId} (${formatBsCompact(payment.montoBs)})`,
            detail:
              updatedSale.estadoPago === 'Pagado 100%'
                ? '¡Liquidado al 100%! Todos los ítems pasaron a "Vendido (100% pagado)".'
                : `Nuevo saldo pendiente: ${formatBsCompact(updatedSale.saldoPendiente)}`,
          });
        }
        return {
          ...prev,
          products: synced.products,
          sales: synced.sales,
        };
      });
    },
    [pushToast]
  );

  const updatePaymentInSale = useCallback(
    (saleId: string, paymentId: string, payment: Omit<PaymentRecord, 'id'>) => {
      setState((prev) => {
        const nextSales = prev.sales.map((s) => {
          if (s.id !== saleId) return s;
          const nextAbonos = s.abonos.map((a) =>
            a.id === paymentId
              ? {
                  ...a,
                  fecha: payment.fecha || a.fecha,
                  horaPago: payment.horaPago !== undefined ? payment.horaPago.trim() || undefined : a.horaPago,
                  montoBs: round2(Math.max(0, Number(payment.montoBs) || 0)),
                  metodo: payment.metodo,
                  nota: payment.nota.trim(),
                  cobradoPor: payment.cobradoPor?.trim() || a.cobradoPor || getDefaultCollectorName(),
                  pagadorNombre:
                    payment.pagadorNombre !== undefined
                      ? payment.pagadorNombre.trim() || undefined
                      : a.pagadorNombre,
                  esPagoTercero:
                    payment.esPagoTercero !== undefined ? payment.esPagoTercero : a.esPagoTercero,
                  bancoOrigen:
                    payment.bancoOrigen !== undefined
                      ? payment.bancoOrigen.trim() || undefined
                      : a.bancoOrigen,
                  referenciaBancaria:
                    payment.referenciaBancaria !== undefined
                      ? payment.referenciaBancaria.trim() || undefined
                      : a.referenciaBancaria,
                  comprobantePhotoKey:
                    payment.comprobantePhotoKey !== undefined
                      ? payment.comprobantePhotoKey || undefined
                      : a.comprobantePhotoKey,
                }
              : a
          );
          const updated = recalculateSale({
            ...s,
            abonos: nextAbonos,
            updatedAt: new Date().toISOString(),
          });
          if (updated.estadoPago === 'Pagado 100%') {
            updated.fechaProximoPago = undefined;
          }
          return updated;
        });

        const synced = syncProductsAndSales(prev.products, nextSales);
        const updatedSale = synced.sales.find((s) => s.id === saleId);
        if (updatedSale) {
          pushToast({
            type: 'success',
            title: `Pago actualizado en ${saleId}`,
            detail: `Pagado: ${formatBsCompact(updatedSale.totalPagado)} • Saldo: ${formatBsCompact(updatedSale.saldoPendiente)}`,
          });
        }
        return {
          ...prev,
          products: synced.products,
          sales: synced.sales,
        };
      });
    },
    [pushToast]
  );

  const deletePaymentFromSale = useCallback(
    (saleId: string, paymentId: string) => {
      const nowIso = new Date().toISOString();
      setState((prev) => {
        const nextSales = prev.sales.map((s) => {
          if (s.id !== saleId) return s;
          return recalculateSale({
            ...s,
            abonos: s.abonos.filter((a) => a.id !== paymentId),
            updatedAt: nowIso,
          });
        });
        const synced = syncProductsAndSales(prev.products, nextSales);
        return {
          ...prev,
          updatedAt: nowIso,
          products: synced.products,
          sales: synced.sales,
          deletedIds: {
            boxes: prev.deletedIds?.boxes ?? [],
            products: prev.deletedIds?.products ?? [],
            sales: prev.deletedIds?.sales ?? [],
            payments: Array.from(new Set([...(prev.deletedIds?.payments ?? []), paymentId])),
          },
        };
      });
      pushToast({
        type: 'info',
        title: 'Abono eliminado y estados recalculados',
      });
    },
    [pushToast]
  );

  const toggleSaleDelivered = useCallback(
    (saleId: string, entregado: boolean) => {
      const nowIso = new Date().toISOString();
      setState((prev) => {
        const nextSales = prev.sales.map((s) =>
          s.id === saleId ? { ...s, entregado, updatedAt: nowIso } : s
        );
        const synced = syncProductsAndSales(prev.products, nextSales);
        return {
          ...prev,
          updatedAt: nowIso,
          products: synced.products,
          sales: synced.sales,
        };
      });
      pushToast({
        type: 'info',
        title: entregado
          ? 'Venta marcada como Entregada (estados actualizados)'
          : 'Venta marcada como No Entregada / Reservada',
      });
    },
    [pushToast]
  );

  const saveClient = useCallback(
    (payload: { id?: string; nombre: string; telefono?: string; notas?: string }): ClientRecord => {
      const nowIso = new Date().toISOString();
      const cleanName = payload.nombre.trim();
      const cleanPhone = (payload.telefono ?? '').trim();
      const cleanNotes = (payload.notas ?? '').trim();

      const existingById = payload.id
        ? (stateRef.current.clients ?? []).find((c) => c.id === payload.id)
        : undefined;
      const record: ClientRecord = {
        id: existingById?.id ?? payload.id ?? createId('cli'),
        nombre: cleanName || 'Cliente sin nombre',
        telefono: cleanPhone,
        notas: cleanNotes || undefined,
        updatedAt: nowIso,
      };

      setState((prev) => {
        const list = prev.clients ?? [];
        const exists = list.some((c) => c.id === record.id);
        const nextClients = exists
          ? list.map((c) => (c.id === record.id ? record : c))
          : [record, ...list];
        return {
          ...prev,
          updatedAt: nowIso,
          clients: nextClients,
        };
      });

      pushToast({
        type: 'success',
        title: existingById ? `Cliente "${record.nombre}" actualizado` : `Cliente "${record.nombre}" registrado`,
        detail: cleanPhone ? `WhatsApp: ${cleanPhone}` : undefined,
      });

      return record;
    },
    [pushToast]
  );

  const deleteClient = useCallback(
    (clientId: string) => {
      const nowIso = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        clients: (prev.clients ?? []).filter((c) => c.id !== clientId),
        deletedIds: {
          boxes: prev.deletedIds?.boxes ?? [],
          products: prev.deletedIds?.products ?? [],
          sales: prev.deletedIds?.sales ?? [],
          payments: prev.deletedIds?.payments ?? [],
          clients: Array.from(new Set([...(prev.deletedIds?.clients ?? []), clientId])),
        },
      }));
      pushToast({ type: 'info', title: 'Cliente eliminado del directorio' });
    },
    [pushToast]
  );

  const updateSaleBuyer = useCallback(
    (saleId: string, cliente: string, telefono?: string) => {
      const nowIso = new Date().toISOString();
      const cleanName = cliente.trim() || 'Cliente sin nombre';
      const cleanPhone = (telefono ?? '').trim();
      setState((prev) => {
        const nextSales = prev.sales.map((s) =>
          s.id === saleId
            ? {
                ...s,
                cliente: cleanName,
                telefono: cleanPhone || s.telefono,
                updatedAt: nowIso,
              }
            : s
        );
        const existingClients = prev.clients ?? [];
        const hasClient = existingClients.some(
          (c) => c.nombre.trim().toLowerCase() === cleanName.toLowerCase()
        );
        const nextClients = hasClient
          ? existingClients
          : [
              {
                id: createId('cli'),
                nombre: cleanName,
                telefono: cleanPhone,
                updatedAt: nowIso,
              },
              ...existingClients,
            ];
        return {
          ...prev,
          updatedAt: nowIso,
          sales: nextSales,
          clients: nextClients,
        };
      });
      pushToast({
        type: 'success',
        title: `Comprador actualizado en ${saleId}`,
        detail: `Nuevo cliente: ${cleanName}`,
      });
    },
    [pushToast]
  );

  const unlinkProductFromSale = useCallback(
    (productId: string) => {
      const nowIso = new Date().toISOString();
      setState((prev) => {
        const prod = prev.products.find((p) => p.id === productId);
        const targetSale =
          (prod?.ventaId ? prev.sales.find((s) => s.id === prod.ventaId) : undefined) ??
          prev.sales.find((s) => s.items.some((i) => i.productId === productId));
        if (!prod?.ventaId && !targetSale) return prev;
        const saleId = targetSale?.id ?? prod!.ventaId!;

        const releasedProducts = prev.products.map((p) =>
          p.id === productId
            ? {
                ...p,
                ventaId: null,
                estado: 'Disponible' as const,
                precioVendidoReal: 0,
                compradorNombre: undefined,
                compradorTelefono: undefined,
                updatedAt: nowIso,
              }
            : p
        );

        let nextSales = prev.sales;
        let nextDeletedSales = prev.deletedIds?.sales ?? [];

        if (targetSale) {
          const remainingItems = targetSale.items.filter((i) => i.productId !== productId);
          if (remainingItems.length === 0 && targetSale.tipoVenta !== 'lote_libre') {
            nextSales = prev.sales.filter((s) => s.id !== saleId);
            nextDeletedSales = Array.from(new Set([...nextDeletedSales, saleId]));
          } else {
            const removedItem = targetSale.items.find((i) => i.productId === productId);
            const nextTotal = round2(
              Math.max(0, targetSale.totalVenta - (removedItem?.precioAcordado ?? 0))
            );
            nextSales = prev.sales.map((s) => {
              if (s.id !== saleId) return s;
              const updated = recalculateSale({
                ...s,
                items: remainingItems,
                totalVenta: nextTotal,
                updatedAt: nowIso,
              });
              return updated.estadoPago === 'Pagado 100%'
                ? { ...updated, fechaProximoPago: undefined }
                : updated;
            });
          }
        }

        const synced = syncProductsAndSales(releasedProducts, nextSales);
        return {
          ...prev,
          updatedAt: nowIso,
          products: synced.products,
          sales: synced.sales,
          deletedIds: {
            boxes: prev.deletedIds?.boxes ?? [],
            products: prev.deletedIds?.products ?? [],
            sales: nextDeletedSales,
            payments: prev.deletedIds?.payments ?? [],
            clients: prev.deletedIds?.clients ?? [],
          },
        };
      });
      pushToast({
        type: 'info',
        title: 'Producto quitado de la venta',
        detail: 'Volvió al estado "Disponible" y se actualizó el saldo.',
      });
    },
    [pushToast]
  );

  const saveProductWithSaleSync = useCallback(
    (payload: {
      product: Product;
      compradorNombre?: string;
      compradorTelefono?: string;
      targetSaleId?: string;
      loteNombre?: string;
      moveSingleItemFromCombo?: boolean;
    }): { saleId?: string | null } => {
      const nowIso = new Date().toISOString();
      const todayIso = nowIso.slice(0, 10);
      const collector = getDefaultCollectorName();
      const cleanBuyer = (payload.compradorNombre ?? payload.product.compradorNombre ?? '').trim();
      const cleanPhone = (payload.compradorTelefono ?? payload.product.compradorTelefono ?? '').trim();
      // Business Rule #2: if Precio Vendido Real > 0 and estado is "Disponible", normalize immediately
      const normalizedPrecioVendido = Math.max(0, Number(payload.product.precioVendidoReal) || 0);
      const effectiveEstado: ProductStatus =
        normalizedPrecioVendido > 0 && payload.product.estado === 'Disponible'
          ? 'Vendido (100% pagado)'
          : payload.product.estado;
      const rawProd: Product = {
        ...payload.product,
        estado: effectiveEstado,
        precioVendidoReal: round2(normalizedPrecioVendido),
        compradorNombre: effectiveEstado === 'Disponible' ? undefined : cleanBuyer || undefined,
        compradorTelefono: effectiveEstado === 'Disponible' ? undefined : cleanPhone || undefined,
        updatedAt: nowIso,
      };

      const isSaleStatus =
        rawProd.estado === 'Vendido (100% pagado)' ||
        rawProd.estado === 'Entregado (Pago Parcial)' ||
        rawProd.estado === 'Reservado';

      const prevState = stateRef.current;
      const existingSale = rawProd.ventaId
        ? prevState.sales.find((s) => s.id === rawProd.ventaId)
        : undefined;

      // Helper to allocate strictly monotonic VTA-XXXX ID
      const nextMonotonicSaleId = (salesList: Sale[], deletedSales: string[]) => {
        const allIds = [...salesList.map((s) => s.id), ...deletedSales];
        let maxNum = 0;
        for (const sid of allIds) {
          const m = sid.match(/(\d+)$/);
          if (m) {
            const n = parseInt(m[1], 10);
            if (Number.isFinite(n) && n > maxNum) maxNum = n;
          }
        }
        const used = new Set(allIds);
        let n = maxNum + 1;
        let id = `VTA-${String(n).padStart(4, '0')}`;
        while (used.has(id)) {
          n++;
          id = `VTA-${String(n).padStart(4, '0')}`;
        }
        return id;
      };

      let resultingSaleId: string | null = existingSale?.id ?? null;
      let toastTitle = '';
      let toastDetail = '';
      let toastScheduled = false;

      setState((prev) => {
        const currentExistingSale = rawProd.ventaId
          ? prev.sales.find((s) => s.id === rawProd.ventaId)
          : undefined;
        let nextSales = [...prev.sales];
        let nextDeletedSales = [...(prev.deletedIds?.sales ?? [])];

        const prodExists = prev.products.some((p) => p.id === rawProd.id);
        let nextProducts = prodExists
          ? prev.products.map((p) => (p.id === rawProd.id ? rawProd : p))
          : [rawProd, ...prev.products];

        const qty = Math.max(1, rawProd.cantidad);
        const listLineTotal = round2(rawProd.precioFinal * qty);
        const agreedLineTotal = round2(
          rawProd.precioVendidoReal > 0 ? rawProd.precioVendidoReal : listLineTotal
        );

        const buildItemRecord = (): SaleItem => ({
          productId: rawProd.id,
          boxId: rawProd.boxId,
          codigo: rawProd.codigo,
          nombre: rawProd.nombre,
          cantidad: qty,
          precioLista: listLineTotal,
          precioAcordado: agreedLineTotal,
        });

        const buildInitialAbonos = (): PaymentRecord[] => {
          if (rawProd.estado === 'Vendido (100% pagado)' && agreedLineTotal > 0) {
            return [
              {
                id: createId('abn'),
                fecha: todayIso,
                montoBs: agreedLineTotal,
                metodo: 'Efectivo',
                nota: 'Pago #1 (Desde Stock)',
                cobradoPor: collector,
              },
            ];
          }
          if (rawProd.estado === 'Entregado (Pago Parcial)' && (rawProd.montoPagadoParcial ?? 0) > 0) {
            return [
              {
                id: createId('abn'),
                fecha: rawProd.fechaPagoParcial || todayIso,
                montoBs: round2(rawProd.montoPagadoParcial ?? 0),
                metodo: 'QR',
                nota: 'Pago #1 (Desde Stock)',
                cobradoPor: collector,
              },
            ];
          }
          if (rawProd.estado === 'Reservado' && (rawProd.montoSena ?? 0) > 0) {
            return [
              {
                id: createId('abn'),
                fecha: rawProd.fechaSena || todayIso,
                montoBs: round2(rawProd.montoSena ?? 0),
                metodo: 'QR',
                nota: 'Seña de reserva (Desde Stock)',
                cobradoPor: collector,
              },
            ];
          }
          return [];
        };

        // CASE 1: Product is ALREADY linked to an existing VTA-XXXX
        if (currentExistingSale) {
          const buyerChanged =
            Boolean(cleanBuyer) &&
            (cleanBuyer.toLowerCase() !== currentExistingSale.cliente.trim().toLowerCase() ||
              cleanPhone !== currentExistingSale.telefono.trim());

          // Subcase 1a: Move just THIS single item out of a multi-item combo to a new buyer / target sale
          if (
            payload.moveSingleItemFromCombo &&
            currentExistingSale.items.length > 1 &&
            cleanBuyer
          ) {
            const removedItem = currentExistingSale.items.find((i) => i.productId === rawProd.id);
            const remainingItems = currentExistingSale.items.filter(
              (i) => i.productId !== rawProd.id
            );
            const nextOldTotal = round2(
              Math.max(0, currentExistingSale.totalVenta - (removedItem?.precioAcordado ?? 0))
            );
            nextSales = nextSales.map((s) =>
              s.id === currentExistingSale.id
                ? recalculateSale({
                    ...s,
                    items: remainingItems,
                    totalVenta: nextOldTotal,
                    updatedAt: nowIso,
                  })
                : s
            );

            const targetExisting = payload.targetSaleId
              ? nextSales.find((s) => s.id === payload.targetSaleId)
              : undefined;

            if (targetExisting) {
              resultingSaleId = targetExisting.id;
              const appendedItem = buildItemRecord();
              nextSales = nextSales.map((s) =>
                s.id === targetExisting.id
                  ? recalculateSale({
                      ...s,
                      items: [...s.items, appendedItem],
                      totalVenta: round2(s.totalVenta + agreedLineTotal),
                      updatedAt: nowIso,
                    })
                  : s
              );
              nextProducts = nextProducts.map((p) =>
                p.id === rawProd.id ? { ...p, ventaId: targetExisting.id, updatedAt: nowIso } : p
              );
              toastTitle = `Ítem movido a ${targetExisting.loteNombre || targetExisting.id} (${targetExisting.cliente})`;
              toastDetail = `Monto asignado: ${formatBsCompact(agreedLineTotal)}`;
            } else {
              const newId = nextMonotonicSaleId(nextSales, nextDeletedSales);
              resultingSaleId = newId;
              const newSale = recalculateSale({
                id: newId,
                loteNombre: payload.loteNombre?.trim() || undefined,
                tipoVenta: 'articulos',
                boxId: rawProd.boxId,
                fecha: todayIso,
                cliente: cleanBuyer,
                telefono: cleanPhone,
                items: [buildItemRecord()],
                totalVenta: agreedLineTotal,
                totalPagado: 0,
                saldoPendiente: agreedLineTotal,
                entregado: currentExistingSale.entregado,
                estadoPago: 'Sin Abonos',
                abonos:
                  currentExistingSale.estadoPago === 'Pagado 100%'
                    ? [
                        {
                          id: createId('abn'),
                          fecha: todayIso,
                          montoBs: agreedLineTotal,
                          metodo: 'Efectivo',
                          nota: `Reasignado desde ${currentExistingSale.id}`,
                          cobradoPor: collector,
                        },
                      ]
                    : [],
                notas: `Reasignado desde Stock (${currentExistingSale.id})`,
                updatedAt: nowIso,
              });
              nextSales = [newSale, ...nextSales];
              nextProducts = nextProducts.map((p) =>
                p.id === rawProd.id ? { ...p, ventaId: newId, updatedAt: nowIso } : p
              );
              toastTitle = `Nueva venta ${newId} creada para ${cleanBuyer}`;
              toastDetail = `${rawProd.codigo} • Monto final: ${formatBsCompact(agreedLineTotal)}`;
            }
          } else {
            // Subcase 1b: Update existing VTA-XXXX in place (buyer, item name/codigo, and/or exact sold price — never fallback to list price)
            const existingSaleItemPrice = round2(rawProd.precioVendidoReal);
            const updatedItems = currentExistingSale.items.map((it) =>
              it.productId === rawProd.id
                ? {
                    ...it,
                    codigo: rawProd.codigo,
                    nombre: rawProd.nombre,
                    cantidad: qty,
                    precioLista: listLineTotal,
                    precioAcordado: existingSaleItemPrice,
                  }
                : it
            );
            const nextTotal = round2(updatedItems.reduce((acc, it) => acc + it.precioAcordado, 0));
            const updatedSale = recalculateSale({
              ...currentExistingSale,
              cliente: cleanBuyer || currentExistingSale.cliente,
              telefono: cleanPhone || currentExistingSale.telefono,
              items: updatedItems,
              totalVenta: nextTotal,
              updatedAt: nowIso,
            });
            if (updatedSale.estadoPago === 'Pagado 100%') {
              updatedSale.fechaProximoPago = undefined;
            }
            nextSales = nextSales.map((s) => (s.id === currentExistingSale.id ? updatedSale : s));
            resultingSaleId = currentExistingSale.id;
            if (buyerChanged) {
              toastTitle = `Venta ${currentExistingSale.id} actualizada → ${updatedSale.cliente}`;
              toastDetail = `Monto final: ${formatBsCompact(updatedSale.totalVenta)}`;
            } else {
              toastTitle = `Producto y venta ${currentExistingSale.id} actualizados`;
              toastDetail = `Precio vendido: ${formatBsCompact(existingSaleItemPrice)}`;
            }
          }
        }
        // CASE 2: Product is NOT yet linked to any VTA-XXXX, AND user assigned a buyer with a sale status!
        else if (isSaleStatus && cleanBuyer) {
          const targetExisting = payload.targetSaleId
            ? nextSales.find((s) => s.id === payload.targetSaleId)
            : undefined;

          if (targetExisting) {
            resultingSaleId = targetExisting.id;
            const appendedItem = buildItemRecord();
            const initialAbonos = buildInitialAbonos();
            const updatedTarget = recalculateSale({
              ...targetExisting,
              tipoVenta: 'articulos',
              items: [...targetExisting.items, appendedItem],
              totalVenta: round2(targetExisting.totalVenta + agreedLineTotal),
              abonos: [...targetExisting.abonos, ...initialAbonos],
              entregado: targetExisting.entregado || rawProd.estado !== 'Reservado',
              updatedAt: nowIso,
            });
            if (updatedTarget.estadoPago === 'Pagado 100%') {
              updatedTarget.fechaProximoPago = undefined;
            }
            nextSales = nextSales.map((s) => (s.id === targetExisting.id ? updatedTarget : s));
            nextProducts = nextProducts.map((p) =>
              p.id === rawProd.id
                ? {
                    ...p,
                    ventaId: targetExisting.id,
                    precioVendidoReal: agreedLineTotal,
                    updatedAt: nowIso,
                  }
                : p
            );
            toastTitle = `✅ ${rawProd.codigo} sumado a ${targetExisting.loteNombre || targetExisting.id}`;
            toastDetail = `Cliente: ${targetExisting.cliente} • Nuevo total: ${formatBsCompact(updatedTarget.totalVenta)}`;
          } else {
            const newId = nextMonotonicSaleId(nextSales, nextDeletedSales);
            resultingSaleId = newId;
            const initialAbonos = buildInitialAbonos();
            const newSale = recalculateSale({
              id: newId,
              loteNombre: payload.loteNombre?.trim() || undefined,
              tipoVenta: 'articulos',
              boxId: rawProd.boxId,
              fecha:
                rawProd.estado === 'Entregado (Pago Parcial)'
                  ? rawProd.fechaPagoParcial || todayIso
                  : rawProd.estado === 'Reservado'
                    ? rawProd.fechaSena || todayIso
                    : todayIso,
              cliente: cleanBuyer,
              telefono: cleanPhone,
              items: [buildItemRecord()],
              totalVenta: agreedLineTotal,
              totalPagado: 0,
              saldoPendiente: agreedLineTotal,
              entregado: rawProd.estado !== 'Reservado',
              estadoPago: 'Sin Abonos',
              abonos: initialAbonos,
              notas: 'Registrado automáticamente desde Stock',
              updatedAt: nowIso,
            });
            nextSales = [newSale, ...nextSales];
            nextProducts = nextProducts.map((p) =>
              p.id === rawProd.id
                ? {
                    ...p,
                    ventaId: newId,
                    precioVendidoReal: agreedLineTotal,
                    updatedAt: nowIso,
                  }
                : p
            );
            toastTitle = `✅ Venta ${newId} creada en Ventas y Abonos`;
            toastDetail = `${cleanBuyer} • ${rawProd.codigo} • Monto final: ${formatBsCompact(agreedLineTotal)} • Saldo: ${formatBsCompact(newSale.saldoPendiente)}`;
          }
        }

        // Sync products & sales consistently + ensure client exists in persistent directory
        const synced = syncProductsAndSales(nextProducts, nextSales);
        const prevClients = prev.clients ?? [];
        const hasBuyer =
          !cleanBuyer ||
          prevClients.some((c) => c.nombre.trim().toLowerCase() === cleanBuyer.toLowerCase());
        const nextClients = hasBuyer
          ? prevClients.map((c) =>
              cleanBuyer &&
              c.nombre.trim().toLowerCase() === cleanBuyer.toLowerCase() &&
              cleanPhone &&
              !c.telefono
                ? { ...c, telefono: cleanPhone, updatedAt: nowIso }
                : c
            )
          : [
              {
                id: createId('cli'),
                nombre: cleanBuyer,
                telefono: cleanPhone,
                updatedAt: nowIso,
              },
              ...prevClients,
            ];

        if (toastTitle && !toastScheduled) {
          toastScheduled = true;
          const capturedTitle = toastTitle;
          const capturedDetail = toastDetail;
          queueMicrotask(() => {
            pushToast({ type: 'success', title: capturedTitle, detail: capturedDetail });
          });
        }

        return {
          ...prev,
          updatedAt: nowIso,
          products: synced.products,
          sales: synced.sales,
          clients: nextClients,
          deletedIds: {
            boxes: prev.deletedIds?.boxes ?? [],
            products: prev.deletedIds?.products ?? [],
            sales: nextDeletedSales,
            payments: prev.deletedIds?.payments ?? [],
            clients: prev.deletedIds?.clients ?? [],
          },
        };
      });

      return { saleId: resultingSaleId };
    },
    [getDefaultCollectorName, pushToast]
  );

  const syncOrphanStockBuyersToSales = useCallback((): number => {
    const prevState = stateRef.current;
    const orphans = prevState.products.filter(
      (p) =>
        !p.ventaId &&
        Boolean(p.compradorNombre?.trim()) &&
        (p.estado === 'Vendido (100% pagado)' ||
          p.estado === 'Entregado (Pago Parcial)' ||
          p.estado === 'Reservado')
    );
    if (orphans.length === 0) return 0;

    const nowIso = new Date().toISOString();
    const todayIso = nowIso.slice(0, 10);
    const collector = getDefaultCollectorName();

    // Group orphan items by buyer + status so items for the same client become clean VTA-XXXX sales
    const groups = new Map<string, Product[]>();
    for (const p of orphans) {
      const key = `${(p.compradorNombre || '').trim().toLowerCase()}__${p.estado}`;
      const list = groups.get(key) ?? [];
      list.push(p);
      groups.set(key, list);
    }

    setState((prev) => {
      const allKnownIds = [
        ...prev.sales.map((s) => s.id),
        ...(prev.deletedIds?.sales ?? []),
      ];
      let maxNum = 0;
      for (const sid of allKnownIds) {
        const m = sid.match(/(\d+)$/);
        if (m) {
          const n = parseInt(m[1], 10);
          if (Number.isFinite(n) && n > maxNum) maxNum = n;
        }
      }
      const usedIds = new Set(allKnownIds);
      const nextSalesToAdd: Sale[] = [];
      const prodToSaleId = new Map<string, string>();
      const prodToPrice = new Map<string, number>();

      for (const groupProds of groups.values()) {
        maxNum++;
        let saleId = `VTA-${String(maxNum).padStart(4, '0')}`;
        while (usedIds.has(saleId)) {
          maxNum++;
          saleId = `VTA-${String(maxNum).padStart(4, '0')}`;
        }
        usedIds.add(saleId);

        const first = groupProds[0];
        const items: SaleItem[] = groupProds.map((p) => {
          const qty = Math.max(1, p.cantidad);
          const listP = round2(p.precioFinal * qty);
          const soldP = round2(p.precioVendidoReal > 0 ? p.precioVendidoReal : listP);
          prodToSaleId.set(p.id, saleId);
          prodToPrice.set(p.id, soldP);
          return {
            productId: p.id,
            boxId: p.boxId,
            codigo: p.codigo,
            nombre: p.nombre,
            cantidad: qty,
            precioLista: listP,
            precioAcordado: soldP,
          };
        });
        const totalVenta = round2(items.reduce((acc, i) => acc + i.precioAcordado, 0));
        let paidBs = 0;
        let payDate = todayIso;
        if (first.estado === 'Vendido (100% pagado)') {
          paidBs = totalVenta;
        } else if (first.estado === 'Entregado (Pago Parcial)') {
          paidBs = round2(groupProds.reduce((acc, p) => acc + (p.montoPagadoParcial ?? 0), 0));
          payDate = groupProds.find((p) => p.fechaPagoParcial)?.fechaPagoParcial || todayIso;
        } else if (first.estado === 'Reservado') {
          paidBs = round2(groupProds.reduce((acc, p) => acc + (p.montoSena ?? 0), 0));
          payDate = groupProds.find((p) => p.fechaSena)?.fechaSena || todayIso;
        }

        const sale = recalculateSale({
          id: saleId,
          tipoVenta: 'articulos',
          boxId: first.boxId,
          fecha: payDate,
          cliente: (first.compradorNombre || '').trim() || 'Cliente',
          telefono: (first.compradorTelefono || '').trim(),
          items,
          totalVenta,
          totalPagado: 0,
          saldoPendiente: totalVenta,
          entregado: first.estado !== 'Reservado',
          estadoPago: 'Sin Abonos',
          abonos:
            paidBs > 0
              ? [
                  {
                    id: createId('abn'),
                    fecha: payDate,
                    montoBs: paidBs,
                    metodo: first.estado === 'Vendido (100% pagado)' ? 'Efectivo' : 'QR',
                    nota:
                      first.estado === 'Reservado'
                        ? 'Seña sincronizada desde Stock'
                        : 'Pago sincronizado desde Stock',
                    cobradoPor: collector,
                  },
                ]
              : [],
          notas: 'Sincronizado automáticamente desde Stock',
          updatedAt: nowIso,
        });
        nextSalesToAdd.push(sale);
      }

      const updatedProducts = prev.products.map((p) =>
        prodToSaleId.has(p.id)
          ? {
              ...p,
              ventaId: prodToSaleId.get(p.id)!,
              precioVendidoReal: prodToPrice.get(p.id) ?? p.precioVendidoReal,
              updatedAt: nowIso,
            }
          : p
      );
      const synced = syncProductsAndSales(updatedProducts, [...nextSalesToAdd, ...prev.sales]);

      // Ensure every synced buyer is registered in the persistent Clients directory
      const prevClients = prev.clients ?? [];
      const knownKeys = new Set(prevClients.map((c) => c.nombre.trim().toLowerCase()));
      const clientsToAdd: ClientRecord[] = [];
      for (const s of nextSalesToAdd) {
        const cleanName = s.cliente.trim();
        const key = cleanName.toLowerCase();
        if (cleanName && !knownKeys.has(key)) {
          knownKeys.add(key);
          clientsToAdd.push({
            id: createId('cli'),
            nombre: cleanName,
            telefono: s.telefono.trim(),
            updatedAt: nowIso,
          });
        }
      }

      return {
        ...prev,
        updatedAt: nowIso,
        products: synced.products,
        sales: synced.sales,
        clients: clientsToAdd.length > 0 ? [...clientsToAdd, ...prevClients] : prevClients,
      };
    });

    queueMicrotask(() => {
      pushToast({
        type: 'success',
        title: `✅ ${orphans.length} producto(s) sincronizados a Ventas y Abonos`,
        detail: `Se crearon ${groups.size} registro(s) VTA-XXXX vinculados con sus clientes.`,
      });
    });
    return groups.size;
  }, [getDefaultCollectorName, pushToast]);

  // Auto-sync any Stock product with buyer assigned + sale status that lacks a linked VTA-XXXX
  const autoSyncingOrphansRef = useRef(false);
  useEffect(() => {
    if (isBooting || autoSyncingOrphansRef.current) return;
    const hasOrphan = state.products.some(
      (p) =>
        !p.ventaId &&
        Boolean(p.compradorNombre?.trim()) &&
        (p.estado === 'Vendido (100% pagado)' ||
          p.estado === 'Entregado (Pago Parcial)' ||
          p.estado === 'Reservado')
    );
    if (!hasOrphan) return;
    autoSyncingOrphansRef.current = true;
    const timer = window.setTimeout(() => {
      try {
        syncOrphanStockBuyersToSales();
      } finally {
        autoSyncingOrphansRef.current = false;
      }
    }, 50);
    return () => {
      window.clearTimeout(timer);
      autoSyncingOrphansRef.current = false;
    };
  }, [isBooting, state.products, syncOrphanStockBuyersToSales]);

  const updateSaleTotal = useCallback(
    (saleId: string, newTotalBs: number) => {
      const cleanTotal = round2(Math.max(0, Number(newTotalBs) || 0));
      if (cleanTotal <= 0) return;
      const nowIso = new Date().toISOString();
      setState((prev) => {
        const target = prev.sales.find((s) => s.id === saleId);
        if (!target) return prev;
        const isLoteLibre = target.tipoVenta === 'lote_libre' || target.items.length === 0;
        // Keep individual item sold prices untouched on multi-item combos
        const nextItems: SaleItem[] = isLoteLibre
          ? []
          : target.items.length === 1
            ? [{ ...target.items[0], precioAcordado: cleanTotal }]
            : target.items;
        const updatedSale = recalculateSale({
          ...target,
          items: nextItems,
          totalVenta: cleanTotal,
          updatedAt: nowIso,
        });
        if (updatedSale.estadoPago === 'Pagado 100%') {
          updatedSale.fechaProximoPago = undefined;
        }
        const stampedProducts =
          target.items.length === 1
            ? prev.products.map((p) =>
                p.id === target.items[0].productId
                  ? { ...p, precioVendidoReal: cleanTotal, updatedAt: nowIso }
                  : p
              )
            : prev.products;
        const nextSales = prev.sales.map((s) => (s.id === saleId ? updatedSale : s));
        const synced = syncProductsAndSales(stampedProducts, nextSales);
        pushToast({
          type: 'success',
          title: `Precio final actualizado en ${saleId}: ${formatBsCompact(cleanTotal)}`,
          detail: `Pagado: ${formatBsCompact(updatedSale.totalPagado)} • Saldo: ${formatBsCompact(updatedSale.saldoPendiente)}`,
        });
        return {
          ...prev,
          updatedAt: nowIso,
          products: synced.products,
          sales: synced.sales,
        };
      });
    },
    [pushToast]
  );

  const updateSaleItemPrice = useCallback(
    (saleId: string, productId: string, newPriceBs: number) => {
      const cleanPrice = round2(Math.max(0, Number(newPriceBs) || 0));
      const nowIso = new Date().toISOString();
      setState((prev) => {
        const target = prev.sales.find((s) => s.id === saleId);
        if (!target || !target.items.some((it) => it.productId === productId)) return prev;
        const nextItems = target.items.map((it) =>
          it.productId === productId ? { ...it, precioAcordado: cleanPrice } : it
        );
        const nextTotal = round2(nextItems.reduce((acc, it) => acc + it.precioAcordado, 0));
        const updatedSale = recalculateSale({
          ...target,
          items: nextItems,
          totalVenta: nextTotal,
          updatedAt: nowIso,
        });
        if (updatedSale.estadoPago === 'Pagado 100%') {
          updatedSale.fechaProximoPago = undefined;
        }
        const stampedProducts = prev.products.map((p) =>
          p.id === productId ? { ...p, precioVendidoReal: cleanPrice, updatedAt: nowIso } : p
        );
        const nextSales = prev.sales.map((s) => (s.id === saleId ? updatedSale : s));
        const synced = syncProductsAndSales(stampedProducts, nextSales);
        pushToast({
          type: 'success',
          title: `Precio vendido actualizado: ${formatBsCompact(cleanPrice)}`,
          detail: `${saleId} • Total venta: ${formatBsCompact(updatedSale.totalVenta)} • Saldo: ${formatBsCompact(updatedSale.saldoPendiente)}`,
        });
        return {
          ...prev,
          updatedAt: nowIso,
          products: synced.products,
          sales: synced.sales,
        };
      });
    },
    [pushToast]
  );

  const updateSaleLoteName = useCallback(
    (saleId: string, loteNombre: string) => {
      const clean = loteNombre.trim();
      const nowIso = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        sales: prev.sales.map((s) =>
          s.id === saleId
            ? { ...s, loteNombre: clean || undefined, updatedAt: nowIso }
            : s
        ),
      }));
      pushToast({
        type: 'info',
        title: clean ? `${saleId} asignado a ${clean}` : `Etiqueta de lote quitada en ${saleId}`,
      });
    },
    [pushToast]
  );

  const appendItemsToExistingSale = useCallback(
    (
      targetSaleId: string,
      payload: {
        items: Array<{
          productId: string;
          boxId: string;
          codigo: string;
          nombre: string;
          cantidad: number;
          precioLista: number;
          precioAcordado?: number;
        }>;
        addedTotalVenta: number;
        fechaProximoPago?: string;
        entregado?: boolean;
        abonoInicial?: {
          montoBs: number;
          metodo: PaymentMethod;
          nota: string;
          fecha?: string;
          cobradoPor?: string;
        };
        notas?: string;
      }
    ): Sale | null => {
      const existingSale = stateRef.current.sales.find((s) => s.id === targetSaleId);
      if (!existingSale || payload.items.length === 0) return null;

      const nowIso = new Date().toISOString();
      const todayIso = nowIso.slice(0, 10);
      const collector = payload.abonoInicial?.cobradoPor?.trim() || getDefaultCollectorName();

      let splitProductsToAdd: Product[] = [];
      const qtyReductions = new Map<string, number>();

      const resolvedInputItems = payload.items.map((it) => {
        const orig = stateRef.current.products.find((p) => p.id === it.productId);
        if (orig && orig.cantidad > 1 && it.cantidad > 0 && it.cantidad < orig.cantidad) {
          const splitId = createId('prod');
          const splitCode = `${orig.codigo}-U${it.cantidad}`;
          qtyReductions.set(orig.id, orig.cantidad - it.cantidad);
          splitProductsToAdd.push({
            ...orig,
            id: splitId,
            codigo: splitCode,
            cantidad: it.cantidad,
            ventaId: targetSaleId,
            updatedAt: nowIso,
          });
          return {
            ...it,
            productId: splitId,
            codigo: splitCode,
          };
        }
        return it;
      });

      // Preserve each appended item's exact price (never auto-prorate multi-item combos)
      const allocatedAdded: SaleItem[] =
        resolvedInputItems.length === 1 && payload.addedTotalVenta > 0
          ? [
              {
                ...resolvedInputItems[0],
                precioAcordado: round2(payload.addedTotalVenta),
              },
            ]
          : resolvedInputItems.map((i) => ({
              ...i,
              precioAcordado: round2(i.precioAcordado ?? i.precioLista),
            }));

      const existingIds = new Set(existingSale.items.map((i) => i.productId));
      const newUniqueItems = allocatedAdded.filter((i) => !existingIds.has(i.productId));
      const mergedItems = [...existingSale.items, ...newUniqueItems];
      const nextTotalVenta = round2(existingSale.totalVenta + Math.max(0, payload.addedTotalVenta));

      const nextAbonos = [...existingSale.abonos];
      if (payload.abonoInicial && payload.abonoInicial.montoBs > 0) {
        nextAbonos.push({
          id: createId('abn'),
          fecha: payload.abonoInicial.fecha || todayIso,
          montoBs: round2(payload.abonoInicial.montoBs),
          metodo: payload.abonoInicial.metodo,
          nota: payload.abonoInicial.nota || `Abono (+${newUniqueItems.length} ítem)`,
          cobradoPor: collector,
        });
      }

      const combinedNotes = [existingSale.notas, payload.notas?.trim()].filter(Boolean).join(' • ');
      const updatedSale = recalculateSale({
        ...existingSale,
        tipoVenta: 'articulos',
        items: mergedItems,
        totalVenta: nextTotalVenta,
        abonos: nextAbonos,
        entregado: payload.entregado ?? existingSale.entregado,
        fechaProximoPago: payload.fechaProximoPago?.trim() || existingSale.fechaProximoPago,
        notas: combinedNotes,
        updatedAt: nowIso,
      });
      if (updatedSale.estadoPago === 'Pagado 100%') {
        updatedSale.fechaProximoPago = undefined;
      }

      setState((prev) => {
        const updatedBaseProducts = prev.products.map((p) => {
          if (qtyReductions.has(p.id)) {
            return {
              ...p,
              cantidad: qtyReductions.get(p.id)!,
              estado: 'Disponible' as const,
              ventaId: null,
              updatedAt: nowIso,
            };
          }
          if (newUniqueItems.some((ai) => ai.productId === p.id)) {
            return { ...p, ventaId: targetSaleId, updatedAt: nowIso };
          }
          return p;
        });

        const nextSales = prev.sales.map((s) => (s.id === targetSaleId ? updatedSale : s));
        const synced = syncProductsAndSales(
          [...splitProductsToAdd, ...updatedBaseProducts],
          nextSales
        );
        return {
          ...prev,
          updatedAt: nowIso,
          products: synced.products,
          sales: synced.sales,
        };
      });

      pushToast({
        type: 'success',
        title: `📦 +${newUniqueItems.length} ítem(s) sumado(s) a ${updatedSale.loteNombre || targetSaleId}`,
        detail: `Nuevo Precio Final: ${formatBsCompact(updatedSale.totalVenta)} • Saldo: ${formatBsCompact(updatedSale.saldoPendiente)}`,
      });

      return updatedSale;
    },
    [getDefaultCollectorName, pushToast]
  );

  const mergeSalesIntoLote = useCallback(
    (payload: {
      saleIds: string[];
      loteNombre?: string;
      cliente: string;
      telefono: string;
      totalVenta: number;
      fechaProximoPago?: string;
      entregado: boolean;
      notas?: string;
    }): Sale | null => {
      const uniqueIds = Array.from(new Set(payload.saleIds));
      if (uniqueIds.length < 2) return null;

      const selectedSales = stateRef.current.sales.filter((s) => uniqueIds.includes(s.id));
      if (selectedSales.length < 2) return null;

      const nowIso = new Date().toISOString();
      const todayIso = nowIso.slice(0, 10);

      // Combine all SKU items (deduped by productId) preserving each item's exact sold price
      const itemMap = new Map<string, SaleItem>();
      const loteDescriptions: string[] = [];
      let lotePiecesSum = 0;

      for (const s of selectedSales) {
        if (s.items.length > 0) {
          for (const it of s.items) {
            if (!itemMap.has(it.productId)) {
              itemMap.set(it.productId, {
                productId: it.productId,
                boxId: it.boxId,
                codigo: it.codigo,
                nombre: it.nombre,
                cantidad: it.cantidad,
                precioLista: it.precioLista,
                precioAcordado: round2(it.precioAcordado),
              });
            }
          }
        } else if (s.loteDescripcion) {
          loteDescriptions.push(s.loteDescripcion);
          lotePiecesSum += s.loteCantidadAprox ?? 1;
        }
      }

      const combinedRawItems = Array.from(itemMap.values());
      const isLoteLibre = combinedRawItems.length === 0;
      const finalTotal = round2(Math.max(0.01, Number(payload.totalVenta) || 0));
      const allocatedItems: SaleItem[] = isLoteLibre ? [] : combinedRawItems;

      // Combine all payment records chronologically so zero paid bolivianos are lost
      const abonoMap = new Map<string, PaymentRecord>();
      for (const s of selectedSales) {
        for (const ab of s.abonos) {
          abonoMap.set(ab.id, {
            ...ab,
            nota: ab.nota || `Abono (${s.id})`,
          });
        }
      }
      const combinedAbonos = Array.from(abonoMap.values()).sort((a, b) =>
        a.fecha.localeCompare(b.fecha)
      );

      // Strictly monotonic new ID that never collides with existing or deleted IDs
      const allKnownSaleIds = [
        ...stateRef.current.sales.map((s) => s.id),
        ...(stateRef.current.deletedIds?.sales ?? []),
      ];
      let maxNum = 0;
      for (const sid of allKnownSaleIds) {
        const m = sid.match(/(\d+)$/);
        if (m) {
          const n = parseInt(m[1], 10);
          if (Number.isFinite(n) && n > maxNum) maxNum = n;
        }
      }
      const prefix = isLoteLibre ? 'LOT' : 'VTA';
      const existingSet = new Set(allKnownSaleIds);
      let nextNum = maxNum + 1;
      let mergedSaleId = `${prefix}-${String(nextNum).padStart(4, '0')}`;
      while (existingSet.has(mergedSaleId)) {
        nextNum++;
        mergedSaleId = `${prefix}-${String(nextNum).padStart(4, '0')}`;
      }

      const earliestDate =
        selectedSales
          .map((s) => s.fecha)
          .filter(Boolean)
          .sort()[0] || todayIso;

      const sourceIdsLabel = selectedSales.map((s) => s.id).join(' + ');
      const mergedNotesParts = [
        payload.notas?.trim(),
        !isLoteLibre && loteDescriptions.length > 0
          ? `Incluye lotes: ${loteDescriptions.join(' + ')}`
          : '',
        `Agrupado desde ${sourceIdsLabel}`,
      ].filter(Boolean);

      const targetClientLower = (payload.cliente.trim() || selectedSales[0].cliente || '').toLowerCase();
      const remainingClientLots = stateRef.current.sales
        .filter((s) => !uniqueIds.includes(s.id) && s.cliente.trim().toLowerCase() === targetClientLower)
        .map((s) => s.loteNombre || '');
      let maxLoteNum = 0;
      for (const ln of remainingClientLots) {
        const m = ln.match(/lote\s*(\d+)/i);
        if (m) maxLoteNum = Math.max(maxLoteNum, parseInt(m[1], 10));
      }
      const resolvedLoteName = payload.loteNombre?.trim() || `Lote ${maxLoteNum + 1}`;

      const mergedSale = recalculateSale({
        id: mergedSaleId,
        loteNombre: resolvedLoteName,
        tipoVenta: isLoteLibre ? 'lote_libre' : 'articulos',
        boxId: isLoteLibre
          ? selectedSales.find((s) => s.boxId)?.boxId ?? null
          : allocatedItems[0]?.boxId ?? null,
        loteDescripcion: isLoteLibre
          ? loteDescriptions.join(' + ') || `Lote agrupado (${selectedSales.length} operaciones)`
          : undefined,
        loteCantidadAprox: isLoteLibre ? Math.max(1, lotePiecesSum) : undefined,
        fecha: earliestDate,
        fechaProximoPago: payload.fechaProximoPago?.trim() || undefined,
        cliente: payload.cliente.trim() || selectedSales[0].cliente || 'Cliente',
        telefono: payload.telefono.trim() || selectedSales.find((s) => s.telefono)?.telefono || '',
        items: allocatedItems,
        totalVenta: finalTotal,
        totalPagado: 0,
        saldoPendiente: finalTotal,
        entregado: payload.entregado,
        estadoPago: 'Sin Abonos',
        abonos: combinedAbonos,
        notas: mergedNotesParts.join(' • '),
        updatedAt: nowIso,
      });

      if (mergedSale.estadoPago === 'Pagado 100%') {
        mergedSale.fechaProximoPago = undefined;
      }

      setState((prev) => {
        const removedSet = new Set(uniqueIds);
        const keptSales = prev.sales.filter((s) => !removedSet.has(s.id));
        const affectedProdIds = new Set(allocatedItems.map((i) => i.productId));
        const updatedProducts = prev.products.map((p) =>
          affectedProdIds.has(p.id)
            ? { ...p, ventaId: mergedSaleId, updatedAt: nowIso }
            : p
        );
        const synced = syncProductsAndSales(updatedProducts, [mergedSale, ...keptSales]);

        const prevClients = prev.clients ?? [];
        const buyerLower = mergedSale.cliente.trim().toLowerCase();
        const hasBuyer =
          !buyerLower ||
          prevClients.some((c) => c.nombre.trim().toLowerCase() === buyerLower);
        const nextClients = hasBuyer
          ? prevClients
          : [
              {
                id: createId('cli'),
                nombre: mergedSale.cliente.trim(),
                telefono: mergedSale.telefono.trim(),
                updatedAt: nowIso,
              },
              ...prevClients,
            ];

        return {
          ...prev,
          updatedAt: nowIso,
          products: synced.products,
          sales: synced.sales,
          clients: nextClients,
          deletedIds: {
            boxes: prev.deletedIds?.boxes ?? [],
            products: prev.deletedIds?.products ?? [],
            sales: Array.from(new Set([...(prev.deletedIds?.sales ?? []), ...uniqueIds])),
            payments: prev.deletedIds?.payments ?? [],
            clients: prev.deletedIds?.clients ?? [],
          },
        };
      });

      pushToast({
        type: 'success',
        title: `📦 ${selectedSales.length} ventas agrupadas en ${mergedSaleId}`,
        detail: `Precio Final: ${formatBsCompact(mergedSale.totalVenta)} • Pagado: ${formatBsCompact(mergedSale.totalPagado)} • Saldo en cuotas: ${formatBsCompact(mergedSale.saldoPendiente)}`,
      });

      return mergedSale;
    },
    [pushToast]
  );

  const deleteSale = useCallback(
    (saleId: string) => {
      const nowIso = new Date().toISOString();
      setState((prev) => {
        const sale = prev.sales.find((s) => s.id === saleId);
        const affectedProductIds = new Set(sale?.items.map((i) => i.productId) ?? []);
        const releasedProducts = prev.products.map((p) =>
          affectedProductIds.has(p.id)
            ? {
                ...p,
                ventaId: null,
                estado: 'Disponible' as const,
                precioVendidoReal: 0,
                compradorNombre: undefined,
                compradorTelefono: undefined,
                updatedAt: nowIso,
              }
            : p
        );
        const nextSales = prev.sales.filter((s) => s.id !== saleId);
        const synced = syncProductsAndSales(releasedProducts, nextSales);
        return {
          ...prev,
          updatedAt: nowIso,
          products: synced.products,
          sales: synced.sales,
          deletedIds: {
            boxes: prev.deletedIds?.boxes ?? [],
            products: prev.deletedIds?.products ?? [],
            sales: Array.from(new Set([...(prev.deletedIds?.sales ?? []), saleId])),
            payments: prev.deletedIds?.payments ?? [],
            clients: prev.deletedIds?.clients ?? [],
          },
        };
      });
      pushToast({
        type: 'info',
        title: `Venta ${saleId} eliminada`,
        detail: 'Los productos incluidos volvieron al estado "Disponible".',
      });
    },
    [pushToast]
  );

  const importExcelFile = useCallback(
    async (
      file: File,
      opts?: { overrideBoxCode?: string; overrideCostoBs?: number; replaceExistingBox?: boolean }
    ) => {
      setIsImporting(true);
      try {
        const buffer = await file.arrayBuffer();
        const result = await importExcelWorkbook(buffer, file.name, {
          photoStorage,
          overrideBoxCode: opts?.overrideBoxCode,
          overrideCostoBs: opts?.overrideCostoBs,
          maxImageDimensionPx: state.cloudConfig.maxImageDimensionPx,
          imageQuality: state.cloudConfig.imageQuality,
        });

        setState((prev) =>
          mergeImportResultIntoState(prev, result, opts?.replaceExistingBox ?? true)
        );
        const loadedPhotos = await photoStorage.getAllPhotos();
        setPhotos(loadedPhotos);

        pushToast({
          type: 'success',
          title: `Importación completada: ${result.box.codigo}`,
          detail: `${result.products.length} ítems • ${result.photosExtracted} fotos comprimidas • ${result.auditEntries.length} registros de auditoría`,
        });
        return result;
      } finally {
        setIsImporting(false);
      }
    },
    [mergeImportResultIntoState, pushToast, state.cloudConfig.imageQuality, state.cloudConfig.maxImageDimensionPx]
  );

  const exportExcel = useCallback(
    (boxId?: string | 'ALL') => {
      exportInventoryToExcel({
        boxes: state.boxes,
        products: state.products,
        sales: state.sales,
        selectedBoxId: boxId ?? selectedBoxId,
      });
      pushToast({
        type: 'success',
        title: 'Archivo Excel (.xlsx) exportado',
        detail: 'Incluye las 13 columnas base obligatorias, Resumen corregido, Ventas_y_Abonos y Comparativo.',
      });
    },
    [pushToast, selectedBoxId, state.boxes, state.products, state.sales]
  );

  const exportPdf = useCallback(
    async (opts?: {
      boxId?: string | 'ALL';
      reportType?: PdfReportType;
      mode?: 'download' | 'print';
      includePhotos?: boolean;
    }) => {
      setIsExportingPdf(true);
      try {
        const { blob, fileName } = await generateInventoryPdfBlob({
          boxes: state.boxes,
          products: state.products,
          sales: state.sales,
          photos,
          selectedBoxId: opts?.boxId ?? selectedBoxId,
          reportType: opts?.reportType ?? 'completo',
          includePhotos: opts?.includePhotos ?? true,
        });

        if (opts?.mode === 'print') {
          openPdfForPrint(blob);
          pushToast({
            type: 'success',
            title: 'PDF Carta Vertical listo para imprimir',
            detail: fileName,
          });
        } else {
          downloadBlobLocally(blob, fileName);
          pushToast({
            type: 'success',
            title: 'PDF Tamaño Carta Vertical descargado',
            detail: fileName,
          });
        }
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Error generando el PDF',
          detail: err instanceof Error ? err.message : 'Intenta nuevamente.',
        });
      } finally {
        setIsExportingPdf(false);
      }
    },
    [photos, pushToast, selectedBoxId, state.boxes, state.products, state.sales]
  );

  const ensureActiveGoogleSession = useCallback((): GoogleSession | null => {
    if (!googleSession) {
      pushToast({
        type: 'warning',
        title: 'Conecta primero tu cuenta de Google Drive',
        detail: 'Abre la pestaña "Google Drive / Sync" para iniciar sesión con tu cuenta.',
      });
      setActiveTab('cloud');
      return null;
    }
    if (Date.now() > googleSession.expiresAt) {
      clearPersistedGoogleSession(false);
      setGoogleSession(null);
      pushToast({
        type: 'warning',
        title: 'Tu sesión de Google expiró (1 hora de seguridad)',
        detail: 'Haz clic en "Reconectar Drive" (1 clic rápido, sin volver a elegir cuenta).',
      });
      setActiveTab('cloud');
      return null;
    }
    return googleSession;
  }, [googleSession, pushToast]);

  const refreshDriveExportables = useCallback(async () => {
    const session = ensureActiveGoogleSession();
    if (!session?.exportablesFolderId) return;
    setIsGoogleBusy(true);
    try {
      const files = await listDriveFolderFiles(session.accessToken, session.exportablesFolderId);
      setDriveExportables(files);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'No se pudo listar Google Drive',
        detail: err instanceof Error ? err.message : 'Revisa los permisos de Drive.',
      });
    } finally {
      setIsGoogleBusy(false);
    }
  }, [ensureActiveGoogleSession, pushToast]);

  const runBidirectionalPhotoSync = useCallback(
    async (session: GoogleSession) => {
      if (!session.fotosFolderId) {
        return { downloaded: 0, uploaded: 0, skippedUploads: 0, quotaExceeded: false };
      }
      const res = await syncPhotosBidirectionalWithDrive(
        session.accessToken,
        session.fotosFolderId,
        photosRef.current,
        async (rec) => {
          await photoStorage.savePhoto(rec);
          setPhotos((prev) => {
            const next = new Map(prev);
            next.set(rec.key, rec);
            return next;
          });
        },
        (done, total, phase) => setPhotoSyncProgress({ done, total, phase })
      );
      setPhotoSyncProgress(null);
      return res;
    },
    []
  );

  const pullLatestFromDrive = useCallback(async () => {
    const session = ensureActiveGoogleSession();
    if (!session?.respaldosFolderId) return;
    setIsGoogleBusy(true);
    setDriveAutoSyncStatus('pulling');
    try {
      const remote = await loadAppStateFromDrive(session.accessToken, session.respaldosFolderId);
      let dataUpdated = false;
      if (remote) {
        if (remote.modifiedTime) lastRemoteModifiedRef.current = remote.modifiedTime;
        const parsed = JSON.parse(remote.jsonText) as AppState;
        const { merged, localAheadOfRemote } = mergeAppStates(stateRef.current, parsed);
        suppressAutoSaveRef.current = !localAheadOfRemote;
        const nowIso = new Date().toISOString();
        setState((prev) => ({
          ...merged,
          updatedAt: localAheadOfRemote ? nowIso : (parsed.updatedAt || remote.modifiedTime || nowIso),
          cloudConfig: {
            ...merged.cloudConfig,
            spreadsheetId: parsed.cloudConfig?.spreadsheetId || prev.cloudConfig.spreadsheetId,
            lastCloudSyncAt: nowIso,
            lastSyncedByEmail: parsed.updatedBy || prev.cloudConfig.lastSyncedByEmail,
          },
        }));
        dataUpdated = true;
      }

      const photoRes = await runBidirectionalPhotoSync(session);
      if (session.exportablesFolderId) {
        const files = await listDriveFolderFiles(session.accessToken, session.exportablesFolderId);
        setDriveExportables(files);
      }
      setDriveAutoSyncStatus('synced');
      if (photoRes.quotaExceeded) {
        pushToast({
          type: 'warning',
          title: 'Datos sincronizados — Google Drive de esta cuenta sin espacio',
          detail: `Se actualizaron las tablas y se descargaron ${photoRes.downloaded} fotos, pero faltan subir ${photoRes.skippedUploads} fotos porque los 15 GB de esta cuenta están llenos (libera espacio en drive.google.com/quota).`,
        });
      } else {
        pushToast({
          type: 'success',
          title: 'Sincronización con Google Drive completada',
          detail: `${dataUpdated ? 'Tablas actualizadas • ' : ''}${photoRes.downloaded} fotos descargadas, ${photoRes.uploaded} fotos subidas.`,
        });
      }
    } catch (err) {
      setDriveAutoSyncStatus('error');
      pushToast({
        type: 'error',
        title: 'Error actualizando desde Google Drive',
        detail: formatDriveErrorMessage(err, 'Intenta nuevamente.'),
      });
    } finally {
      setIsGoogleBusy(false);
    }
  }, [ensureActiveGoogleSession, pushToast, runBidirectionalPhotoSync]);

  const connectGoogleDrive = useCallback(
    async (clientIdOverride?: string) => {
      const clientId = (clientIdOverride ?? state.cloudConfig.googleClientId).trim();
      setIsGoogleBusy(true);
      setDriveAutoSyncStatus('pulling');
      try {
        const rememberedEmail = lastGoogleEmail || getLastGoogleEmail() || undefined;
        const session = await signInWithGoogle(
          clientId,
          state.cloudConfig.driveRootFolderName || 'Inventario_Amazon_Cochabamba',
          state.cloudConfig.driveFolderId || undefined,
          { loginHint: rememberedEmail }
        );
        restoredDriveCheckedRef.current = true;
        savePersistedGoogleSession(session);
        setGoogleSession(session);
        if (session.user.email) setLastGoogleEmail(session.user.email);

        // 1. Auto-pull latest data from Drive (or upload initial snapshot if Drive is empty)
        let syncNote = 'Carpetas listas en tu Google Drive.';
        if (session.respaldosFolderId) {
          const remote = await loadAppStateFromDrive(
            session.accessToken,
            session.respaldosFolderId
          );
          const localState = stateRef.current;

          if (remote) {
            if (remote.modifiedTime) lastRemoteModifiedRef.current = remote.modifiedTime;
            const parsed = JSON.parse(remote.jsonText) as AppState;
            const { merged, localAheadOfRemote } = mergeAppStates(localState, parsed);
            // Only suppress auto-save if remote already had everything local had;
            // if local had unsynced sales/edits, let auto-save push them up to Drive immediately!
            suppressAutoSaveRef.current = !localAheadOfRemote;
            const nowIso = new Date().toISOString();
            setState((prev) => ({
              ...merged,
              updatedAt: localAheadOfRemote ? nowIso : (parsed.updatedAt || remote.modifiedTime || nowIso),
              cloudConfig: {
                ...merged.cloudConfig,
                provider: 'google_workspace',
                googleClientId: clientId,
                driveFolderId: session.rootFolderId ?? prev.cloudConfig.driveFolderId,
                spreadsheetId: parsed.cloudConfig?.spreadsheetId || prev.cloudConfig.spreadsheetId,
                lastCloudSyncAt: nowIso,
                lastSyncedByEmail: parsed.updatedBy || session.user.email,
              },
            }));
            syncNote = `Datos combinados con Drive (${merged.products.length} ítems, ${merged.sales.length} ventas).`;
          } else {
            // First time connecting -> create initial cloud database file in Drive
            const nowIso = new Date().toISOString();
            const uploaded = await saveAppStateToDrive(
              session.accessToken,
              session.respaldosFolderId,
              {
                ...localState,
                updatedAt: nowIso,
                updatedBy: session.user.email,
              }
            );
            if (uploaded.modifiedTime) lastRemoteModifiedRef.current = uploaded.modifiedTime;
            lastSavedSignatureRef.current = JSON.stringify({
              boxes: localState.boxes,
              products: localState.products,
              sales: localState.sales,
              clients: localState.clients ?? [],
              deletedIds: localState.deletedIds,
              paymentQrs: localState.cloudConfig.paymentQrs ?? [],
            });
            setState((prev) => ({
              ...prev,
              updatedAt: nowIso,
              updatedBy: session.user.email,
              cloudConfig: {
                ...prev.cloudConfig,
                provider: 'google_workspace',
                googleClientId: clientId,
                driveFolderId: session.rootFolderId ?? prev.cloudConfig.driveFolderId,
                lastCloudSyncAt: nowIso,
                lastSyncedByEmail: session.user.email,
              },
            }));
            syncNote = 'Base de datos inicial creada automáticamente en tu Google Drive.';
          }
        }

        // 2. Auto-list Exportables/
        if (session.exportablesFolderId) {
          const files = await listDriveFolderFiles(session.accessToken, session.exportablesFolderId);
          setDriveExportables(files);
        }

        // 3. Auto-sync photos bidirectionally (pull missing photos from Drive & upload new ones)
        const photoRes = await runBidirectionalPhotoSync(session);
        setDriveAutoSyncStatus('synced');

        if (photoRes.quotaExceeded) {
          pushToast({
            type: 'warning',
            title: `Drive conectado (${session.user.email}) — Almacenamiento lleno`,
            detail: `${syncNote} Se descargaron ${photoRes.downloaded} fotos, pero Google bloqueó subir ${photoRes.skippedUploads} fotos nuevas porque los 15 GB de esta cuenta están llenos. Libera espacio en drive.google.com/quota.`,
          });
        } else {
          pushToast({
            type: 'success',
            title: `Drive conectado (${session.user.email})`,
            detail: `${syncNote} Fotos: ↓${photoRes.downloaded} / ↑${photoRes.uploaded}.`,
          });
        }
      } catch (err) {
        setDriveAutoSyncStatus('error');
        pushToast({
          type: 'error',
          title: 'No se pudo conectar con Google Drive',
          detail: formatDriveErrorMessage(
            err,
            'Verifica tu Client ID y orígenes autorizados.'
          ),
        });
      } finally {
        initialDriveSyncReadyRef.current = true;
        setInitialDriveSyncReady(true);
        setIsGoogleBusy(false);
      }
    },
    [
      lastGoogleEmail,
      pushToast,
      runBidirectionalPhotoSync,
      state.cloudConfig.driveFolderId,
      state.cloudConfig.driveRootFolderName,
      state.cloudConfig.googleClientId,
    ]
  );

  // When a valid Google Drive session is restored from localStorage after page reload,
  // silently sync latest Drive data & exportables without requiring a new login popup
  useEffect(() => {
    if (isBooting || !hydratedRef.current) return;
    if (!googleSession || restoredDriveCheckedRef.current) return;
    restoredDriveCheckedRef.current = true;

    let cancelled = false;
    (async () => {
      try {
        setDriveAutoSyncStatus('pulling');
        if (googleSession.respaldosFolderId) {
          const remote = await loadAppStateFromDrive(
            googleSession.accessToken,
            googleSession.respaldosFolderId
          );
          if (!cancelled && remote) {
            if (remote.modifiedTime) lastRemoteModifiedRef.current = remote.modifiedTime;
            const parsed = JSON.parse(remote.jsonText) as AppState;
            const { merged, localAheadOfRemote } = mergeAppStates(stateRef.current, parsed);
            suppressAutoSaveRef.current = !localAheadOfRemote;
            const nowIso = new Date().toISOString();
            setState((prev) => ({
              ...merged,
              updatedAt: localAheadOfRemote ? nowIso : (parsed.updatedAt || remote.modifiedTime || nowIso),
              cloudConfig: {
                ...merged.cloudConfig,
                provider: 'google_workspace',
                driveFolderId: googleSession.rootFolderId ?? prev.cloudConfig.driveFolderId,
                spreadsheetId: parsed.cloudConfig?.spreadsheetId || prev.cloudConfig.spreadsheetId,
                lastCloudSyncAt: nowIso,
                lastSyncedByEmail: parsed.updatedBy || googleSession.user.email,
              },
            }));
          }
        }
        if (!cancelled && googleSession.exportablesFolderId) {
          const files = await listDriveFolderFiles(
            googleSession.accessToken,
            googleSession.exportablesFolderId
          );
          if (!cancelled) setDriveExportables(files);
        }
        if (!cancelled) {
          await runBidirectionalPhotoSync(googleSession);
          setDriveAutoSyncStatus('synced');
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('(401)') || msg.toLowerCase().includes('invalid credentials')) {
          clearPersistedGoogleSession(false);
          setGoogleSession(null);
          setDriveAutoSyncStatus('idle');
        } else {
          setDriveAutoSyncStatus('error');
        }
      } finally {
        if (!cancelled) {
          initialDriveSyncReadyRef.current = true;
          setInitialDriveSyncReady(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [googleSession, isBooting, runBidirectionalPhotoSync]);

  // Clear active Google session cleanly when Google's 1-hour access token expires
  useEffect(() => {
    if (!googleSession) return;
    const msLeft = googleSession.expiresAt - Date.now() - 30_000;
    if (msLeft <= 0) {
      clearPersistedGoogleSession(false);
      setGoogleSession(null);
      return;
    }
    const timer = window.setTimeout(() => {
      clearPersistedGoogleSession(false);
      setGoogleSession(null);
    }, msLeft);
    return () => window.clearTimeout(timer);
  }, [googleSession]);

  const getSharedInviteLink = useCallback((): string | null => {
    const clientId = state.cloudConfig.googleClientId.trim();
    const driveFolderId = (googleSession?.rootFolderId || state.cloudConfig.driveFolderId).trim();
    if (!clientId || !driveFolderId) return null;
    return buildSharedInviteUrl({
      clientId,
      driveFolderId,
      spreadsheetId: state.cloudConfig.spreadsheetId.trim() || undefined,
      driveRootFolderName: state.cloudConfig.driveRootFolderName || 'Inventario_Amazon_Cochabamba',
    });
  }, [
    googleSession?.rootFolderId,
    state.cloudConfig.driveFolderId,
    state.cloudConfig.driveRootFolderName,
    state.cloudConfig.googleClientId,
    state.cloudConfig.spreadsheetId,
  ]);

  const disconnectGoogleDrive = useCallback(() => {
    if (googleSession) {
      revokeGoogleSession(googleSession.accessToken);
    }
    clearPersistedGoogleSession(true);
    setGoogleSession(null);
    setLastGoogleEmail(null);
    setDriveExportables([]);
    setState((prev) => ({
      ...prev,
      cloudConfig: { ...prev.cloudConfig, provider: 'local' },
    }));
    pushToast({ type: 'info', title: 'Sesión de Google Drive desconectada' });
  }, [googleSession, pushToast]);

  const uploadExcelToDrive = useCallback(
    async (boxId?: string | 'ALL') => {
      const session = ensureActiveGoogleSession();
      if (!session?.exportablesFolderId) return;
      setIsGoogleBusy(true);
      try {
        const { blob, fileName } = buildInventoryExcelBlob({
          boxes: state.boxes,
          products: state.products,
          sales: state.sales,
          selectedBoxId: boxId ?? selectedBoxId,
        });
        await uploadBlobToDrive(session.accessToken, {
          blob,
          fileName,
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          folderId: session.exportablesFolderId,
          overwriteExisting: true,
        });
        const files = await listDriveFolderFiles(session.accessToken, session.exportablesFolderId);
        setDriveExportables(files);
        setState((prev) => ({
          ...prev,
          cloudConfig: { ...prev.cloudConfig, lastCloudSyncAt: new Date().toISOString() },
        }));
        pushToast({
          type: 'success',
          title: 'Excel guardado en Google Drive',
          detail: `Exportables/${fileName}`,
        });
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Error subiendo Excel a Google Drive',
          detail: err instanceof Error ? err.message : 'Intenta nuevamente.',
        });
      } finally {
        setIsGoogleBusy(false);
      }
    },
    [ensureActiveGoogleSession, pushToast, selectedBoxId, state.boxes, state.products, state.sales]
  );

  const uploadPdfToDrive = useCallback(
    async (opts?: {
      boxId?: string | 'ALL';
      reportType?: PdfReportType;
      includePhotos?: boolean;
    }) => {
      const session = ensureActiveGoogleSession();
      if (!session?.exportablesFolderId) return;
      setIsGoogleBusy(true);
      try {
        const { blob, fileName } = await generateInventoryPdfBlob({
          boxes: state.boxes,
          products: state.products,
          sales: state.sales,
          photos,
          selectedBoxId: opts?.boxId ?? selectedBoxId,
          reportType: opts?.reportType ?? 'completo',
          includePhotos: opts?.includePhotos ?? true,
        });
        await uploadBlobToDrive(session.accessToken, {
          blob,
          fileName,
          mimeType: 'application/pdf',
          folderId: session.exportablesFolderId,
          overwriteExisting: true,
        });
        const files = await listDriveFolderFiles(session.accessToken, session.exportablesFolderId);
        setDriveExportables(files);
        setState((prev) => ({
          ...prev,
          cloudConfig: { ...prev.cloudConfig, lastCloudSyncAt: new Date().toISOString() },
        }));
        pushToast({
          type: 'success',
          title: 'PDF Carta Vertical guardado en Google Drive',
          detail: `Exportables/${fileName}`,
        });
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Error subiendo PDF a Google Drive',
          detail: err instanceof Error ? err.message : 'Intenta nuevamente.',
        });
      } finally {
        setIsGoogleBusy(false);
      }
    },
    [ensureActiveGoogleSession, photos, pushToast, selectedBoxId, state.boxes, state.products, state.sales]
  );

  const downloadExportableFromDrive = useCallback(
    async (file: DriveFileItem) => {
      const session = ensureActiveGoogleSession();
      if (!session) return;
      setIsGoogleBusy(true);
      try {
        const blob = await downloadDriveFileBlob(session.accessToken, file.id);
        downloadBlobLocally(blob, file.name);
        pushToast({
          type: 'success',
          title: 'Archivo descargado desde Google Drive',
          detail: file.name,
        });
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'No se pudo descargar desde Drive',
          detail: err instanceof Error ? err.message : 'Intenta abrirlo directamente en Drive.',
        });
      } finally {
        setIsGoogleBusy(false);
      }
    },
    [ensureActiveGoogleSession, pushToast]
  );

  const syncAllPhotosToDrive = useCallback(async () => {
    const session = ensureActiveGoogleSession();
    if (!session?.fotosFolderId) return;
    setIsGoogleBusy(true);
    try {
      const res = await runBidirectionalPhotoSync(session);
      setState((prev) => ({
        ...prev,
        cloudConfig: { ...prev.cloudConfig, lastCloudSyncAt: new Date().toISOString() },
      }));
      pushToast({
        type: 'success',
        title: 'Fotos sincronizadas con Google Drive',
        detail: `${res.downloaded} descargadas de Drive • ${res.uploaded} subidas a Drive.`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Error sincronizando fotos con Drive',
        detail: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setIsGoogleBusy(false);
      setPhotoSyncProgress(null);
    }
  }, [ensureActiveGoogleSession, pushToast, runBidirectionalPhotoSync]);

  const saveBackupToDrive = useCallback(async () => {
    const session = ensureActiveGoogleSession();
    if (!session?.respaldosFolderId) return;
    setIsGoogleBusy(true);
    try {
      const nowIso = new Date().toISOString();
      let stateToSave: AppState = {
        ...stateRef.current,
        updatedAt: nowIso,
        updatedBy: session.user.email,
      };
      if (forceOverwriteDriveOnceRef.current) {
        forceOverwriteDriveOnceRef.current = false;
      } else {
        const remote = await loadAppStateFromDrive(session.accessToken, session.respaldosFolderId);
        if (remote) {
          const parsedRemote = JSON.parse(remote.jsonText) as AppState;
          const { merged, hadRemoteChanges } = mergeAppStates(stateToSave, parsedRemote);
          stateToSave = { ...merged, updatedAt: nowIso, updatedBy: session.user.email };
          if (hadRemoteChanges) {
            suppressAutoSaveRef.current = true;
            setState(stateToSave);
          }
        }
      }
      const uploaded = await saveAppStateToDrive(
        session.accessToken,
        session.respaldosFolderId,
        stateToSave
      );
      if (uploaded.modifiedTime) {
        lastRemoteModifiedRef.current = uploaded.modifiedTime;
      }
      lastSavedSignatureRef.current = JSON.stringify({
        boxes: stateToSave.boxes,
        products: stateToSave.products,
        sales: stateToSave.sales,
        clients: stateToSave.clients ?? [],
        deletedIds: stateToSave.deletedIds,
        paymentQrs: stateToSave.cloudConfig.paymentQrs ?? [],
      });
      setState((prev) => ({
        ...prev,
        cloudConfig: { ...prev.cloudConfig, lastCloudSyncAt: nowIso },
      }));
      pushToast({
        type: 'success',
        title: 'Respaldo guardado en Google Drive',
        detail: 'Combinado de forma segura en Respaldos/cajas_amazon_cbb_sync.json',
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'No se pudo guardar respaldo en Drive',
        detail: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setIsGoogleBusy(false);
    }
  }, [ensureActiveGoogleSession, pushToast]);

  const restoreBackupFromDrive = useCallback(async () => {
    const session = ensureActiveGoogleSession();
    if (!session?.respaldosFolderId) return;
    setIsGoogleBusy(true);
    try {
      const remote = await loadAppStateFromDrive(session.accessToken, session.respaldosFolderId);
      if (!remote) {
        pushToast({
          type: 'warning',
          title: 'Aún no existe un respaldo en tu Google Drive',
          detail: 'Guarda primero un respaldo desde tu PC o celular.',
        });
        return;
      }
      if (remote.modifiedTime) lastRemoteModifiedRef.current = remote.modifiedTime;
      const parsed = JSON.parse(remote.jsonText) as AppState;
      const synced = syncProductsAndSales(parsed.products ?? [], parsed.sales ?? []);
      const restoredState: AppState = {
        ...EMPTY_APP_STATE,
        ...parsed,
        cloudConfig: {
          ...stateRef.current.cloudConfig,
          lastCloudSyncAt: new Date().toISOString(),
        },
        products: synced.products,
        sales: synced.sales,
      };
      suppressAutoSaveRef.current = true;
      lastSavedSignatureRef.current = JSON.stringify({
        boxes: restoredState.boxes,
        products: restoredState.products,
        sales: restoredState.sales,
        clients: restoredState.clients ?? [],
        deletedIds: restoredState.deletedIds,
        paymentQrs: restoredState.cloudConfig.paymentQrs ?? [],
      });
      setState(restoredState);
      pushToast({
        type: 'success',
        title: 'Datos restaurados desde Google Drive',
        detail: `${parsed.boxes?.length ?? 0} cajas • ${synced.products.length} productos • ${synced.sales.length} ventas`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'No se pudo cargar respaldo desde Drive',
        detail: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setIsGoogleBusy(false);
    }
  }, [ensureActiveGoogleSession, pushToast]);

  const fetchDriveBackupRevisions = useCallback(async (): Promise<DriveRevisionSummary[]> => {
    const session = ensureActiveGoogleSession();
    if (!session?.respaldosFolderId) return [];
    setIsGoogleBusy(true);
    try {
      const revs = await listDriveBackupRevisions(
        session.accessToken,
        session.respaldosFolderId,
        25
      );
      if (revs.length === 0) {
        pushToast({
          type: 'warning',
          title: 'No se encontraron revisiones anteriores en Drive',
          detail: 'Verifica si el archivo existe en la Papelera de Drive o usa Recuperar desde Google Sheets.',
        });
      }
      return revs;
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Error leyendo historial de versiones de Drive',
        detail: formatDriveErrorMessage(err, 'Intenta nuevamente.'),
      });
      return [];
    } finally {
      setIsGoogleBusy(false);
    }
  }, [ensureActiveGoogleSession, pushToast]);

  const restoreFromDriveRevision = useCallback(
    async (
      fileId: string,
      revisionId: string,
      mode: 'merge_keep_new_boxes' | 'full_replace'
    ): Promise<boolean> => {
      const session = ensureActiveGoogleSession();
      if (!session?.respaldosFolderId) return false;
      setIsGoogleBusy(true);
      try {
        const parsedRev = await downloadDriveBackupRevision(
          session.accessToken,
          fileId,
          revisionId
        );
        const nowIso = new Date().toISOString();
        let nextState: AppState;

        if (mode === 'full_replace') {
          const synced = syncProductsAndSales(parsedRev.products ?? [], parsedRev.sales ?? []);
          const clientMap = new Map<string, ClientRecord>();
          for (const c of parsedRev.clients ?? []) {
            if (c.nombre?.trim()) clientMap.set(c.nombre.trim().toLowerCase(), c);
          }
          for (const s of synced.sales) {
            const name = s.cliente?.trim();
            if (name && !clientMap.has(name.toLowerCase())) {
              clientMap.set(name.toLowerCase(), {
                id: createId('cli'),
                nombre: name,
                telefono: s.telefono || '',
                updatedAt: nowIso,
              });
            }
          }
          for (const p of synced.products) {
            const name = p.compradorNombre?.trim();
            if (name && !clientMap.has(name.toLowerCase())) {
              clientMap.set(name.toLowerCase(), {
                id: createId('cli'),
                nombre: name,
                telefono: p.compradorTelefono || '',
                updatedAt: nowIso,
              });
            }
          }

          nextState = {
            ...EMPTY_APP_STATE,
            ...parsedRev,
            updatedAt: nowIso,
            updatedBy: session.user.email,
            products: synced.products,
            sales: synced.sales,
            clients: Array.from(clientMap.values()),
            deletedIds: { boxes: [], products: [], sales: [], payments: [], clients: [] },
            cloudConfig: {
              ...stateRef.current.cloudConfig,
              ...parsedRev.cloudConfig,
              googleClientId: stateRef.current.cloudConfig.googleClientId,
              driveFolderId: session.rootFolderId ?? stateRef.current.cloudConfig.driveFolderId,
              lastCloudSyncAt: nowIso,
              lastSyncedByEmail: session.user.email,
            },
          };
        } else {
          // Recommended: restore ALL CAJA-01 products, sales, abonos & clients while keeping new Cajas 02, 03, 04
          const curr = stateRef.current;
          const currBoxCodeById = new Map(curr.boxes.map((b) => [b.id, b.codigo.toUpperCase()]));
          const revBoxCodeById = new Map(
            (parsedRev.boxes ?? []).map((b) => [b.id, b.codigo.toUpperCase()])
          );
          const currCaja01 = curr.boxes.find(
            (b) => b.codigo.toUpperCase() === 'CAJA-01' || b.id === 'box-caja-01'
          );
          const revCaja01 = (parsedRev.boxes ?? []).find(
            (b) => b.codigo.toUpperCase() === 'CAJA-01' || b.id === 'box-caja-01'
          );
          const currCaja01Id = currCaja01?.id ?? revCaja01?.id ?? 'box-caja-01';
          const revCaja01Id = revCaja01?.id ?? currCaja01Id;

          const currCaja01ByCode = new Map(
            curr.products
              .filter((p) => p.boxId === currCaja01Id)
              .map((p) => [p.codigo.toUpperCase(), p])
          );
          const productIdRemap = new Map<string, string>();
          const restoredCaja01Products: Product[] = [];

          for (const rp of parsedRev.products ?? []) {
            const isRevCaja01 =
              rp.boxId === revCaja01Id || revBoxCodeById.get(rp.boxId) === 'CAJA-01';
            if (!isRevCaja01) continue;
            const currMatch = currCaja01ByCode.get(rp.codigo.toUpperCase());
            const restoredId = rp.id || currMatch?.id || createId('prod');
            if (currMatch && currMatch.id !== restoredId) {
              productIdRemap.set(currMatch.id, restoredId);
            }
            restoredCaja01Products.push({
              ...rp,
              id: restoredId,
              boxId: currCaja01Id,
              fotoKey: rp.fotoKey || currMatch?.fotoKey,
              fotoNombre: rp.fotoNombre || currMatch?.fotoNombre,
              updatedAt: nowIso,
            });
          }

          // Keep any brand-new CAJA-01 items added locally if not in revision
          const restoredCodes = new Set(
            restoredCaja01Products.map((p) => p.codigo.toUpperCase())
          );
          for (const cp of currCaja01ByCode.values()) {
            if (!restoredCodes.has(cp.codigo.toUpperCase())) {
              restoredCaja01Products.push(cp);
            }
          }

          // Index revision products for non-CAJA-01 boxes by (boxCode::codigo) to preserve any live sales
          const revOtherLiveByKey = new Map<string, Product>();
          for (const rp of parsedRev.products ?? []) {
            const bCode = revBoxCodeById.get(rp.boxId) || '';
            if (!bCode || bCode === 'CAJA-01') continue;
            const hasLive =
              Boolean(rp.ventaId) ||
              rp.estado !== 'Disponible' ||
              rp.precioVendidoReal > 0 ||
              Boolean(rp.compradorNombre?.trim());
            if (hasLive) {
              revOtherLiveByKey.set(`${bCode}::${rp.codigo.toUpperCase()}`, rp);
            }
          }

          const preservedOtherProducts = curr.products
            .filter((p) => p.boxId !== currCaja01Id)
            .map((cp) => {
              const bCode = currBoxCodeById.get(cp.boxId) || '';
              const revLive = revOtherLiveByKey.get(`${bCode}::${cp.codigo.toUpperCase()}`);
              if (!revLive) return cp;
              if (revLive.id !== cp.id) {
                productIdRemap.set(revLive.id, cp.id);
              }
              const currHasLive =
                Boolean(cp.ventaId) ||
                cp.estado !== 'Disponible' ||
                cp.precioVendidoReal > 0 ||
                Boolean(cp.compradorNombre?.trim());
              if (currHasLive) return cp;
              return {
                ...cp,
                ventaId: revLive.ventaId ?? cp.ventaId,
                estado: revLive.estado,
                precioVendidoReal: revLive.precioVendidoReal,
                compradorNombre: revLive.compradorNombre,
                compradorTelefono: revLive.compradorTelefono,
                montoPagadoParcial: revLive.montoPagadoParcial,
                fechaPagoParcial: revLive.fechaPagoParcial,
                montoSena: revLive.montoSena,
                fechaSena: revLive.fechaSena,
                updatedAt: nowIso,
              };
            });

          const mergedProductsRaw =
            restoredCaja01Products.length > 0
              ? [...restoredCaja01Products, ...preservedOtherProducts]
              : curr.products;

          // Remap & merge sales (uniting abonos by id)
          const saleMap = new Map<string, Sale>();
          for (const cs of curr.sales) {
            saleMap.set(cs.id, cs);
          }
          for (const rs of parsedRev.sales ?? []) {
            const remappedItems: SaleItem[] = (rs.items ?? []).map((it) => ({
              ...it,
              boxId: it.boxId === revCaja01Id ? currCaja01Id : it.boxId,
              productId: productIdRemap.get(it.productId) ?? it.productId,
            }));
            const remappedBoxId = rs.boxId === revCaja01Id ? currCaja01Id : rs.boxId;
            const existing = saleMap.get(rs.id);
            if (!existing) {
              saleMap.set(
                rs.id,
                recalculateSale({
                  ...rs,
                  boxId: remappedBoxId,
                  items: remappedItems,
                  updatedAt: nowIso,
                })
              );
            } else {
              const abMap = new Map<string, PaymentRecord>();
              for (const ab of existing.abonos ?? []) abMap.set(ab.id, ab);
              for (const ab of rs.abonos ?? []) abMap.set(ab.id, ab);
              saleMap.set(
                rs.id,
                recalculateSale({
                  ...existing,
                  ...rs,
                  boxId: remappedBoxId,
                  items: remappedItems.length > 0 ? remappedItems : existing.items,
                  abonos: Array.from(abMap.values()).sort((a, b) => a.fecha.localeCompare(b.fecha)),
                  updatedAt: nowIso,
                })
              );
            }
          }

          const synced = syncProductsAndSales(mergedProductsRaw, Array.from(saleMap.values()));

          // Rebuild clients directory from current + revision + every buyer in sales/products
          const clientMap = new Map<string, ClientRecord>();
          for (const c of curr.clients ?? []) {
            if (c.nombre?.trim()) clientMap.set(c.nombre.trim().toLowerCase(), c);
          }
          for (const c of parsedRev.clients ?? []) {
            const key = c.nombre?.trim().toLowerCase();
            if (key && !clientMap.has(key)) {
              clientMap.set(key, { ...c, updatedAt: nowIso });
            }
          }
          for (const s of synced.sales) {
            const name = s.cliente?.trim();
            if (name && !clientMap.has(name.toLowerCase())) {
              clientMap.set(name.toLowerCase(), {
                id: createId('cli'),
                nombre: name,
                telefono: s.telefono || '',
                updatedAt: nowIso,
              });
            }
          }
          for (const p of synced.products) {
            const name = p.compradorNombre?.trim();
            if (name && !clientMap.has(name.toLowerCase())) {
              clientMap.set(name.toLowerCase(), {
                id: createId('cli'),
                nombre: name,
                telefono: p.compradorTelefono || '',
                updatedAt: nowIso,
              });
            }
          }

          // Remove recovered IDs from deletedIds so future merges never re-delete them
          const recoveredSaleIds = new Set(synced.sales.map((s) => s.id));
          const recoveredProdIds = new Set(synced.products.map((p) => p.id));
          const recoveredClientIds = new Set(Array.from(clientMap.values()).map((c) => c.id));

          nextState = {
            ...curr,
            updatedAt: nowIso,
            updatedBy: session.user.email,
            boxes: curr.boxes.some(
              (b) => b.id === currCaja01Id || b.codigo.toUpperCase() === 'CAJA-01'
            )
              ? curr.boxes
              : revCaja01
                ? [revCaja01, ...curr.boxes]
                : curr.boxes,
            products: synced.products,
            sales: synced.sales,
            clients: Array.from(clientMap.values()),
            deletedIds: {
              boxes: curr.deletedIds?.boxes ?? [],
              products: (curr.deletedIds?.products ?? []).filter((id) => !recoveredProdIds.has(id)),
              sales: (curr.deletedIds?.sales ?? []).filter((id) => !recoveredSaleIds.has(id)),
              payments: curr.deletedIds?.payments ?? [],
              clients: (curr.deletedIds?.clients ?? []).filter((id) => !recoveredClientIds.has(id)),
            },
            cloudConfig: {
              ...curr.cloudConfig,
              lastCloudSyncAt: nowIso,
              lastSyncedByEmail: session.user.email,
            },
          };
        }

        const uploaded = await saveAppStateToDrive(
          session.accessToken,
          session.respaldosFolderId,
          nextState
        );
        if (uploaded.modifiedTime) {
          lastRemoteModifiedRef.current = uploaded.modifiedTime;
        }
        lastSavedSignatureRef.current = JSON.stringify({
          boxes: nextState.boxes,
          products: nextState.products,
          sales: nextState.sales,
          clients: nextState.clients ?? [],
          deletedIds: nextState.deletedIds,
          paymentQrs: nextState.cloudConfig.paymentQrs ?? [],
        });
        suppressAutoSaveRef.current = true;
        setState(nextState);
        setDriveAutoSyncStatus('synced');

        pushToast({
          type: 'success',
          title:
            mode === 'full_replace'
              ? 'Respaldo completo restaurado y guardado en Drive'
              : 'Ventas, Clientes y Caja 01 recuperados con éxito',
          detail: `${nextState.sales.length} ventas • ${nextState.clients?.length ?? 0} clientes • ${nextState.products.length} productos sincronizados en la nube.`,
        });
        return true;
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Error restaurando copia desde Drive',
          detail: formatDriveErrorMessage(err, 'Intenta nuevamente.'),
        });
        return false;
      } finally {
        setIsGoogleBusy(false);
      }
    },
    [ensureActiveGoogleSession, pushToast]
  );

  const restoreFromGoogleSheets = useCallback(
    async (spreadsheetIdOverride?: string): Promise<boolean> => {
      const session = ensureActiveGoogleSession();
      if (!session) return false;
      const targetSheetId = (spreadsheetIdOverride ?? stateRef.current.cloudConfig.spreadsheetId).trim();
      if (!targetSheetId) {
        pushToast({
          type: 'warning',
          title: 'Falta el Google Spreadsheet ID',
          detail: 'Ingresa el ID de tu hoja de Google Sheets en la configuración.',
        });
        return false;
      }
      setIsGoogleBusy(true);
      try {
        const recovered = await loadRecoveryDataFromGoogleSheets(
          session.accessToken,
          targetSheetId
        );
        const curr = stateRef.current;
        const nowIso = new Date().toISOString();

        const saleMap = new Map<string, Sale>(curr.sales.map((s) => [s.id, s]));
        for (const rs of recovered.sales) {
          if (!saleMap.has(rs.id)) {
            saleMap.set(rs.id, rs);
          } else {
            const ex = saleMap.get(rs.id)!;
            const abMap = new Map<string, PaymentRecord>();
            for (const ab of ex.abonos) abMap.set(ab.id, ab);
            for (const ab of rs.abonos) abMap.set(ab.id, ab);
            saleMap.set(
              rs.id,
              recalculateSale({
                ...ex,
                abonos: Array.from(abMap.values()).sort((a, b) => a.fecha.localeCompare(b.fecha)),
                updatedAt: nowIso,
              })
            );
          }
        }

        const snapByKey = new Map(
          recovered.productSnapshots.map((sn) => [
            `${sn.boxId}::${sn.codigo.toUpperCase()}`,
            sn,
          ])
        );
        const mergedProducts = curr.products.map((p) => {
          const snap = snapByKey.get(`${p.boxId}::${p.codigo.toUpperCase()}`);
          if (!snap) return p;
          if (p.estado !== 'Disponible' || p.ventaId) return p;
          if (snap.estado === 'Disponible' && !snap.ventaId && snap.precioVendidoReal <= 0) {
            return p;
          }
          return {
            ...p,
            estado: (snap.estado as ProductStatus) || p.estado,
            precioVendidoReal: snap.precioVendidoReal || p.precioVendidoReal,
            ventaId: snap.ventaId ?? p.ventaId,
            updatedAt: nowIso,
          };
        });

        const synced = syncProductsAndSales(mergedProducts, Array.from(saleMap.values()));

        const clientMap = new Map<string, ClientRecord>();
        for (const c of curr.clients ?? []) {
          if (c.nombre?.trim()) clientMap.set(c.nombre.trim().toLowerCase(), c);
        }
        for (const c of recovered.clients) {
          const key = c.nombre.trim().toLowerCase();
          if (key && !clientMap.has(key)) clientMap.set(key, c);
        }

        const recoveredSaleIds = new Set(synced.sales.map((s) => s.id));
        const nextState: AppState = {
          ...curr,
          updatedAt: nowIso,
          updatedBy: session.user.email,
          products: synced.products,
          sales: synced.sales,
          clients: Array.from(clientMap.values()),
          deletedIds: {
            boxes: curr.deletedIds?.boxes ?? [],
            products: curr.deletedIds?.products ?? [],
            sales: (curr.deletedIds?.sales ?? []).filter((id) => !recoveredSaleIds.has(id)),
            payments: curr.deletedIds?.payments ?? [],
            clients: curr.deletedIds?.clients ?? [],
          },
        };

        if (session.respaldosFolderId) {
          const uploaded = await saveAppStateToDrive(
            session.accessToken,
            session.respaldosFolderId,
            nextState
          );
          if (uploaded.modifiedTime) lastRemoteModifiedRef.current = uploaded.modifiedTime;
        }
        lastSavedSignatureRef.current = JSON.stringify({
          boxes: nextState.boxes,
          products: nextState.products,
          sales: nextState.sales,
          clients: nextState.clients ?? [],
          deletedIds: nextState.deletedIds,
          paymentQrs: nextState.cloudConfig.paymentQrs ?? [],
        });
        suppressAutoSaveRef.current = true;
        setState(nextState);
        pushToast({
          type: 'success',
          title: 'Datos recuperados desde Google Sheets',
          detail: `${recovered.sales.length} ventas y ${recovered.clients.length} clientes integrados sin borrar Cajas 02–04.`,
        });
        return true;
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Error recuperando desde Google Sheets',
          detail: formatDriveErrorMessage(err, 'Verifica el Spreadsheet ID y permisos.'),
        });
        return false;
      } finally {
        setIsGoogleBusy(false);
      }
    },
    [ensureActiveGoogleSession, pushToast]
  );

  const syncGoogleSheets = useCallback(async () => {
    const session = ensureActiveGoogleSession();
    if (!session) return;
    setIsGoogleBusy(true);
    try {
      const result = await syncTablesToGoogleSheets(
        session.accessToken,
        state.cloudConfig.spreadsheetId,
        {
          boxes: state.boxes,
          products: state.products,
          sales: state.sales,
        }
      );
      setState((prev) => ({
        ...prev,
        cloudConfig: {
          ...prev.cloudConfig,
          spreadsheetId: result.spreadsheetId,
          lastCloudSyncAt: new Date().toISOString(),
        },
      }));
      pushToast({
        type: 'success',
        title: 'Tablas sincronizadas en Google Sheets',
        detail: `${result.rowsWritten} filas escritas en Cajas, Productos, Ventas_y_Abonos e Historial_Abonos.`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Error sincronizando Google Sheets',
        detail: err instanceof Error ? err.message : 'Verifica que Google Sheets API esté habilitada.',
      });
    } finally {
      setIsGoogleBusy(false);
    }
  }, [ensureActiveGoogleSession, pushToast, state.boxes, state.cloudConfig.spreadsheetId, state.products, state.sales]);

  const updateCloudConfig = useCallback(
    (patch: Partial<CloudSyncConfig>) => {
      setState((prev) => ({
        ...prev,
        cloudConfig: { ...prev.cloudConfig, ...patch },
      }));
      pushToast({
        type: 'success',
        title: 'Configuración guardada localmente',
      });
    },
    [pushToast]
  );

  const exportJsonBackup = useCallback(() => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `respaldo_cajas_amazon_cbb_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ type: 'success', title: 'Respaldo JSON descargado' });
  }, [pushToast, state]);

  const importJsonBackup = useCallback(
    (jsonText: string) => {
      try {
        const parsed = JSON.parse(jsonText) as AppState;
        if (!Array.isArray(parsed.boxes) || !Array.isArray(parsed.products)) {
          throw new Error('Formato JSON inválido.');
        }
        const nowIso = new Date().toISOString();
        const synced = syncProductsAndSales(parsed.products, parsed.sales ?? []);

        // Deduplicate clients by lowercase trimmed name & auto-add any buyer referenced in sales/products
        const clientMap = new Map<string, ClientRecord>();
        for (const c of parsed.clients ?? []) {
          const cleanName = (c?.nombre ?? '').trim();
          if (!cleanName) continue;
          const key = cleanName.toLowerCase();
          const existing = clientMap.get(key);
          if (!existing) {
            clientMap.set(key, {
              ...c,
              nombre: cleanName,
              telefono: (c.telefono ?? '').trim(),
              notas: c.notas?.trim() || undefined,
              updatedAt: c.updatedAt || nowIso,
            });
          } else {
            clientMap.set(key, {
              ...existing,
              telefono: existing.telefono || (c.telefono ?? '').trim(),
              notas: existing.notas || c.notas?.trim() || undefined,
            });
          }
        }
        for (const s of synced.sales) {
          const cleanName = (s.cliente ?? '').trim();
          if (!cleanName) continue;
          const key = cleanName.toLowerCase();
          const existing = clientMap.get(key);
          if (!existing) {
            clientMap.set(key, {
              id: createId('cli'),
              nombre: cleanName,
              telefono: (s.telefono ?? '').trim(),
              updatedAt: nowIso,
            });
          } else if (!existing.telefono && s.telefono?.trim()) {
            clientMap.set(key, { ...existing, telefono: s.telefono.trim() });
          }
        }
        const dedupedClients = Array.from(clientMap.values());

        // Remove all active imported IDs from deletedIds so Drive sync never re-deletes them
        const activeSaleIds = new Set(synced.sales.map((s) => s.id));
        const activeProdIds = new Set(synced.products.map((p) => p.id));
        const activeBoxIds = new Set(parsed.boxes.map((b) => b.id));
        const activeClientIds = new Set(dedupedClients.map((c) => c.id));
        const cleanedDeletedIds = {
          boxes: (parsed.deletedIds?.boxes ?? []).filter((id) => !activeBoxIds.has(id)),
          products: (parsed.deletedIds?.products ?? []).filter((id) => !activeProdIds.has(id)),
          sales: (parsed.deletedIds?.sales ?? []).filter((id) => !activeSaleIds.has(id)),
          payments: parsed.deletedIds?.payments ?? [],
          clients: (parsed.deletedIds?.clients ?? []).filter((id) => !activeClientIds.has(id)),
        };

        forceOverwriteDriveOnceRef.current = true;
        setState((prev) => ({
          ...EMPTY_APP_STATE,
          ...parsed,
          updatedAt: nowIso,
          products: synced.products,
          sales: synced.sales,
          clients: dedupedClients,
          deletedIds: cleanedDeletedIds,
          cloudConfig: {
            ...prev.cloudConfig,
            ...(parsed.cloudConfig ?? {}),
            googleClientId:
              parsed.cloudConfig?.googleClientId?.trim() || prev.cloudConfig.googleClientId,
            driveFolderId:
              parsed.cloudConfig?.driveFolderId?.trim() || prev.cloudConfig.driveFolderId,
          },
        }));
        pushToast({
          type: 'success',
          title: 'Respaldo JSON restaurado',
          detail: `${parsed.boxes.length} cajas, ${synced.products.length} productos, ${synced.sales.length} ventas y ${dedupedClients.length} clientes.`,
        });
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'No se pudo importar el JSON',
          detail: err instanceof Error ? err.message : 'Verifica el archivo.',
        });
      }
    },
    [pushToast]
  );

  const resetAllLocalData = useCallback(async () => {
    await Promise.all([dataRepo.clearState(), photoStorage.clearAll()]);
    setPhotos(new Map());
    setState({ ...EMPTY_APP_STATE, seededSamplesLoaded: true });
    setSelectedBoxId('ALL');
    pushToast({
      type: 'info',
      title: 'Datos locales reiniciados',
      detail: 'Puedes volver a importar los archivos Excel reales cuando quieras.',
    });
  }, [pushToast]);

  const clearAuditLogs = useCallback(() => {
    setState((prev) => ({ ...prev, auditLogs: [] }));
  }, []);

  const value = useMemo<InventoryContextValue>(
    () => ({
      state,
      photos,
      selectedBoxId,
      setSelectedBoxId,
      activeTab,
      setActiveTab,
      isBooting,
      isImporting,
      toasts,
      dismissToast,
      pushToast,
      saveBox,
      deleteBox,
      saveProduct,
      deleteProduct,
      moveProductsToBox,
      applyBulkDiscount,
      uploadProductPhoto,
      removeProductPhoto,
      savePaymentQr,
      deletePaymentQr,
      savePaymentReceiptPhoto,
      getDefaultCollectorName,
      createSale,
      updateSale,
      addPaymentToSale,
      updatePaymentInSale,
      deletePaymentFromSale,
      toggleSaleDelivered,
      deleteSale,
      updateSaleTotal,
      updateSaleItemPrice,
      updateSaleLoteName,
      appendItemsToExistingSale,
      mergeSalesIntoLote,
      updateSaleBuyer,
      unlinkProductFromSale,
      saveProductWithSaleSync,
      syncOrphanStockBuyersToSales,
      saveClient,
      deleteClient,
      importExcelFile,
      loadWorkspaceSamples,
      exportExcel,
      exportPdf,
      isExportingPdf,
      googleSession,
      lastGoogleEmail,
      isGoogleBusy,
      driveAutoSyncStatus,
      driveExportables,
      photoSyncProgress,
      connectGoogleDrive,
      disconnectGoogleDrive,
      refreshDriveExportables,
      pullLatestFromDrive,
      getSharedInviteLink,
      uploadExcelToDrive,
      uploadPdfToDrive,
      downloadExportableFromDrive,
      syncAllPhotosToDrive,
      saveBackupToDrive,
      restoreBackupFromDrive,
      fetchDriveBackupRevisions,
      restoreFromDriveRevision,
      restoreFromGoogleSheets,
      syncGoogleSheets,
      updateCloudConfig,
      exportJsonBackup,
      importJsonBackup,
      resetAllLocalData,
      clearAuditLogs,
    }),
    [
      state,
      photos,
      selectedBoxId,
      activeTab,
      isBooting,
      isImporting,
      toasts,
      dismissToast,
      pushToast,
      saveBox,
      deleteBox,
      saveProduct,
      deleteProduct,
      moveProductsToBox,
      applyBulkDiscount,
      uploadProductPhoto,
      removeProductPhoto,
      savePaymentQr,
      deletePaymentQr,
      savePaymentReceiptPhoto,
      getDefaultCollectorName,
      createSale,
      updateSale,
      addPaymentToSale,
      updatePaymentInSale,
      deletePaymentFromSale,
      toggleSaleDelivered,
      deleteSale,
      updateSaleTotal,
      updateSaleItemPrice,
      updateSaleLoteName,
      appendItemsToExistingSale,
      mergeSalesIntoLote,
      updateSaleBuyer,
      unlinkProductFromSale,
      saveProductWithSaleSync,
      syncOrphanStockBuyersToSales,
      saveClient,
      deleteClient,
      importExcelFile,
      loadWorkspaceSamples,
      exportExcel,
      exportPdf,
      isExportingPdf,
      googleSession,
      lastGoogleEmail,
      isGoogleBusy,
      driveAutoSyncStatus,
      driveExportables,
      photoSyncProgress,
      connectGoogleDrive,
      disconnectGoogleDrive,
      refreshDriveExportables,
      pullLatestFromDrive,
      getSharedInviteLink,
      uploadExcelToDrive,
      uploadPdfToDrive,
      downloadExportableFromDrive,
      syncAllPhotosToDrive,
      saveBackupToDrive,
      restoreBackupFromDrive,
      fetchDriveBackupRevisions,
      restoreFromDriveRevision,
      restoreFromGoogleSheets,
      syncGoogleSheets,
      updateCloudConfig,
      exportJsonBackup,
      importJsonBackup,
      resetAllLocalData,
      clearAuditLogs,
    ]
  );

  return <InventoryContext.Provider value={value}>{children}</InventoryContext.Provider>;
};

export function useInventory() {
  const ctx = useContext(InventoryContext);
  if (!ctx) throw new Error('useInventory debe usarse dentro de InventoryProvider');
  return ctx;
}
