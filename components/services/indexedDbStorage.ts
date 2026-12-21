/**
 * Adaptador de Almacenamiento Local-First en IndexedDB con fallback automático a localStorage.
 * Cero dependencias externas, asíncrono y tolerante a modos privados.
 * Origen: AtlasGymBackofficeFrontend (abstraído para reutilización global).
 */

export interface AsyncKeyValueStorage {
  getItem: (name: string) => Promise<string | null>;
  setItem: (name: string, value: string) => Promise<void>;
  removeItem: (name: string) => Promise<void>;
}

export function createIndexedDbStorage(
  dbName = 'app_local_storage_v1',
  storeName = 'app_state'
): AsyncKeyValueStorage {
  function openDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      if (typeof window === 'undefined' || !window.indexedDB) {
        return reject(new Error('IndexedDB no soportado en este entorno'));
      }

      const request = window.indexedDB.open(dbName, 1);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName);
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  return {
    async getItem(name: string): Promise<string | null> {
      try {
        const db = await openDB();
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, 'readonly');
          const store = tx.objectStore(storeName);
          const req = store.get(name);
          req.onsuccess = () => resolve(req.result !== undefined ? String(req.result) : null);
          req.onerror = () => reject(req.error);
        });
      } catch (e) {
        console.warn('[IndexedDB] Fallback lectura desde localStorage:', e);
        return typeof window !== 'undefined' ? window.localStorage.getItem(name) : null;
      }
    },

    async setItem(name: string, value: string): Promise<void> {
      try {
        const db = await openDB();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readwrite');
          const store = tx.objectStore(storeName);
          const req = store.put(value, name);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        });
      } catch (e) {
        console.warn('[IndexedDB] Fallback escritura en localStorage:', e);
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(name, value);
        }
      }
    },

    async removeItem(name: string): Promise<void> {
      try {
        const db = await openDB();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readwrite');
          const store = tx.objectStore(storeName);
          const req = store.delete(name);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        });
      } catch {
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem(name);
        }
      }
    }
  };
}

export const indexedDbStorage = createIndexedDbStorage();
