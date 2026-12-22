import { AppState, Box, Product, Sale } from '../../types/inventory';

export interface StorageProviderMeta {
  id: 'local' | 'google_workspace';
  name: string;
  description: string;
  isConnected: boolean;
}

/**
 * Decoupled Tabular Repository interface.
 * Active implementation: LocalStorageDataRepository.
 * Planned cloud implementation: GoogleSheetsDataRepository (Google Sheets API v4).
 */
export interface IDataRepository {
  getMeta(): StorageProviderMeta;
  loadState(): Promise<AppState | null>;
  saveState(state: AppState): Promise<void>;
  clearState(): Promise<void>;
  /** Granular sync hooks designed for Google Sheets batchUpdate */
  syncTables?(payload: { boxes: Box[]; products: Product[]; sales: Sale[] }): Promise<{
    syncedAt: string;
    rowsWritten: number;
  }>;
}

export interface StoredPhotoRecord {
  key: string; // Canonical key: "{boxCode}/{productCode}" (matches Google Drive folder structure)
  boxCode: string;
  productCode: string;
  fileName: string;
  dataUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
  updatedAt: string;
}

/**
 * Decoupled Photo Storage interface.
 * Active implementation: IndexedDbPhotoStorage (with client-side Canvas compression).
 * Planned cloud implementation: GoogleDrivePhotoStorage (Google Drive API v3 folder per box/code).
 */
export interface IPhotoStorage {
  getMeta(): StorageProviderMeta;
  savePhoto(record: StoredPhotoRecord): Promise<StoredPhotoRecord>;
  getPhoto(key: string): Promise<StoredPhotoRecord | null>;
  getAllPhotos(): Promise<Map<string, StoredPhotoRecord>>;
  deletePhoto(key: string): Promise<void>;
  clearAll(): Promise<void>;
  getStats(): Promise<{ count: number; totalBytes: number }>;
}
