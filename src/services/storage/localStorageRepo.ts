import { AppState } from '../../types/inventory';
import { IDataRepository, StorageProviderMeta } from './interfaces';

const STORAGE_KEY = 'amazon_cbb_inventory_state_v1';

export class LocalStorageDataRepository implements IDataRepository {
  getMeta(): StorageProviderMeta {
    return {
      id: 'local',
      name: 'Almacenamiento Local (localStorage)',
      description: 'Persistencia inmediata en el navegador para Cajas, Productos y Ventas_y_Abonos.',
      isConnected: true,
    };
  }

  async loadState(): Promise<AppState | null> {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as AppState;
      if (!parsed || !Array.isArray(parsed.boxes) || !Array.isArray(parsed.products)) {
        return null;
      }
      return parsed;
    } catch (err) {
      console.error('Error leyendo localStorage:', err);
      return null;
    }
  }

  async saveState(state: AppState): Promise<void> {
    try {
      const toPersist: AppState = {
        ...state,
        cloudConfig: {
          ...state.cloudConfig,
          lastLocalSaveAt: new Date().toISOString(),
        },
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(toPersist));
    } catch (err) {
      console.error('Error guardando en localStorage:', err);
      throw err;
    }
  }

  async clearState(): Promise<void> {
    window.localStorage.removeItem(STORAGE_KEY);
  }
}

export function getLocalStorageUsageBytes(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) ?? '';
    return new Blob([raw]).size;
  } catch {
    return 0;
  }
}
