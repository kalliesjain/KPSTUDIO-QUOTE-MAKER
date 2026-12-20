import { GroheProduct, TilePricingUnit } from '../types';
import { normalizeCode } from '../utils/productSearch';
import { sanitizeProductRecord } from '../utils/productSanitizer';
import { buildTileCatalogProduct, inferSqftPerBoxFromSize } from '../utils/tilePresets';
import { getCachedSkuPhoto } from './productPhotoService';
import { saveProductsToFirestore, clearAllFirestoreProducts, setCatalogLastSyncIso, clearCatalogLastSyncIso } from './firestoreService';
import { 
  loadCatalogFromIndexedDb, 
  saveCatalogToIndexedDb, 
  clearCatalogInIndexedDb 
} from './catalogIndexedDb';

const IMPORTED_PRODUCTS_STORAGE_KEY = 'kp_studio_custom_imported_products_v1';

let firestoreProductsCache: GroheProduct[] = [];

// Auto-load IndexedDB catalog on startup to guarantee instant product availability
export async function initCatalogStorage(): Promise<GroheProduct[]> {
  try {
    const localDbProducts = await loadCatalogFromIndexedDb();
    if (localDbProducts.length > 0) {
      const mergedMap = new Map<string, GroheProduct>();
      for (const p of localDbProducts) {
        const key = normalizeCode(p.skuCode);
        if (key) mergedMap.set(key, p);
      }
      for (const p of firestoreProductsCache) {
        const key = normalizeCode(p.skuCode);
        if (key) mergedMap.set(key, p);
      }
      firestoreProductsCache = Array.from(mergedMap.values());
      notifyProductsUpdate();
      return firestoreProductsCache;
    }
  } catch (e) {
    console.warn('[Catalog Storage] IndexedDB load notice:', e);
  }
  return firestoreProductsCache;
}

if (typeof window !== 'undefined') {
  initCatalogStorage().catch(() => {});
}

type ProductsListener = (products: GroheProduct[]) => void;
const productsListeners = new Set<ProductsListener>();

export type CatalogSyncState = 'idle' | 'syncing' | 'ready' | 'quota_exceeded' | 'error';
let catalogSyncState: CatalogSyncState = 'idle';
const syncStateListeners = new Set<(state: CatalogSyncState) => void>();

export function getCatalogSyncState(): CatalogSyncState {
  return catalogSyncState;
}

export function setCatalogSyncState(state: CatalogSyncState): void {
  catalogSyncState = state;
  syncStateListeners.forEach((listener) => {
    try {
      listener(state);
    } catch (_) {}
  });
}

export function subscribeToCatalogSyncState(listener: (state: CatalogSyncState) => void): () => void {
  syncStateListeners.add(listener);
  listener(catalogSyncState);
  return () => {
    syncStateListeners.delete(listener);
  };
}

/**
 * Subscribes to catalog updates across Firestore syncs, local imports, and audits.
 */
export function subscribeToProductsUpdate(listener: ProductsListener): () => void {
  productsListeners.add(listener);
  // Immediately notify listener with current cached list
  listener(getAllGroheProducts());
  return () => {
    productsListeners.delete(listener);
  };
}

/**
 * Dispatches catalog updates to all subscribed components.
 */
export function notifyProductsUpdate(): void {
  const currentCatalog = getAllGroheProducts();
  productsListeners.forEach(listener => {
    try {
      listener(currentCatalog);
    } catch (e) {
      console.error("Products listener error:", e);
    }
  });
}

/**
 * Updates the in-memory cache of Firestore products.
 * Persists products to local IndexedDB to survive restarts & cloud quota exhaustion.
 */
export function setFirestoreProductsCache(products: GroheProduct[]): void {
  const cleanList: GroheProduct[] = [];
  for (const p of products) {
    const { clean } = sanitizeProductRecord(p);
    if (clean) cleanList.push(clean);
  }
  if (cleanList.length > 0) {
    firestoreProductsCache = cleanList;
    saveCatalogToIndexedDb(cleanList).catch(() => {});
  } else if (products.length === 0 && firestoreProductsCache.length === 0) {
    firestoreProductsCache = [];
  }
  notifyProductsUpdate();
}

/**
 * Gets the current in-memory cache of Firestore products.
 */
export function getFirestoreProductsCache(): GroheProduct[] {
  return firestoreProductsCache;
}

/**
 * Safely cleans up oversized legacy application caches from localStorage (e.g. legacy photo cache)
 * without touching Firestore SDK internal multi-tab keys.
 */
export function cleanupStorageQuota(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const legacyPhotos = localStorage.getItem('kp_studio_sku_photos_cache_v2');
      // If legacy photo cache exceeds 500KB, remove it since photos are now stored in Firestore / Firebase Storage
      if (legacyPhotos && legacyPhotos.length > 500000) {
        localStorage.removeItem('kp_studio_sku_photos_cache_v2');
      }
    }
  } catch (e) {
    console.warn('[Storage Guard] Cleanup warning:', e);
  }
}

/**
 * Retrieves custom imported CSV products from local storage (automatically deduplicated by SKU).
 * Filters out and repairs corrupted records or placeholder stubs.
 */
export function getImportedProducts(): GroheProduct[] {
  try {
    const data = localStorage.getItem(IMPORTED_PRODUCTS_STORAGE_KEY);
    if (data) {
      const parsed: GroheProduct[] = JSON.parse(data);
      if (Array.isArray(parsed)) {
        const uniqueMap = new Map<string, GroheProduct>();
        let hadRepairs = false;

        for (const item of parsed) {
          const { clean, wasCorrupted } = sanitizeProductRecord(item);
          if (clean) {
            const key = normalizeCode(clean.skuCode);
            if (key && !uniqueMap.has(key)) {
              if (wasCorrupted) hadRepairs = true;
              uniqueMap.set(key, clean);
            }
          } else {
            hadRepairs = true;
          }
        }

        const cleanedList = Array.from(uniqueMap.values());
        if (hadRepairs) {
          saveImportedProducts(cleanedList);
        }
        return cleanedList;
      }
    }
  } catch (e) {
    console.error('Failed to load imported products from storage', e);
  }
  return [];
}

/**
 * Saves imported products to local storage (strictly sanitized and deduplicated by SKU).
 * Caps storage to avoid exceeding browser 5MB localStorage limit; full catalog lives in Firestore.
 */
export function saveImportedProducts(products: GroheProduct[]): void {
  try {
    const uniqueMap = new Map<string, GroheProduct>();
    for (const item of products) {
      const { clean } = sanitizeProductRecord(item);
      if (clean) {
        const key = normalizeCode(clean.skuCode);
        if (key) {
          uniqueMap.set(key, clean);
        }
      }
    }
    const deduped = Array.from(uniqueMap.values());
    
    // Save to IndexedDB (safe for 10,000+ SKUs, no 5MB quota restrictions)
    if (deduped.length > 0) {
      saveCatalogToIndexedDb(deduped).catch(() => {});
      
      // Update in-memory firestoreProductsCache immediately so UI updates in real time
      const currentMap = new Map(firestoreProductsCache.map(p => [normalizeCode(p.skuCode), p]));
      deduped.forEach(p => {
        const key = normalizeCode(p.skuCode);
        if (key) currentMap.set(key, p);
      });
      firestoreProductsCache = Array.from(currentMap.values());
    }

    // Keep up to 100 items in localStorage for synchronous fallback
    try {
      if (deduped.length <= 100) {
        localStorage.setItem(IMPORTED_PRODUCTS_STORAGE_KEY, JSON.stringify(deduped));
      }
    } catch (_) {}

    notifyProductsUpdate();
  } catch (e) {
    console.warn('Could not save products to storage:', e);
  }
}

/**
 * Saves products directly to Firestore database in chunks and keeps in-memory catalog updated.
 */
export async function syncProductsToFirestore(
  products: GroheProduct[], 
  onProgress?: (saved: number, total: number) => void
): Promise<{ count: number; error?: string }> {
  // Sanitize all products first
  const cleanProducts: GroheProduct[] = [];
  for (const p of products) {
    const { clean } = sanitizeProductRecord(p);
    if (clean) cleanProducts.push(clean);
  }

  // Update in-memory catalog and IndexedDB FIRST so products are IMMEDIATELY available,
  // while preserving existing photo/feature metadata on updated SKUs.
  const currentCatalog = getAllGroheProducts();
  const existingMap = new Map(currentCatalog.map(p => [normalizeCode(p.skuCode), p]));
  const enrichedProducts: GroheProduct[] = cleanProducts.map(p => {
    const key = normalizeCode(p.skuCode);
    const existing = key ? existingMap.get(key) : undefined;
    if (!existing) return p;
    return {
      ...p,
      hasPhoto: p.hasPhoto ?? existing.hasPhoto,
      imageUrl: p.imageUrl || existing.imageUrl,
      features: (p.features && p.features.length > 0) ? p.features : existing.features,
      finish: p.finish || existing.finish,
    };
  });

  enrichedProducts.forEach(p => {
    const key = normalizeCode(p.skuCode);
    if (key) existingMap.set(key, p);
  });
  const merged = Array.from(existingMap.values());
  firestoreProductsCache = merged;
  await saveCatalogToIndexedDb(enrichedProducts);
  notifyProductsUpdate();

  // Sync to cloud database in batches
  const result = await saveProductsToFirestore(enrichedProducts, onProgress);
  if (result.count > 0) {
    // Advance sync cursor without re-reading the entire 7,000+ SKU collection
    setCatalogLastSyncIso(new Date().toISOString());
  }
  return result;
}

/**
 * Additive product import: NEVER purges the catalog or other brands.
 * Inserts or updates products matching by SKU code, leaving all other brands completely untouched.
 */
export async function clearAndReimportFirestoreCatalog(
  products: GroheProduct[],
  onProgress?: (saved: number, total: number) => void
): Promise<{ count: number; error?: string }> {
  return syncProductsToFirestore(products, onProgress);
}

export const importProductsAdditive = clearAndReimportFirestoreCatalog;

/**
 * Gets the merged full product list exclusively from:
 * 1. Custom locally imported products (from localStorage)
 * 2. Firestore cloud database products
 * 
 * Guaranteed zero hardcoded mock products or fabricated placeholder data.
 */
export function getAllGroheProducts(): GroheProduct[] {
  const customList = getImportedProducts();
  const skuSet = new Set<string>();
  const combined: GroheProduct[] = [];

  // 1. Custom imported products (highest priority local cache)
  for (const prod of customList) {
    const { clean } = sanitizeProductRecord(prod);
    if (clean) {
      const normKey = normalizeCode(clean.skuCode);
      if (normKey && !skuSet.has(normKey)) {
        skuSet.add(normKey);
        const photoUrl = clean.imageUrl || getCachedSkuPhoto(clean.skuCode);
        combined.push(photoUrl ? { ...clean, imageUrl: photoUrl } : clean);
      }
    }
  }

  // 2. Products from Firestore cloud database & IndexedDB
  for (const prod of firestoreProductsCache) {
    const { clean } = sanitizeProductRecord(prod);
    if (clean) {
      const normKey = normalizeCode(clean.skuCode);
      if (normKey && !skuSet.has(normKey)) {
        skuSet.add(normKey);
        const photoUrl = clean.imageUrl || getCachedSkuPhoto(clean.skuCode);
        combined.push(photoUrl ? { ...clean, imageUrl: photoUrl } : clean);
      }
    }
  }

  return combined;
}

export function isTileCatalogProduct(prod: GroheProduct | null | undefined): boolean {
  if (!prod) return false;
  return String(prod.productTypeGroup || '').toUpperCase() === 'TILES';
}

export function getBathwareProducts(): GroheProduct[] {
  return getAllGroheProducts().filter(
    p => !isTileCatalogProduct(p) && (!Array.isArray(p.divisions) || p.divisions.includes('bathware'))
  );
}

/**
 * Returns products stored once in public.products that are shared into the Tiles division
 * (e.g. CARYSIL sinks, kitchen faucets, accessories, disposers, and appliances).
 */
export function getSharedProductsForTiles(): GroheProduct[] {
  return getAllGroheProducts().filter(
    p => !isTileCatalogProduct(p) && Array.isArray(p.divisions) && p.divisions.includes('tiles')
  );
}

export function getTilesProducts(): GroheProduct[] {
  return getAllGroheProducts().filter(p => isTileCatalogProduct(p));
}

/**
 * Clears custom imported CSV products from local storage and IndexedDB.
 */
export function clearImportedProducts(): void {
  try {
    localStorage.removeItem(IMPORTED_PRODUCTS_STORAGE_KEY);
  } catch (_) {}
  clearCatalogLastSyncIso();
  clearCatalogInIndexedDb().catch(() => {});
  firestoreProductsCache = [];
  notifyProductsUpdate();
}

/**
 * Normalizes price segment string directly from the input; NEVER defaults to G3 or mutates custom segments like AST.
 */
export function formatPriceSegment(rawSeg: any): string {
  if (rawSeg === null || rawSeg === undefined) return '';
  const s = String(rawSeg).trim();
  if (!s) return '';
  const upper = s.toUpperCase();

  // Exact American Standard segment matches
  if (upper === 'AS' || upper === 'AMERICAN STANDARD' || upper === 'AMERICAN_STANDARD' || upper === 'AMSTD') {
    return 'AS';
  }
  // Exact Astral segment matches
  if (upper === 'AST' || upper === 'ASTRAL' || upper === 'ASTR') {
    return 'AST';
  }
  // Grohe numeric tier (1-7 -> G1-G7)
  if (/^[1-7]$/.test(upper)) {
    return `G${upper}`;
  }
  if (/^G[1-7]$/.test(upper)) {
    return upper;
  }
  // Word boundary match for G1-G7
  const gMatch = upper.match(/\bG[1-7]\b/);
  if (gMatch) {
    return gMatch[0];
  }

  // Preserve authentic raw segment code (e.g. "AST", "PREMIUM", "LUXURY", etc.)
  return s;
}

/**
 * Accurately determines brand directly from row data (or filename hint), never from UI state.
 */
export function detectBrandFromRow(
  rawBrandVal: any,
  priceSegment: string,
  sku: string,
  desc: string,
  fileName?: string
): string {
  // 1. Explicit Brand column takes absolute top priority
  const rawB = String(rawBrandVal || '').trim();
  if (rawB && rawB.toLowerCase() !== 'undefined' && rawB.toLowerCase() !== 'null' && rawB !== '-') {
    const bUpper = rawB.toUpperCase();
    if (bUpper === 'GROHE') return 'GROHE';
    if (bUpper === 'AMERICAN STANDARD' || bUpper === 'AMERICANSTANDARD' || bUpper === 'AMSTD' || bUpper === 'AS') return 'American Standard';
    if (bUpper === 'ASTRAL' || bUpper === 'AST') return 'Astral';
    return rawB; // Supports any new brand dynamically
  }

  const segUpper = String(priceSegment || '').trim().toUpperCase();
  const descUpper = String(desc || '').toUpperCase();
  const skuUpper = String(sku || '').toUpperCase();
  const fileUpper = String(fileName || '').toUpperCase();

  // 2. Astral detection (faucets AF*, sanitaryware AS[A-Z]{2}\d*, spares RM[A-Z]{2}\d*, AST-*)
  if (
    segUpper === 'AST' ||
    segUpper.includes('ASTRAL') ||
    skuUpper.startsWith('AF') ||
    /^AS[A-Z]{2}\d+/.test(skuUpper) ||
    /^RM[A-Z]{2}\d+/.test(skuUpper) ||
    skuUpper.startsWith('AST-') ||
    skuUpper.startsWith('ASTRAL') ||
    descUpper.includes('ASTRAL') ||
    fileUpper.includes('ASTRAL')
  ) {
    return 'Astral';
  }

  // 3. American Standard detection
  if (
    segUpper === 'AS' ||
    descUpper.includes('AMERICAN STANDARD') ||
    descUpper.includes('AMERICANSTANDARD') ||
    skuUpper.startsWith('CLCN') ||
    skuUpper.startsWith('FFAS') ||
    skuUpper.startsWith('CF-') ||
    skuUpper.startsWith('WP-') ||
    fileUpper.includes('AMERICAN') ||
    fileUpper.includes('AMSTD')
  ) {
    return 'American Standard';
  }

  // 4. GROHE detection
  if (
    /^G[1-7]$/.test(segUpper) ||
    descUpper.includes('GROHE') ||
    fileUpper.includes('GROHE')
  ) {
    return 'GROHE';
  }

  return 'GROHE';
}

/**
 * CSV Parser function to parse CSV/TSV/DSV text files into GroheProduct array.
 * Automatically identifies columns for SKU Code, Description, MRP, DP, Design Group, Product Type, Origin, Status.
 * Robust against Excel decimal formats (e.g. 26662000.0), UTF-8 BOMs, and varied column header names.
 */
export function parseCsvProductList(csvText: string, fileName?: string): { products: GroheProduct[]; count: number; errors: string[] } {
  const errors: string[] = [];
  if (!csvText || !csvText.trim()) {
    return { products: [], count: 0, errors: ['CSV file is empty.'] };
  }

  // Strip leading UTF-8 BOM if present
  const cleanText = csvText.replace(/^\uFEFF/, '').trim();
  if (!cleanText) {
    return { products: [], count: 0, errors: ['CSV file is empty.'] };
  }

  // RFC-4180 CSV/TSV parser that preserves multi-line quoted headers/cells (e.g. "Price Segment\nFY'24")
  const parseCsvRows = (text: string, sep: string): string[][] => {
    const parsedRows: string[][] = [];
    let currentRow: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const nextChar = i + 1 < text.length ? text[i + 1] : '';

      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          current += '"';
          i++;
        } else if (!inQuotes && (current.length === 0 || text[i - 1] === sep || text[i - 1] === '\n' || text[i - 1] === '\r')) {
          inQuotes = true;
        } else if (inQuotes && (nextChar === sep || nextChar === '\r' || nextChar === '\n' || i === text.length - 1)) {
          inQuotes = false;
        } else {
          current += '"';
        }
      } else if (char === sep && !inQuotes) {
        currentRow.push(current.trim().replace(/^"|"$/g, ''));
        current = '';
      } else if ((char === '\r' || char === '\n') && !inQuotes) {
        if (char === '\r' && nextChar === '\n') i++;
        currentRow.push(current.trim().replace(/^"|"$/g, ''));
        if (currentRow.some(cell => cell.length > 0)) {
          parsedRows.push(currentRow);
        }
        currentRow = [];
        current = '';
      } else {
        current += char;
      }
    }

    currentRow.push(current.trim().replace(/^"|"$/g, ''));
    if (currentRow.some(cell => cell.length > 0)) {
      parsedRows.push(currentRow);
    }
    return parsedRows;
  };

  // Detect delimiter from sample before header
  const headerSample = cleanText.slice(0, 2000);
  let delimiter = ',';
  if (headerSample.includes('\t') && !headerSample.includes(',')) delimiter = '\t';
  else if (headerSample.includes(';') && !headerSample.includes(',')) delimiter = ';';

  const rows = parseCsvRows(cleanText, delimiter);
  if (rows.length === 0) {
    return { products: [], count: 0, errors: ['No valid rows found in CSV.'] };
  }

  // Locate actual header row (skipping banner titles or blank lookup templates)
  let headerRowIdx = 0;
  for (let r = 0; r < Math.min(200, rows.length); r++) {
    const joined = rows[r].map(h => h.toLowerCase().replace(/[^a-z0-9]/g, '')).join('|');
    const hasCoreCols =
      (joined.includes('material') || joined.includes('sku') || joined.includes('code')) &&
      (joined.includes('mrp') || joined.includes('matdesc') || joined.includes('description'));
    if (!hasCoreCols) continue;
    // Skip empty Grohe template blocks whose rows start with "-"
    const nextRow = rows[r + 1];
    if (nextRow && nextRow.filter(c => c === '-').length >= 5) continue;
    headerRowIdx = r;
    break;
  }

  // Analyze headers with strict priority
  const rawHeaders = rows[headerRowIdx];
  const headerRow = rawHeaders.map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  
  let skuIdx = -1;
  let descIdx = -1;
  let brandIdx = -1;
  let mrpIdx = -1;
  let dpIdx = -1;
  let groupIdx = -1;
  let segmentIdx = -1;
  let typeIdx = -1;
  let typeGroupIdx = -1;
  let originIdx = -1;
  let statusIdx = -1;

  // Pass 1: Identify specialized fields first to prevent 'price' in 'pricesegment' from hijacking MRP
  headerRow.forEach((col, idx) => {
    // 0. Brand (e.g. "Brand", "Brand_Name", "Make", "Manufacturer")
    if (/^(brand|brandname|make|manufacturer|company)$/.test(col) || col.includes('brand')) {
      if (brandIdx === -1) brandIdx = idx;
    }
    // 1. Price Segment (e.g. "Price Segment", "Price Segment\nFY'24", "Segment", "Price Tier")
    else if (/^(pricesegment|segment|priceseg|seg|pricingtier|tier|pricecat|pricecategory|segmentgroup|gradesegment)$/.test(col) ||
        (col.includes('segment') && !col.includes('mrp'))) {
      if (segmentIdx === -1) segmentIdx = idx;
    }
    // 2. Collection / Design Group (e.g. "Design Group", "Design Group (a)", "Collection", "Family")
    else if (/^(designgroup|designgroupa|group|collection|family|series|range|prodgroup|productgroup|brandseries)$/.test(col) ||
             col.startsWith('designgroup') ||
             col.includes('collection') || col.includes('family') || col.includes('series') ||
             (col.includes('group') && !col.includes('price') && !col.includes('type'))) {
      if (groupIdx === -1) groupIdx = idx;
    }
    // 3. Dealer Price (DP / DP in INR / Dealer_Price)
    else if (/^(dp|dpinr|dpininr|dealerprice|dealer_price|dealer|netprice|net_price|costprice|cost_price|cost|tradeprice|netrate|shwroomprice)$/.test(col) ||
             col.startsWith('dpin') || col.includes('dealer') || col.includes('netprice') || col.includes('costprice')) {
      if (dpIdx === -1) dpIdx = idx;
    }
    // 4. Description / Name ("Description", "Mat Desc", "Item_Description", "Product_Name")
    else if (/^(desc|description|matdesc|materialdesc|materialdescription|productdescription|itemdescription|itemname|productname|title|details|itemdesc|prodname)$/.test(col) ||
             col.includes('description') || col.includes('productname')) {
      if (descIdx === -1 || col === 'matdesc' || col === 'description') descIdx = idx;
    }
    // 5. Product Type Group / Product Category ("Product Type Group", "Product_Type", "Category")
    else if (/^(producttypegroup|categorygroup|typegroup|prodtypegroup)$/.test(col)) {
      if (typeGroupIdx === -1) typeGroupIdx = idx;
    }
    else if (/^(producttype|type|category|itemcategory|productcategory|subcat|subcategory)$/.test(col) ||
             col.includes('category') || col.includes('producttype')) {
      if (typeIdx === -1) typeIdx = idx;
    }
    // 6. Country of Origin ("Country_of_Origin", "Origin")
    else if (/^(countryoforigin|origin|country|coo|madein)$/.test(col) ||
             col.includes('origin') || col.includes('country')) {
      if (originIdx === -1) originIdx = idx;
    }
    // 7. Status ("Status", "State", "Lifecycle")
    else if (/^(status|state|lifecycle|itemstatus|productstatus)$/.test(col) ||
             col.includes('status') || col.includes('lifecycle')) {
      if (statusIdx === -1) statusIdx = idx;
    }
    // 8. SKU / Article Code ("SKU_Code", "SKU", "Article_No", "Material", "TRIM")
    else if (/^(sku|skucode|partno|partnumber|articleno|articlenumber|itemcode|itemno|matno|material|materialcode|materialno|sapcode|sapno|modelno|model|productcode|code|refno|catno|catalognumber|trim)$/.test(col) ||
             col.includes('sku') || col.includes('article') || col.includes('itemcode') || col.includes('partno')) {
      if (skuIdx === -1 || col === 'material' || col === 'skucode') skuIdx = idx;
    }
  });

  // Pass 2: Identify MRP column (explicit MRP terms, avoiding segment columns)
  headerRow.forEach((col, idx) => {
    if (idx === segmentIdx || idx === groupIdx || idx === dpIdx || idx === descIdx || idx === skuIdx || idx === brandIdx) return;

    if (/^(mrp|listprice|grossprice|retailprice|unitprice|mrp_inr|mrpinr|mrpininr|mrprupees|mrpamount|priceinr|pricers|salesprice|rate|grossrate|mrpnet)$/.test(col) ||
        col.startsWith('mrp') || col.includes('mrp') || col.includes('listprice') || col.includes('grossprice') || col.includes('retailprice')) {
      if (mrpIdx === -1) mrpIdx = idx;
    } else if (mrpIdx === -1 && (col === 'price' || col === 'unitrate' || col === 'amount' || col === 'rate') && idx !== segmentIdx) {
      mrpIdx = idx;
    }
  });

  const hasHeaders = skuIdx !== -1 || descIdx !== -1 || mrpIdx !== -1;
  const startRowIdx = hasHeaders ? headerRowIdx + 1 : 0;
  const sampleRows = rows.slice(startRowIdx, Math.min(startRowIdx + 20, rows.length));

  // Helper to cleanly extract price numbers from strings
  const cleanPrice = (val: any): number => {
    if (val === null || val === undefined) return 0;
    if (typeof val === 'number') return isNaN(val) ? 0 : val;
    let str = String(val).trim();
    if (!str) return 0;

    // Remove currency text and symbols
    str = str.replace(/INR|Rs\.?|₹|\$|€|£/gi, '').trim();
    // Remove thousand commas (e.g. 5,89,700 -> 589700)
    str = str.replace(/,/g, '').trim();

    const num = parseFloat(str);
    return isNaN(num) ? 0 : num;
  };

  // Fallback: If skuIdx was not found via header names, inspect data rows
  if (skuIdx === -1) {
    let bestColIdx = -1;
    let maxMatchCount = -1;
    const numCols = rows[0]?.length || 0;

    for (let c = 0; c < numCols; c++) {
      if (c === descIdx || c === mrpIdx || c === segmentIdx) continue;
      let matchCount = 0;
      for (const row of sampleRows) {
        const val = row[c] ? String(row[c]).trim().replace(/\.0+$/, '') : '';
        const norm = normalizeCode(val);
        if (norm.length >= 4 && norm.length <= 15 && /\d/.test(norm)) {
          matchCount++;
        }
      }
      if (matchCount > maxMatchCount) {
        maxMatchCount = matchCount;
        bestColIdx = c;
      }
    }

    if (bestColIdx !== -1 && maxMatchCount > 0) {
      skuIdx = bestColIdx;
    } else {
      skuIdx = 0;
    }
  }

  // Fallback for Description
  if (descIdx === -1) {
    for (let c = 0; c < (rows[0]?.length || 0); c++) {
      if (c !== skuIdx && c !== mrpIdx && c !== segmentIdx) {
        descIdx = c;
        break;
      }
    }
  }

  const parsedProducts: GroheProduct[] = [];

  for (let i = startRowIdx; i < rows.length; i++) {
    const row = rows[i];
    if (row.length === 0) continue;

    let rawSku = skuIdx >= 0 ? row[skuIdx] || '' : '';
    const rawDesc = descIdx >= 0 ? row[descIdx] || '' : '';
    const rawBrand = brandIdx >= 0 ? row[brandIdx] || '' : '';
    const rawMrp = mrpIdx >= 0 ? row[mrpIdx] || '' : '';
    const rawDp = dpIdx >= 0 ? row[dpIdx] || '' : '';
    const rawGroup = groupIdx >= 0 ? row[groupIdx] || '' : '';
    const rawSegment = segmentIdx >= 0 ? row[segmentIdx] || '' : '';
    const rawType = typeIdx >= 0 ? row[typeIdx] || '' : '';
    const rawTypeGroup = typeGroupIdx >= 0 ? row[typeGroupIdx] || '' : '';
    const rawOrigin = originIdx >= 0 ? row[originIdx] || '' : '';
    const rawStatus = statusIdx >= 0 ? row[statusIdx] || '' : '';

    // Clean SKU code: strip trailing Excel decimals like 26662000.0 or 13252000.00
    rawSku = rawSku.toString().trim().replace(/\.0+$/, '').replace(/\.0+\s*$/, '');

    // Strict validation: Require valid SKU code and Description
    if (!rawSku || rawSku.length < 3 || !rawDesc || rawDesc.length < 2) continue;
    if (rawSku.includes('Selection') || rawSku.startsWith('_') || rawSku.startsWith(',')) continue;

    const mrp = cleanPrice(rawMrp);
    const dp = cleanPrice(rawDp);

    // Skip rows with zero or invalid price
    if (mrp <= 0) continue;

    const formattedSegment = formatPriceSegment(rawSegment);
    const brand = detectBrandFromRow(rawBrand, formattedSegment, rawSku, rawDesc, fileName);
    const fallbackGroup = brand === 'Astral' ? 'Astral Bathware' : brand === 'American Standard' ? 'American Standard' : 'GROHE Collection';

    const rawProduct: GroheProduct = {
      skuCode: rawSku,
      brand: brand,
      description: rawDesc,
      designGroup: rawGroup ? String(rawGroup).trim() : fallbackGroup,
      priceSegment: formattedSegment,
      mrp: mrp,
      dp: dp,
      status: rawStatus.toLowerCase().includes('pruned') ? 'Pruned' : 'Active',
      countryOfOrigin: (originIdx >= 0 && rawOrigin && String(rawOrigin).trim()) ? String(rawOrigin).trim() : undefined,
      productType: String(rawType || '').trim() || 'Sanitaryware',
      productTypeGroup: String(rawTypeGroup || rawType || '').trim() || 'Sanitaryware'
    };

    const { clean } = sanitizeProductRecord(rawProduct);
    if (clean) {
      parsedProducts.push(clean);
    }
  }

  return {
    products: parsedProducts,
    count: parsedProducts.length,
    errors
  };
}

/**
 * Direct Excel (.xlsx / .xls) parser using SheetJS.
 * Reads spreadsheet cells directly into typed objects without string delimiter splitting or quote escaping.
 * Completely immune to quote characters, inch marks (1/2", 24"), embedded commas, or UTF delimiter collisions.
 */
export async function parseExcelProductList(buffer: ArrayBuffer | Uint8Array, fileName?: string): Promise<{ products: GroheProduct[]; count: number; errors: string[] }> {
  const errors: string[] = [];
  try {
    const XLSX = await import('xlsx');
    const workbook = XLSX.read(buffer, { type: 'array' });
    // Select the worksheet containing actual product rows (handles workbooks like Grohe MRP-DP Finder
    // where sheet 0 is a lookup form and sheet 1 "Base File" holds the full price list).
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const findHeaderIdx = (rows: any[][]): number => {
      for (let r = 0; r < Math.min(10, rows.length); r++) {
        const row = rows[r];
        if (!Array.isArray(row)) continue;
        const text = row.map(c => norm(String(c || ''))).join(' ');
        if (
          (text.includes('sku') || text.includes('material') || text.includes('code') || text.includes('matnr')) &&
          (text.includes('desc') || text.includes('mrp'))
        ) {
          return r;
        }
      }
      return 0;
    };

    let rawRows: any[][] = [];
    let headerRowIdx = 0;
    let bestScore = -1;

    for (const sheetName of workbook.SheetNames) {
      const worksheet = workbook.Sheets[sheetName];
      if (!worksheet) continue;
      const candidateRows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1, defval: '' });
      if (!candidateRows || candidateRows.length < 2) continue;
      const candHeaderIdx = findHeaderIdx(candidateRows);
      // Sample up to 25 data rows after header to reject "-" placeholder finder sheets
      let validDataRows = 0;
      const sampleEnd = Math.min(candidateRows.length, candHeaderIdx + 26);
      for (let r = candHeaderIdx + 1; r < sampleEnd; r++) {
        const row = candidateRows[r];
        if (!Array.isArray(row)) continue;
        const nonPlaceholderCells = row.filter(c => {
          const s = String(c ?? '').trim();
          return s !== '' && s !== '-';
        }).length;
        if (nonPlaceholderCells >= 3) validDataRows++;
      }
      const lowerSheet = sheetName.toLowerCase();
      const sheetBoost = lowerSheet.includes('base') || lowerSheet.includes('price master') ? 10000 : 0;
      const score = validDataRows > 0 ? candidateRows.length + sheetBoost : 0;
      if (score > bestScore) {
        bestScore = score;
        rawRows = candidateRows;
        headerRowIdx = candHeaderIdx;
      }
    }

    if (!rawRows || rawRows.length < 2) {
      return { products: [], count: 0, errors: ['Excel worksheet has no data rows.'] };
    }

    const headers = (rawRows[headerRowIdx] || []).map(h => String(h || '').trim());
    
    // Column indices
    let colSku = -1;
    let colDesc = -1;
    let colBrand = -1;
    let colGroup = -1;
    let colSegment = -1;
    let colChannel = -1;
    let colMrp = -1;
    let colDp = -1;
    let colStatus = -1;
    let colOrigin = -1;
    let colType = -1;
    let colTypeGroup = -1;
    let colFinish = -1;

    // Pass 1: Exact / Specialized column names
    headers.forEach((h, idx) => {
      const n = norm(h);
      if (n === 'brand' || n === 'brandname' || n === 'make' || n === 'manufacturer' || n === 'company') {
        colBrand = idx;
      } else if (n === 'skucode' || n === 'sku' || n === 'itemcode' || n === 'productcode' || n === 'matnr' || n === 'material' || n === 'materialcode' || n === 'code' || n === 'trim') {
        if (colSku === -1 || n === 'skucode' || n === 'material' || n === 'productcode') colSku = idx;
      } else if (n === 'description' || n === 'itemdescription' || n === 'matdesc' || n === 'materialdesc' || n === 'materialdescription' || n === 'productname' || n === 'materialtext' || n === 'desc') {
        if (colDesc === -1 || n === 'matdesc' || n === 'description') colDesc = idx;
      } else if (n === 'pricesegment' || n === 'segment' || n === 'priceseg' || n === 'tier' || n.startsWith('pricesegment')) {
        colSegment = idx;
      } else if (n === 'designgroup' || n === 'designgroupa' || n === 'group' || n === 'collection' || n === 'family' || n === 'categoryseries' || n === 'series' || n.startsWith('designgroup')) {
        colGroup = idx;
      } else if (n === 'producttype' || n === 'category' || n === 'prodtype' || n === 'categoryseries') {
        colType = idx;
      } else if (n === 'producttypegroup' || n === 'categorygroup' || n === 'typegroup' || n === 'prodtypegroup') {
        colTypeGroup = idx;
      } else if (n === 'finish' || n === 'colour' || n === 'color') {
        colFinish = idx;
      } else if (n === 'mrp' || n === 'mrpinr' || n === 'mrpininr' || n === 'listprice' || n === 'grossprice' || n === 'retailprice') {
        colMrp = idx;
      } else if (n === 'dp' || n === 'dpinr' || n === 'dpininr' || n === 'dealerprice' || n === 'netprice' || n === 'distributorprice') {
        colDp = idx;
      } else if (n === 'countryoforigin' || n === 'origin' || n === 'coo' || n === 'madein') {
        colOrigin = idx;
      } else if (n === 'status' || n === 'productstatus' || n === 'activestatus' || n === 'lifecycle') {
        colStatus = idx;
      } else if (n === 'dddistchannel' || n === 'distchannel' || n === 'channel') {
        colChannel = idx;
      }
    });

    // Pass 2: Fallback heuristic matches
    headers.forEach((h, idx) => {
      const n = norm(h);
      if (colBrand === -1 && n.includes('brand')) {
        colBrand = idx;
      }
      if (colSku === -1 && (n.includes('sku') || n.includes('material') || (n.includes('code') && !n.includes('color') && !n.includes('post') && !n.includes('hsn')))) {
        colSku = idx;
      }
      if (colDesc === -1 && (n.includes('desc') || n.includes('name') || n.includes('title'))) {
        colDesc = idx;
      }
      if (colMrp === -1 && (n.includes('mrp') || n.includes('gross') || n.includes('list'))) {
        colMrp = idx;
      }
      if (colDp === -1 && (n.includes('dealer') || n === 'dp' || n.startsWith('dpin') || n.includes('trade'))) {
        colDp = idx;
      }
      if (colSegment === -1 && (n.includes('segment') || n.includes('tier'))) {
        colSegment = idx;
      }
      if (colGroup === -1 && (n.includes('designgroup') || n.includes('collection') || n.includes('series'))) {
        colGroup = idx;
      }
    });

    // Only fallback SKU and Description to default positions if completely undetectable from headers
    if (colSku === -1) colSku = 0;
    if (colDesc === -1) colDesc = 1;

    const cleanPrice = (val: any): number => {
      if (typeof val === 'number') return isNaN(val) ? 0 : Math.round(val);
      if (!val) return 0;
      const str = String(val).replace(/[^0-9.]/g, '');
      const num = parseFloat(str);
      return isNaN(num) ? 0 : Math.round(num);
    };

    const parsedProducts: GroheProduct[] = [];

    for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
      const row = rawRows[r];
      if (!Array.isArray(row) || row.length === 0) continue;

      const rawSkuVal = colSku >= 0 ? row[colSku] : '';
      const rawDescVal = colDesc >= 0 ? row[colDesc] : '';
      const rawBrandVal = colBrand >= 0 ? row[colBrand] : '';
      const rawMrpVal = colMrp >= 0 ? row[colMrp] : 0;
      const rawDpVal = colDp >= 0 ? row[colDp] : 0;
      const rawGroupVal = colGroup >= 0 ? row[colGroup] : '';
      const rawSegmentVal = colSegment >= 0 ? row[colSegment] : '';
      const rawTypeVal = colType >= 0 ? row[colType] : '';
      const rawTypeGroupVal = colTypeGroup >= 0 ? row[colTypeGroup] : '';
      const rawOriginVal = colOrigin >= 0 ? row[colOrigin] : '';
      const rawStatusVal = colStatus >= 0 ? row[colStatus] : '';
      const rawFinishVal = colFinish >= 0 ? row[colFinish] : '';

      // Normalize SKU (handle numbers like 38732000 or floats like 38732000.0)
      let sku = '';
      if (typeof rawSkuVal === 'number') {
        sku = String(Math.trunc(rawSkuVal));
      } else {
        sku = String(rawSkuVal || '').trim().replace(/\.0+$/, '').replace(/\.0+\s*$/, '');
      }

      const desc = String(rawDescVal || '').trim();
      if (!sku || sku.length < 3 || !desc || desc.length < 2) continue;
      if (sku.includes('Selection') || sku.startsWith('_') || sku.startsWith(',')) continue;

      const mrp = cleanPrice(rawMrpVal);
      const dp = cleanPrice(rawDpVal);

      // Skip rows with zero price
      if (mrp <= 0) continue;

      const formattedSegment = formatPriceSegment(rawSegmentVal);
      const brand = detectBrandFromRow(rawBrandVal, formattedSegment, sku, desc, fileName);
      const fallbackGroup = brand === 'Astral' ? 'Astral Bathware' : brand === 'American Standard' ? 'American Standard' : 'GROHE Collection';

      const rawOrigin = (colOrigin >= 0 && rawOriginVal && String(rawOriginVal).trim()) ? String(rawOriginVal).trim() : undefined;
      const rawFinish = (colFinish >= 0 && rawFinishVal && String(rawFinishVal).trim()) ? String(rawFinishVal).trim() : undefined;
      const resolvedGroup = (colGroup >= 0 && String(rawGroupVal || '').trim()) ? String(rawGroupVal).trim() : fallbackGroup;

      const rawProduct: GroheProduct = {
        skuCode: sku,
        brand: brand,
        description: desc,
        designGroup: resolvedGroup,
        priceSegment: formattedSegment,
        mrp: mrp,
        dp: dp,
        status: String(rawStatusVal || '').toLowerCase().includes('pruned') ? 'Pruned' : 'Active',
        countryOfOrigin: rawOrigin,
        finish: rawFinish,
        productType: String(rawTypeVal || '').trim() || (brand === 'Astral' && resolvedGroup !== fallbackGroup ? resolvedGroup : 'Sanitaryware'),
        productTypeGroup: String(rawTypeGroupVal || rawTypeVal || '').trim() || 'Sanitaryware'
      };

      const { clean } = sanitizeProductRecord(rawProduct);
      if (clean) {
        parsedProducts.push(clean);
      }
    }

    return {
      products: parsedProducts,
      count: parsedProducts.length,
      errors
    };
  } catch (err: any) {
    console.error("Excel parse error:", err);
    return {
      products: [],
      count: 0,
      errors: [`Excel parsing failed: ${err.message || 'Corrupted or invalid spreadsheet file'}`]
    };
  }
}

/**
 * Universal file parser that automatically handles Excel (.xlsx, .xls) and CSV/TSV files.
 */
export async function parseProductFile(file: File): Promise<{ products: GroheProduct[]; count: number; errors: string[] }> {
  const fileName = file.name.toLowerCase();
  if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls') || file.type.includes('spreadsheet') || file.type.includes('excel')) {
    const buffer = await file.arrayBuffer();
    return await parseExcelProductList(buffer, file.name);
  }
  
  // Default to text-based CSV parser
  const text = await file.text();
  return parseCsvProductList(text, file.name);
}

/**
 * Parses an Excel or CSV Tiles & Surfaces price list for any of the showroom's tile brands.
 * Recognizes Size, Finish, SqFt/Box, Unit (SqFt/Piece/Bag), SKU/Design Name, MRP, and Offer Price/DP.
 */
export async function parseTilesProductFile(
  file: File,
  defaultBrand: string = 'QUTONE'
): Promise<{ products: GroheProduct[]; count: number; errors: string[] }> {
  const errors: string[] = [];
  try {
    const XLSX = await import('xlsx');
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const norm = (s: string) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const parsedProducts: GroheProduct[] = [];

    for (const sheetName of workbook.SheetNames) {
      const ws = workbook.Sheets[sheetName];
      if (!ws) continue;
      const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
      if (!rows || rows.length < 2) continue;

      let headerRowIdx = 0;
      for (let r = 0; r < Math.min(15, rows.length); r++) {
        const line = (rows[r] || []).map(c => norm(c)).join('|');
        if (
          (line.includes('mrp') || line.includes('rate') || line.includes('offer') || line.includes('price')) &&
          (line.includes('size') || line.includes('finish') || line.includes('sku') || line.includes('name') || line.includes('desc') || line.includes('design'))
        ) {
          headerRowIdx = r;
          break;
        }
      }

      const headers = (rows[headerRowIdx] || []).map(norm);
      const findCol = (preds: ((h: string) => boolean)[]) => {
        for (const p of preds) {
          const i = headers.findIndex(p);
          if (i >= 0) return i;
        }
        return -1;
      };

      const colBrand = findCol([h => h === 'brand' || h === 'company', h => h.includes('brand')]);
      const colSku = findCol([h => ['sku', 'skucode', 'code', 'designcode', 'itemcode', 'artno'].includes(h), h => h.includes('sku') || h.includes('code')]);
      const colDesc = findCol([h => ['description', 'designname', 'design', 'productname', 'itemname', 'name', 'title'].includes(h), h => h.includes('desc') || h.includes('design') || h.includes('name')]);
      const colFinish = findCol([h => ['finish', 'surface', 'type'].includes(h), h => h.includes('finish') || h.includes('surface')]);
      const colSize = findCol([h => ['size', 'dimension', 'dimensions', 'tilesize'].includes(h), h => h.includes('size')]);
      const colSqft = findCol([h => ['sqftbox', 'sqftperbox', 'areabox', 'areaperbox', 'coverage', 'sqft', 'boxsqft'].includes(h), h => h.includes('sqft') || h.includes('coverage')]);
      const colUnit = findCol([h => ['unit', 'pricingunit', 'uom'].includes(h)]);
      const colMrp = findCol([h => ['mrp', 'listprice', 'mrpsqft'].includes(h), h => h.includes('mrp')]);
      const colDp = findCol([h => ['offerprice', 'offer', 'dp', 'dealerprice', 'netrate', 'rate'].includes(h), h => h.includes('offer') || h.includes('rate') || h.includes('dp')]);

      const cleanNum = (v: any) => {
        if (typeof v === 'number') return isNaN(v) ? 0 : v;
        const n = parseFloat(String(v || '').replace(/[^0-9.]/g, ''));
        return isNaN(n) ? 0 : n;
      };

      for (let r = headerRowIdx + 1; r < rows.length; r++) {
        const row = rows[r];
        if (!Array.isArray(row)) continue;
        const rawBrand = colBrand >= 0 ? String(row[colBrand] || '').trim() : '';
        const rawSku = colSku >= 0 ? String(row[colSku] || '').trim() : '';
        const rawDesc = colDesc >= 0 ? String(row[colDesc] || '').trim() : '';
        const rawFinish = colFinish >= 0 ? String(row[colFinish] || '').trim() : '';
        const rawSize = colSize >= 0 ? String(row[colSize] || '').trim() : '';
        const rawUnitStr = colUnit >= 0 ? String(row[colUnit] || '').toLowerCase().trim() : '';
        const mrp = colMrp >= 0 ? cleanNum(row[colMrp]) : 0;
        const dp = colDp >= 0 ? cleanNum(row[colDp]) : 0;

        if (!rawSku && !rawDesc && !rawSize) continue;
        if (mrp <= 0 && dp <= 0) continue;

        let pricingUnit: TilePricingUnit = 'sqft';
        if (rawUnitStr.includes('bag')) pricingUnit = 'bag';
        else if (rawUnitStr.includes('piece') || rawUnitStr.includes('pc') || rawUnitStr.includes('nos') || rawFinish.toUpperCase().includes('SINK')) pricingUnit = 'piece';
        else if (rawFinish.toUpperCase().includes('TYPE ') || rawDesc.toUpperCase().includes('ADHESIVE')) pricingUnit = 'bag';

        let sqftPerBox = colSqft >= 0 ? cleanNum(row[colSqft]) : 0;
        if (pricingUnit === 'sqft' && sqftPerBox <= 0) {
          sqftPerBox = inferSqftPerBoxFromSize(rawSize) || 32;
        }

        const brand = (rawBrand || defaultBrand || 'QUTONE').toUpperCase();
        const finish = (rawFinish || 'POLISH').toUpperCase();
        const size = rawSize || (pricingUnit === 'bag' ? '20 KG' : '1200*2400');
        const skuCode = rawSku || `${brand.slice(0, 3)}-${r}-${size.replace(/[^0-9A-Z]/gi, '')}`;
        const description = rawDesc || `${brand} ${finish} ${size}`;

        parsedProducts.push(
          buildTileCatalogProduct({
            skuCode,
            description,
            brand,
            finish,
            size,
            sqftPerBox,
            pricingUnit,
            mrp: mrp || dp,
            dp: dp || mrp
          })
        );
      }
      if (parsedProducts.length > 0) break;
    }

    return {
      products: parsedProducts,
      count: parsedProducts.length,
      errors: parsedProducts.length === 0 ? ['No valid tile/surface rows detected in spreadsheet.'] : errors
    };
  } catch (err: any) {
    return {
      products: [],
      count: 0,
      errors: [`Tiles spreadsheet import failed: ${err.message || 'Invalid file'}`]
    };
  }
}
