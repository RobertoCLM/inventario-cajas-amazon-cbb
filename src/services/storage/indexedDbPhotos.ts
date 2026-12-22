import { IPhotoStorage, StorageProviderMeta, StoredPhotoRecord } from './interfaces';

const DB_NAME = 'amazon_cbb_photos_db';
const DB_VERSION = 1;
const STORE_NAME = 'product_photos';

export class IndexedDbPhotoStorage implements IPhotoStorage {
  private memoryFallback = new Map<string, StoredPhotoRecord>();

  getMeta(): StorageProviderMeta {
    return {
      id: 'local',
      name: 'Repositorio Local de Fotos (IndexedDB + Compresión WebP)',
      description:
        'Guarda fotos comprimidas por código de producto sin saturar localStorage; listo para migrar a Google Drive.',
      isConnected: true,
    };
  }

  private openDb(): Promise<IDBDatabase | null> {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('indexedDB' in window)) {
        resolve(null);
        return;
      }
      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async savePhoto(record: StoredPhotoRecord): Promise<StoredPhotoRecord> {
    this.memoryFallback.set(record.key, record);
    const db = await this.openDb();
    if (!db) return record;

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve(record);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  }

  async getPhoto(key: string): Promise<StoredPhotoRecord | null> {
    const db = await this.openDb();
    if (!db) return this.memoryFallback.get(key) ?? null;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as StoredPhotoRecord) ?? this.memoryFallback.get(key) ?? null);
      };
      req.onerror = () => {
        db.close();
        resolve(this.memoryFallback.get(key) ?? null);
      };
    });
  }

  async getAllPhotos(): Promise<Map<string, StoredPhotoRecord>> {
    const db = await this.openDb();
    if (!db) return new Map(this.memoryFallback);

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        const map = new Map<string, StoredPhotoRecord>();
        for (const item of (req.result as StoredPhotoRecord[]) ?? []) {
          map.set(item.key, item);
        }
        resolve(map);
      };
      req.onerror = () => {
        db.close();
        resolve(new Map(this.memoryFallback));
      };
    });
  }

  async deletePhoto(key: string): Promise<void> {
    this.memoryFallback.delete(key);
    const db = await this.openDb();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  }

  async clearAll(): Promise<void> {
    this.memoryFallback.clear();
    const db = await this.openDb();
    if (!db) return;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  }

  async getStats(): Promise<{ count: number; totalBytes: number }> {
    const all = await this.getAllPhotos();
    let totalBytes = 0;
    all.forEach((p) => {
      totalBytes += p.sizeBytes;
    });
    return { count: all.size, totalBytes };
  }
}

export function buildCanonicalPhotoKey(boxCode: string, productCode: string): string {
  const cleanBox = boxCode.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanProd = productCode.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${cleanBox}/${cleanProd}`;
}
