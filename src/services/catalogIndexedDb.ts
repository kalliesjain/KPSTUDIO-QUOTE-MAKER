import { GroheProduct } from '../types';
import { sanitizeProductRecord } from '../utils/productSanitizer';
import { normalizeCode } from '../utils/productSearch';

const DB_NAME = 'kp_studio_catalog_db_v1';
const DB_VERSION = 1;
const STORE_NAME = 'products';

let dbInstancePromise: Promise<IDBDatabase | null> | null = null;

function getDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (!dbInstancePromise) {
    dbInstancePromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'skuCode' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          console.warn('[IndexedDB Catalog] Failed to open database:', req.error);
          resolve(null);
        };
      } catch (err) {
        console.warn('[IndexedDB Catalog] Error opening IndexedDB:', err);
        resolve(null);
      }
    });
  }
  return dbInstancePromise;
}

/**
 * Loads all locally cached products from IndexedDB.
 */
export async function loadCatalogFromIndexedDb(): Promise<GroheProduct[]> {
  try {
    const db = await getDb();
    if (!db) return [];

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();

        req.onsuccess = () => {
          const rawList = req.result || [];
          const cleanList: GroheProduct[] = [];
          const seen = new Set<string>();

          for (const item of rawList) {
            const { clean } = sanitizeProductRecord(item);
            if (clean) {
              const key = normalizeCode(clean.skuCode);
              if (key && !seen.has(key)) {
                seen.add(key);
                cleanList.push(clean);
              }
            }
          }
          resolve(cleanList);
        };

        req.onerror = () => {
          console.warn('[IndexedDB Catalog] Error fetching products:', req.error);
          resolve([]);
        };
      } catch (txErr) {
        console.warn('[IndexedDB Catalog] Transaction error:', txErr);
        resolve([]);
      }
    });
  } catch (err) {
    console.warn('[IndexedDB Catalog] loadCatalog error:', err);
    return [];
  }
}

/**
 * Saves or updates products in IndexedDB (non-destructive; does not purge on storage limits).
 */
export async function saveCatalogToIndexedDb(products: GroheProduct[]): Promise<number> {
  if (!products || products.length === 0) return 0;
  try {
    const db = await getDb();
    if (!db) return 0;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);

        let savedCount = 0;
        for (const item of products) {
          const { clean } = sanitizeProductRecord(item);
          if (clean && clean.skuCode) {
            store.put(clean);
            savedCount++;
          }
        }

        tx.oncomplete = () => resolve(savedCount);
        tx.onerror = () => {
          console.warn('[IndexedDB Catalog] Save transaction error:', tx.error);
          resolve(0);
        };
      } catch (txErr) {
        console.warn('[IndexedDB Catalog] Save error:', txErr);
        resolve(0);
      }
    });
  } catch (err) {
    console.warn('[IndexedDB Catalog] saveCatalog error:', err);
    return 0;
  }
}

/**
 * Replaces the entire IndexedDB catalog with a new clean list.
 */
export async function replaceCatalogInIndexedDb(products: GroheProduct[]): Promise<number> {
  try {
    const db = await getDb();
    if (!db) return 0;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.clear();

        let savedCount = 0;
        for (const item of products) {
          const { clean } = sanitizeProductRecord(item);
          if (clean && clean.skuCode) {
            store.put(clean);
            savedCount++;
          }
        }

        tx.oncomplete = () => resolve(savedCount);
        tx.onerror = () => {
          console.warn('[IndexedDB Catalog] Replace transaction error:', tx.error);
          resolve(0);
        };
      } catch (txErr) {
        console.warn('[IndexedDB Catalog] Replace error:', txErr);
        resolve(0);
      }
    });
  } catch (err) {
    console.warn('[IndexedDB Catalog] replaceCatalog error:', err);
    return 0;
  }
}

/**
 * Clears products in IndexedDB.
 */
export async function clearCatalogInIndexedDb(): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (_) {
        resolve();
      }
    });
  } catch (_) {}
}
